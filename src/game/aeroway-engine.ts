import * as THREE from "three";

export type SceneMode = "title" | "hangar" | "flight" | "landing";
export type ToolMode = "none" | "scan" | "camera" | "drop";

export type WeatherVisual = {
  isDay: boolean;
  rainy: boolean;
  cloud: number;
  windSpeed: number;
  windDirection: number;
};

export type FlightTelemetry = {
  altitude: number;
  speed: number;
  heading: number;
  positionX: number;
  positionZ: number;
  trainX: number;
  trainZ: number;
  homeDistance: number;
  homeBearing: number;
  cruise: boolean;
  trainDistance: number;
  followProgress: number;
  scanProgress: number;
  tool: ToolMode;
  vectorMode: boolean;
};

export type PhotoResult = {
  score: number;
  dataUrl: string;
  breakdown: {
    subject: number;
    composition: number;
    timing: number;
    stability: number;
  };
};

export type FlightEvent =
  | { type: "follow-complete" }
  | { type: "scan-complete" }
  | { type: "side-offer" }
  | { type: "drop-complete"; score: number; distance: number }
  | { type: "collision" }
  | { type: "landed" };

type EngineCallbacks = {
  onTelemetry: (telemetry: FlightTelemetry) => void;
  onEvent: (event: FlightEvent) => void;
};

type BuildingBounds = {
  x: number;
  z: number;
  halfX: number;
  halfZ: number;
  height: number;
};

const clamp = THREE.MathUtils.clamp;
const damp = THREE.MathUtils.damp;

function seeded(index: number) {
  const value = Math.sin(index * 91.731 + 13.17) * 43758.5453;
  return value - Math.floor(value);
}

function headingLabel(radians: number) {
  const normalized = ((radians % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  const labels = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
  return labels[Math.round(normalized / (Math.PI / 4)) % 8];
}

export class AerowayEngine {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(68, 1, 0.1, 1800);
  private callbacks: EngineCallbacks;
  private animationFrame = 0;
  private clock = new THREE.Clock();
  private resizeObserver: ResizeObserver;
  private world = new THREE.Group();
  private hangar = new THREE.Group();
  private plane = new THREE.Group();
  private train = new THREE.Group();
  private dropTarget = new THREE.Group();
  private rain?: THREE.Points;
  private laser?: THREE.Line;
  private trainBeacon = new THREE.Group();
  private railLightGroup = new THREE.Group();
  private mode: SceneMode = "title";
  private tool: ToolMode = "none";
  private weather: WeatherVisual;
  private position = new THREE.Vector3(0, 34, 245);
  private heading = 0;
  private pitch = 0;
  private yawRate = 0;
  private pitchRate = 0;
  private steer = 0;
  private pitchInput = 0;
  private forward = new THREE.Vector3(0, 0, -1);
  private velocity = new THREE.Vector3(0, 0, -22);
  private safePosition = new THREE.Vector3(0, 34, 245);
  private safeHeading = 0;
  private cameraTarget = new THREE.Vector3();
  private cameraYaw = 0;
  private cameraPitch = 0;
  private speed = 22;
  private paused = false;
  private vectorMode = false;
  private missionActive = false;
  private sideQuestActive = false;
  private sideOfferSent = false;
  private followProgress = 0;
  private scanProgress = 0;
  private scanComplete = false;
  private followComplete = false;
  private trainDirection = 1;
  private telemetryTimer = 0;
  private collisionCooldown = 0;
  private landingElapsed = 0;
  private landingStart = new THREE.Vector3();
  private bounds: BuildingBounds[] = [];
  private vectorMaterials = new Set<THREE.MeshStandardMaterial>();
  private pointers = new Map<number, { x: number; y: number; startX: number; startY: number }>();
  private twoFingerOrigin?: { x: number; y: number; yaw: number; pitch: number };
  private cargo?: {
    mesh: THREE.Group;
    velocity: THREE.Vector3;
    releasedAt: THREE.Vector3;
  };

  constructor(container: HTMLElement, callbacks: EngineCallbacks, weather: WeatherVisual) {
    this.container = container;
    this.callbacks = callbacks;
    this.weather = weather;
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      preserveDrawingBuffer: true,
      powerPreference: "high-performance",
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.6));
    this.renderer.domElement.className = "game-canvas";
    this.renderer.domElement.setAttribute("aria-label", "Aeroway 3D city view");
    this.renderer.domElement.style.touchAction = "none";
    this.container.appendChild(this.renderer.domElement);

    this.scene.add(this.world, this.hangar);
    this.buildLights();
    this.buildWorld();
    this.buildHangar();
    this.buildPlane();
    this.applyWeather(weather);
    this.setMode("title");
    this.bindInput();

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();
    this.animate();
  }

  private buildLights() {
    const hemi = new THREE.HemisphereLight(0x9fc8ff, 0x142029, 2.2);
    hemi.name = "sky-light";
    const sun = new THREE.DirectionalLight(0xffe5bd, 2.6);
    sun.position.set(-120, 180, 80);
    sun.name = "sun-light";
    this.scene.add(hemi, sun);
  }

  private material(color: number, roughness = 0.88) {
    const material = new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.08 });
    material.userData.baseColor = color;
    this.vectorMaterials.add(material);
    return material;
  }

  private buildWorld() {
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(900, 900, 18, 18),
      this.material(0x27343c, 1),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.userData.vectorized = true;
    this.world.add(ground);

    const boulevardMaterial = this.material(0x18272f, 0.95);
    const boulevard = new THREE.Mesh(new THREE.BoxGeometry(82, 0.5, 720), boulevardMaterial);
    boulevard.position.y = 0.25;
    boulevard.userData.vectorized = true;
    this.world.add(boulevard);
    const crossBoulevard = new THREE.Mesh(new THREE.BoxGeometry(720, 0.5, 82), boulevardMaterial);
    crossBoulevard.position.set(0, 0.25, -45);
    crossBoulevard.userData.vectorized = true;
    this.world.add(crossBoulevard);

    const laneMaterial = new THREE.MeshBasicMaterial({ color: 0xe6d997, toneMapped: false });
    for (const x of [-21, 0, 21]) {
      const lane = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.06, 650), laneMaterial);
      lane.position.set(x, 0.58, -5);
      this.world.add(lane);
    }
    for (const z of [-64, -25]) {
      const lane = new THREE.Mesh(new THREE.BoxGeometry(650, 0.06, 0.45), laneMaterial);
      lane.position.set(0, 0.58, z);
      this.world.add(lane);
    }

    const water = new THREE.Mesh(
      new THREE.PlaneGeometry(900, 250),
      new THREE.MeshStandardMaterial({ color: 0x1c5165, roughness: 0.28, metalness: 0.32 }),
    );
    water.rotation.x = -Math.PI / 2;
    water.position.set(0, 0.7, -430);
    this.world.add(water);

    const canal = new THREE.Mesh(
      new THREE.PlaneGeometry(720, 30),
      new THREE.MeshStandardMaterial({ color: 0x173f51, roughness: 0.35, metalness: 0.3 }),
    );
    canal.rotation.x = -Math.PI / 2;
    canal.position.set(0, 0.72, -108);
    this.world.add(canal);

    let buildingIndex = 0;
    for (let ix = -6; ix <= 6; ix += 1) {
      for (let iz = -6; iz <= 6; iz += 1) {
        const x = ix * 50;
        const z = iz * 50 - 35;
        if (Math.abs(x) < 55 || Math.abs(z + 45) < 52 || Math.abs(z + 108) < 22) continue;
        if (z < -315) continue;
        const r = seeded(buildingIndex + 4);
        const centerBias = 1 - clamp(Math.hypot(x, z + 40) / 440, 0, 1);
        const height = 20 + r * 42 + centerBias * 74;
        const width = 28 + seeded(buildingIndex + 19) * 12;
        const depth = 27 + seeded(buildingIndex + 31) * 13;
        const colors = [0x304f62, 0x416474, 0x526776, 0x48545f, 0x35576a];
        this.addBuilding(x, z, width, depth, height, colors[buildingIndex % colors.length], buildingIndex);
        buildingIndex += 1;
      }
    }

    this.addLandmarkTower(-92, -24, 40, 40, 154, 0x315972);
    this.addLandmarkTower(94, -22, 44, 42, 134, 0x435e70);
    this.addRailBridge();
    this.addMountain();
    this.addHangarExterior();

    this.train.position.set(-240, 9, -108);
    this.world.add(this.train);
    this.buildTrain();

    const trainRing = new THREE.Mesh(
      new THREE.TorusGeometry(10, 0.7, 6, 28),
      new THREE.MeshBasicMaterial({ color: 0xffc45b, toneMapped: false }),
    );
    trainRing.rotation.x = Math.PI / 2;
    this.trainBeacon.add(trainRing);
    const trainBeam = new THREE.Mesh(
      new THREE.CylinderGeometry(2, 5, 54, 10, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xffc45b, transparent: true, opacity: 0.13, depthWrite: false }),
    );
    trainBeam.position.y = 27;
    this.trainBeacon.add(trainBeam);
    this.trainBeacon.position.y = 11;
    this.train.add(this.trainBeacon);

    const beamMaterial = new THREE.MeshBasicMaterial({
      color: 0xffc45b,
      transparent: true,
      opacity: 0.18,
      depthWrite: false,
      toneMapped: false,
    });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(7, 14, 130, 12, 1, true), beamMaterial);
    beam.position.y = 65;
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(15, 0.8, 6, 32),
      new THREE.MeshBasicMaterial({ color: 0xffc45b, toneMapped: false }),
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 1.5;
    this.dropTarget.add(beam, ring);
    this.dropTarget.position.set(128, 0, 92);
    this.dropTarget.visible = false;
    this.world.add(this.dropTarget);
  }

  private addBuilding(
    x: number,
    z: number,
    width: number,
    depth: number,
    height: number,
    color: number,
    index: number,
  ) {
    const material = this.material(color);
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
    mesh.position.set(x, height / 2, z);
    mesh.userData.vectorized = true;
    this.world.add(mesh);
    this.bounds.push({ x, z, halfX: width / 2, halfZ: depth / 2, height });

    const roof = new THREE.Mesh(
      new THREE.BoxGeometry(width * 0.38, 2.2, depth * 0.35),
      this.material(0x233641),
    );
    roof.position.set(x, height + 1.1, z);
    roof.userData.vectorized = true;
    this.world.add(roof);

    const glow = seeded(index + 72) > 0.5 ? 0xffd98a : 0x9fd9e5;
    const stripMaterial = new THREE.MeshBasicMaterial({ color: glow, toneMapped: false });
    const rows = Math.min(5, Math.max(2, Math.floor(height / 19)));
    for (let row = 0; row < rows; row += 1) {
      if (seeded(index * 7 + row) < 0.2) continue;
      const strip = new THREE.Mesh(new THREE.BoxGeometry(width * 0.62, 0.5, 0.12), stripMaterial);
      strip.position.set(x, 8 + row * ((height - 12) / rows), z + depth / 2 + 0.08);
      this.world.add(strip);
    }
  }

  private addLandmarkTower(x: number, z: number, width: number, depth: number, height: number, color: number) {
    this.addBuilding(x, z, width, depth, height, color, Math.round(height));
    const antenna = new THREE.Mesh(
      new THREE.CylinderGeometry(0.7, 1.8, 35, 6),
      this.material(0x8ea2ad, 0.45),
    );
    antenna.position.set(x, height + 17.5, z);
    antenna.userData.vectorized = true;
    this.world.add(antenna);
  }

  private addRailBridge() {
    const steel = this.material(0x324a53, 0.65);
    for (let x = -330; x <= 330; x += 26) {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(2.8, 9, 3), steel);
      pillar.position.set(x, 4.5, -108);
      pillar.userData.vectorized = true;
      this.world.add(pillar);
    }
    const deck = new THREE.Mesh(new THREE.BoxGeometry(720, 2, 11), steel);
    deck.position.set(0, 9, -108);
    deck.userData.vectorized = true;
    this.world.add(deck);
    for (const z of [-111.2, -104.8]) {
      const rail = new THREE.Mesh(
        new THREE.BoxGeometry(720, 0.28, 0.35),
        new THREE.MeshBasicMaterial({ color: 0xb7d4d9, toneMapped: false }),
      );
      rail.position.set(0, 10.15, z);
      this.world.add(rail);
    }
    for (let x = -156; x <= 156; x += 26) {
      const bulb = new THREE.Mesh(
        new THREE.SphereGeometry(0.65, 6, 5),
        new THREE.MeshBasicMaterial({ color: 0xffd98a, toneMapped: false }),
      );
      bulb.position.set(x, 12.5, -108);
      this.railLightGroup.add(bulb);
    }
    this.railLightGroup.visible = false;
    this.world.add(this.railLightGroup);
  }

  private addMountain() {
    const mountainMaterial = this.material(0x294b43, 1);
    for (let i = 0; i < 5; i += 1) {
      const cone = new THREE.Mesh(
        new THREE.ConeGeometry(100 - i * 8, 150 - i * 11, 7),
        mountainMaterial,
      );
      cone.position.set(-250 + i * 105, 65 - i * 3, 560 + Math.abs(i - 2) * 35);
      cone.rotation.y = seeded(i) * Math.PI;
      cone.userData.vectorized = true;
      this.world.add(cone);
    }
  }

  private addHangarExterior() {
    const roof = new THREE.Mesh(
      new THREE.BoxGeometry(74, 18, 56),
      this.material(0x5b4c42, 0.95),
    );
    roof.position.set(0, 9, 300);
    roof.userData.vectorized = true;
    this.world.add(roof);
    const runway = new THREE.Mesh(
      new THREE.BoxGeometry(22, 0.4, 145),
      this.material(0x42484b, 1),
    );
    runway.position.set(0, 0.35, 232);
    runway.userData.vectorized = true;
    this.world.add(runway);

    const homeBeam = new THREE.Mesh(
      new THREE.CylinderGeometry(1.4, 5.5, 82, 10, 1, true),
      new THREE.MeshBasicMaterial({ color: 0x83d7c8, transparent: true, opacity: 0.13, depthWrite: false, toneMapped: false }),
    );
    homeBeam.position.set(0, 42, 300);
    this.world.add(homeBeam);
    const homeRing = new THREE.Mesh(
      new THREE.TorusGeometry(9, 0.65, 6, 28),
      new THREE.MeshBasicMaterial({ color: 0x83d7c8, toneMapped: false }),
    );
    homeRing.rotation.x = Math.PI / 2;
    homeRing.position.set(0, 13, 300);
    this.world.add(homeRing);
  }

  private buildTrain() {
    const bodyMaterial = this.material(0xd37c48, 0.62);
    const trimMaterial = new THREE.MeshBasicMaterial({ color: 0xffe5a0, toneMapped: false });
    for (let car = 0; car < 4; car += 1) {
      const body = new THREE.Mesh(new THREE.BoxGeometry(24, 5.4, 7), bodyMaterial);
      body.position.x = -car * 27;
      body.position.y = 3.2;
      body.userData.vectorized = true;
      this.train.add(body);
      for (let window = -2; window <= 2; window += 1) {
        const glow = new THREE.Mesh(new THREE.BoxGeometry(2.5, 1.5, 0.15), trimMaterial);
        glow.position.set(-car * 27 + window * 4, 4, 3.58);
        this.train.add(glow);
      }
    }
    const headlight = new THREE.PointLight(0xffe6a8, 7, 36, 1.8);
    headlight.position.set(13, 3.5, 0);
    this.train.add(headlight);
  }

  private buildPlane() {
    const cream = new THREE.MeshStandardMaterial({ color: 0xf2cf78, roughness: 0.62 });
    const red = new THREE.MeshStandardMaterial({ color: 0xc24b3f, roughness: 0.58 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x23333a, roughness: 0.45, metalness: 0.25 });
    const fuselage = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 0.72, 7.4, 8), cream);
    fuselage.rotation.x = Math.PI / 2;
    this.plane.add(fuselage);
    const nose = new THREE.Mesh(new THREE.ConeGeometry(1.05, 2, 8), red);
    nose.rotation.x = -Math.PI / 2;
    nose.position.z = -4.65;
    this.plane.add(nose);
    for (const y of [-0.2, 1.45]) {
      const wing = new THREE.Mesh(new THREE.BoxGeometry(9.5, 0.24, 1.55), cream);
      wing.position.set(0, y, -0.3);
      this.plane.add(wing);
    }
    for (const x of [-3.7, 3.7]) {
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.65, 0.12), dark);
      strut.position.set(x, 0.65, -0.3);
      this.plane.add(strut);
    }
    const tail = new THREE.Mesh(new THREE.BoxGeometry(4, 0.18, 1.15), red);
    tail.position.set(0, 0.25, 3.1);
    this.plane.add(tail);
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.7, 1.4), red);
    fin.position.set(0, 1.05, 3);
    this.plane.add(fin);
    const propeller = new THREE.Mesh(new THREE.BoxGeometry(0.18, 5, 0.18), dark);
    propeller.position.z = -5.7;
    propeller.name = "propeller";
    this.plane.add(propeller);
    const cockpit = new THREE.Mesh(
      new THREE.SphereGeometry(0.72, 8, 6, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0x82aebd, roughness: 0.18, metalness: 0.2 }),
    );
    cockpit.position.set(0, 0.85, -0.65);
    this.plane.add(cockpit);
    this.plane.scale.setScalar(0.78);
    this.world.add(this.plane);

    const laserGeometry = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 0, -210),
    ]);
    this.laser = new THREE.Line(
      laserGeometry,
      new THREE.LineBasicMaterial({ color: 0xff374f, transparent: true, opacity: 0.78, toneMapped: false }),
    );
    this.world.add(this.laser);
  }

  private buildHangar() {
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(80, 55),
      new THREE.MeshStandardMaterial({ color: 0x817970, roughness: 0.96 }),
    );
    floor.rotation.x = -Math.PI / 2;
    this.hangar.add(floor);
    const back = new THREE.Mesh(
      new THREE.BoxGeometry(80, 28, 1),
      new THREE.MeshStandardMaterial({ color: 0x52616a, roughness: 0.9 }),
    );
    back.position.set(0, 14, -27);
    this.hangar.add(back);

    const steel = new THREE.MeshStandardMaterial({ color: 0x27343b, roughness: 0.58, metalness: 0.55 });
    for (let z = -24; z <= 24; z += 8) {
      for (const x of [-37, 37]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.8, 25, 0.8), steel);
        post.position.set(x, 12.5, z);
        this.hangar.add(post);
      }
      const arch = new THREE.Mesh(new THREE.TorusGeometry(37, 0.38, 6, 48, Math.PI), steel);
      arch.rotation.z = Math.PI;
      arch.rotation.x = Math.PI / 2;
      arch.position.set(0, 24.5, z);
      this.hangar.add(arch);
    }

    const house = new THREE.Group();
    const wall = new THREE.Mesh(
      new THREE.BoxGeometry(22, 10, 9),
      new THREE.MeshStandardMaterial({ color: 0xe7d8bd, roughness: 0.94 }),
    );
    wall.position.y = 5;
    house.add(wall);
    const roof = new THREE.Mesh(
      new THREE.ConeGeometry(15, 6, 4),
      new THREE.MeshStandardMaterial({ color: 0x984f45, roughness: 0.86 }),
    );
    roof.rotation.y = Math.PI / 4;
    roof.position.y = 13;
    house.add(roof);
    const door = new THREE.Mesh(
      new THREE.BoxGeometry(3.2, 6.2, 0.3),
      new THREE.MeshStandardMaterial({ color: 0x4d7d73, roughness: 0.8 }),
    );
    door.position.set(4, 3.1, 4.65);
    house.add(door);
    const windowMat = new THREE.MeshBasicMaterial({ color: 0xffdc8a, toneMapped: false });
    for (const x of [-5, 0]) {
      const window = new THREE.Mesh(new THREE.BoxGeometry(3, 2.5, 0.2), windowMat);
      window.position.set(x, 5.1, 4.66);
      house.add(window);
    }
    house.position.set(-25, 0, -12);
    this.hangar.add(house);

    const desk = new THREE.Group();
    const wood = new THREE.MeshStandardMaterial({ color: 0x8d5b3f, roughness: 0.85 });
    const top = new THREE.Mesh(new THREE.BoxGeometry(12, 0.8, 5), wood);
    top.position.y = 4.7;
    desk.add(top);
    for (const x of [-5, 5]) {
      for (const z of [-1.8, 1.8]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.7, 4.6, 0.7), wood);
        leg.position.set(x, 2.3, z);
        desk.add(leg);
      }
    }
    const lamp = new THREE.PointLight(0xffc976, 18, 28, 1.7);
    lamp.position.set(0, 8, 0);
    desk.add(lamp);
    desk.position.set(23, 0, -7);
    this.hangar.add(desk);

    const hangarPlane = this.plane.clone(true);
    hangarPlane.position.set(3, 2.1, 7);
    hangarPlane.rotation.y = -0.55;
    hangarPlane.scale.setScalar(1.1);
    this.hangar.add(hangarPlane);
  }

  private applySkyColor() {
    let color = this.weather.isDay ? 0x6da8c4 : 0x132b43;
    if (this.weather.cloud > 75) color = this.weather.isDay ? 0x718993 : 0x1d303d;
    if (this.weather.rainy) color = this.weather.isDay ? 0x617984 : 0x152630;
    if (this.vectorMode) color = 0x02090b;
    this.scene.background = new THREE.Color(color);
    this.scene.fog = new THREE.FogExp2(color, this.vectorMode ? 0.0017 : 0.0025);
  }

  applyWeather(weather: WeatherVisual) {
    this.weather = weather;
    this.applySkyColor();
    const existing = this.rain;
    if (existing) {
      this.world.remove(existing);
      existing.geometry.dispose();
      (existing.material as THREE.Material).dispose();
      this.rain = undefined;
    }
    if (!weather.rainy) return;
    const positions = new Float32Array(900 * 3);
    for (let i = 0; i < 900; i += 1) {
      positions[i * 3] = (Math.random() - 0.5) * 240;
      positions[i * 3 + 1] = Math.random() * 160;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 240;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const material = new THREE.PointsMaterial({
      color: 0xb9e6ff,
      size: 0.55,
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
    });
    this.rain = new THREE.Points(geometry, material);
    this.world.add(this.rain);
  }

  setMode(mode: SceneMode) {
    this.mode = mode;
    this.world.visible = mode !== "hangar";
    this.hangar.visible = mode === "hangar";
    this.plane.visible = mode !== "hangar";
    if (mode === "flight") {
      this.resetFlight(false);
      this.clock.getDelta();
    }
    if (mode === "hangar") {
      this.camera.position.set(39, 24, 43);
      this.camera.lookAt(0, 7, -2);
    }
    if (mode === "landing") {
      this.landingElapsed = 0;
      this.landingStart.copy(this.position);
    }
  }

  setMissionActive(active: boolean) {
    this.missionActive = active;
  }

  setPaused(paused: boolean) {
    this.paused = paused;
    this.steer = 0;
    this.pitchInput = 0;
  }

  setTool(tool: ToolMode) {
    this.tool = tool;
  }

  setVectorMode(active: boolean) {
    this.vectorMode = active;
    for (const material of this.vectorMaterials) {
      material.wireframe = active;
      material.emissive.set(active ? 0x164e54 : 0x000000);
      material.emissiveIntensity = active ? 1.25 : 0;
      material.color.set(active ? 0x6df2d8 : material.userData.baseColor);
    }
    this.applySkyColor();
  }

  setRailLights(active: boolean) {
    this.railLightGroup.visible = active;
  }

  activateSideQuest() {
    this.sideQuestActive = true;
    this.dropTarget.visible = true;
  }

  resetFlight(resetProgress = true) {
    this.position.set(0, 34, 242);
    this.heading = 0;
    this.pitch = 0;
    this.yawRate = 0;
    this.pitchRate = 0;
    this.velocity.set(0, 0, -this.speed);
    this.safePosition.copy(this.position);
    this.safeHeading = this.heading;
    this.cameraYaw = 0;
    this.cameraPitch = 0;
    this.steer = 0;
    this.pitchInput = 0;
    this.collisionCooldown = 1.4;
    if (resetProgress) {
      this.followProgress = 0;
      this.scanProgress = 0;
      this.followComplete = false;
      this.scanComplete = false;
      this.sideOfferSent = false;
    }
    this.updatePlaneVisual();
    this.updateFlightCamera(1);
  }

  beginLanding() {
    this.setPaused(false);
    this.setMode("landing");
  }

  capturePhoto(): PhotoResult {
    const projected = this.train.position.clone().project(this.camera);
    const onScreen = projected.z > -1 && projected.z < 1 && Math.abs(projected.x) < 1.05 && Math.abs(projected.y) < 1.05;
    const distance = this.position.distanceTo(this.train.position);
    const subject = onScreen ? clamp(100 - Math.abs(distance - 58) * 1.15, 18, 100) : 8;
    const thirdsX = Math.min(Math.abs(projected.x - 0.34), Math.abs(projected.x + 0.34));
    const thirdsY = Math.min(Math.abs(projected.y - 0.3), Math.abs(projected.y + 0.3));
    const composition = onScreen ? clamp(100 - (thirdsX + thirdsY) * 78, 20, 100) : 5;
    const timing = Math.abs(this.train.position.x) < 58 ? 100 : clamp(78 - Math.abs(this.train.position.x) * 0.18, 18, 78);
    const stability = clamp(100 - (Math.abs(this.steer) + Math.abs(this.pitchInput)) * 45, 22, 100);
    const score = Math.round(subject * 0.36 + composition * 0.28 + timing * 0.22 + stability * 0.14);
    return {
      score,
      dataUrl: this.renderer.domElement.toDataURL("image/jpeg", 0.76),
      breakdown: {
        subject: Math.round(subject),
        composition: Math.round(composition),
        timing: Math.round(timing),
        stability: Math.round(stability),
      },
    };
  }

  releaseCargo() {
    if (!this.sideQuestActive || this.cargo) return false;
    const group = new THREE.Group();
    const crate = new THREE.Mesh(
      new THREE.BoxGeometry(2.1, 1.7, 2.1),
      new THREE.MeshStandardMaterial({ color: 0xc27542, roughness: 0.85 }),
    );
    const canopy = new THREE.Mesh(
      new THREE.SphereGeometry(4.4, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0xf0dca4, roughness: 0.96, side: THREE.DoubleSide }),
    );
    canopy.position.y = 6;
    group.add(crate, canopy);
    for (const x of [-1.7, 1.7]) {
      const points = [new THREE.Vector3(x, 5.5, 0), new THREE.Vector3(0, 0.8, 0)];
      group.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(points),
          new THREE.LineBasicMaterial({ color: 0xd7caa7 }),
        ),
      );
    }
    group.position.copy(this.position).add(this.forward.clone().multiplyScalar(4));
    this.world.add(group);
    const windRadians = THREE.MathUtils.degToRad(this.weather.windDirection);
    const wind = new THREE.Vector3(Math.sin(windRadians), 0, -Math.cos(windRadians)).multiplyScalar(
      this.weather.windSpeed * 0.035,
    );
    this.cargo = {
      mesh: group,
      velocity: this.forward.clone().multiplyScalar(this.speed * 0.42).add(wind),
      releasedAt: group.position.clone(),
    };
    return true;
  }

  private bindInput() {
    const canvas = this.renderer.domElement;
    const point = (event: PointerEvent) => ({
      x: event.clientX,
      y: event.clientY,
      startX: event.clientX,
      startY: event.clientY,
    });
    canvas.addEventListener("pointerdown", (event) => {
      if (this.mode !== "flight" || this.paused) return;
      canvas.setPointerCapture(event.pointerId);
      this.pointers.set(event.pointerId, point(event));
      if (this.pointers.size === 2) {
        const values = [...this.pointers.values()];
        this.twoFingerOrigin = {
          x: (values[0].x + values[1].x) / 2,
          y: (values[0].y + values[1].y) / 2,
          yaw: this.cameraYaw,
          pitch: this.cameraPitch,
        };
        this.steer = 0;
        this.pitchInput = 0;
      }
    });
    canvas.addEventListener("pointermove", (event) => {
      const pointer = this.pointers.get(event.pointerId);
      if (!pointer || this.mode !== "flight" || this.paused) return;
      pointer.x = event.clientX;
      pointer.y = event.clientY;
      if (this.pointers.size === 1) {
        const horizontalRadius = Math.max(canvas.clientWidth * 0.22, 82);
        const verticalRadius = Math.max(canvas.clientHeight * 0.19, 105);
        this.steer = clamp((pointer.x - pointer.startX) / horizontalRadius, -1, 1);
        this.pitchInput = clamp((pointer.y - pointer.startY) / verticalRadius, -1, 1);
      } else if (this.twoFingerOrigin) {
        const values = [...this.pointers.values()];
        const x = (values[0].x + values[1].x) / 2;
        const y = (values[0].y + values[1].y) / 2;
        this.cameraYaw = clamp(this.twoFingerOrigin.yaw - (x - this.twoFingerOrigin.x) * 0.008, -1.65, 1.65);
        this.cameraPitch = clamp(this.twoFingerOrigin.pitch + (y - this.twoFingerOrigin.y) * 0.005, -0.35, 0.55);
      }
    });
    const release = (event: PointerEvent) => {
      this.pointers.delete(event.pointerId);
      if (this.pointers.size === 0) {
        this.steer = 0;
        this.pitchInput = 0;
        this.twoFingerOrigin = undefined;
      } else if (this.pointers.size === 1) {
        const remaining = [...this.pointers.values()][0];
        remaining.startX = remaining.x;
        remaining.startY = remaining.y;
        this.steer = 0;
        this.pitchInput = 0;
        this.twoFingerOrigin = undefined;
      }
    };
    canvas.addEventListener("pointerup", release);
    canvas.addEventListener("pointercancel", release);
  }

  private animate = () => {
    this.animationFrame = requestAnimationFrame(this.animate);
    const dt = Math.min(this.clock.getDelta(), 0.05);
    if (this.mode === "title") this.updateTitle(dt);
    if (this.mode === "flight") this.updateFlight(dt);
    if (this.mode === "landing") this.updateLanding(dt);
    if (this.mode === "hangar") this.updateHangar(dt);
    this.updateEnvironment(dt);
    this.renderer.render(this.scene, this.camera);
  };

  private updateTitle(dt: number) {
    const time = performance.now() * 0.000035;
    this.plane.visible = true;
    this.plane.position.set(Math.sin(time * 1.7) * 115, 76 + Math.sin(time * 2) * 8, -60 + Math.cos(time) * 80);
    this.plane.rotation.set(0, time * 1.7 + Math.PI / 2, -0.12);
    const cameraPosition = new THREE.Vector3(220 * Math.cos(time), 112, 220 * Math.sin(time) - 35);
    this.camera.position.lerp(cameraPosition, 1 - Math.exp(-dt * 1.8));
    this.camera.lookAt(0, 55, -55);
  }

  private updateHangar(dt: number) {
    const propeller = this.hangar.getObjectByName("propeller");
    if (propeller) propeller.rotation.z += dt * 1.2;
    this.camera.position.x = 39 + Math.sin(performance.now() * 0.00018) * 1.4;
    this.camera.lookAt(0, 7, -2);
  }

  private updateFlight(dt: number) {
    const cruise = this.position.y >= 116;
    if (!this.paused) {
      const steerCommand = cruise ? 0 : this.shapeInput(this.steer);
      const pitchCommand = cruise ? 0 : this.shapeInput(this.pitchInput);
      const targetYawRate = steerCommand * THREE.MathUtils.degToRad(100);
      const turnResponse = Math.abs(steerCommand) > 0.015 ? 21.8 : 32.76;
      this.yawRate = damp(this.yawRate, targetYawRate, turnResponse, dt);
      this.heading += this.yawRate * dt;

      const pitchLimit = THREE.MathUtils.degToRad(65);
      const maximumPitchRate = THREE.MathUtils.degToRad(55);
      let targetPitchRate = pitchCommand * maximumPitchRate;
      if (Math.abs(pitchCommand) <= 0.015) {
        targetPitchRate = clamp(-this.pitch * 4.2, -maximumPitchRate, maximumPitchRate);
      }
      if (this.pitch >= pitchLimit && targetPitchRate > 0) targetPitchRate = 0;
      if (this.pitch <= -pitchLimit && targetPitchRate < 0) targetPitchRate = 0;
      const pitchResponse = Math.abs(pitchCommand) > 0.015 ? 20.7 : 32.76;
      this.pitchRate = damp(this.pitchRate, targetPitchRate, pitchResponse, dt);
      this.pitch = clamp(this.pitch + this.pitchRate * dt, -pitchLimit, pitchLimit);

      const flightSpeed = cruise ? 8 : this.speed;
      this.forward.set(
        Math.sin(this.heading) * Math.cos(this.pitch),
        Math.sin(this.pitch),
        -Math.cos(this.heading) * Math.cos(this.pitch),
      );
      const desiredVelocity = this.forward.clone().multiplyScalar(flightSpeed);
      this.velocity.lerp(desiredVelocity, 1 - Math.exp(-dt * 43.23));
      if (this.velocity.lengthSq() > 0.0001) this.velocity.setLength(flightSpeed);
      this.position.addScaledVector(this.velocity, dt);
      this.position.y = clamp(this.position.y, 4.5, 148);
      if (this.position.y <= 4.6 && this.pitch < 0) this.pitch = 0;
      this.position.x = clamp(this.position.x, -420, 420);
      this.position.z = clamp(this.position.z, -520, 620);
    }

    this.updatePlaneVisual();
    this.updateFlightCamera(dt);
    this.updateMission(dt);
    this.updateCargo(dt);
    this.updateCollision(dt);
    this.telemetryTimer += dt;
    if (this.telemetryTimer > 0.12) {
      this.telemetryTimer = 0;
      this.emitTelemetry();
    }
  }

  private updatePlaneVisual() {
    this.plane.position.copy(this.position);
    this.plane.rotation.order = "YXZ";
    this.plane.rotation.y = this.heading;
    this.plane.rotation.x = this.pitch;
    this.plane.rotation.z = 0;
    const propeller = this.plane.getObjectByName("propeller");
    if (propeller) propeller.rotation.z += 0.72;
    if (this.laser) {
      this.laser.position.copy(this.position);
      this.laser.quaternion.copy(this.plane.quaternion);
    }
  }

  private updateFlightCamera(dt: number) {
    const lookHeading = this.heading + this.cameraYaw;
    const behind = new THREE.Vector3(-Math.sin(lookHeading), 0, Math.cos(lookHeading));
    const desired = this.position
      .clone()
      .addScaledVector(behind, 11)
      .add(new THREE.Vector3(0, 3 + this.cameraPitch * 13, 0));
    const strength = dt >= 1 ? 1 : 1 - Math.exp(-dt * 19.66);
    this.camera.position.lerp(desired, strength);
    const viewDirection = new THREE.Vector3(
      Math.sin(lookHeading),
      Math.sin(this.pitch - this.cameraPitch * 0.5),
      -Math.cos(lookHeading),
    ).normalize();
    const target = this.position.clone().addScaledVector(viewDirection, 11).add(new THREE.Vector3(0, 0.16, 0));
    this.cameraTarget.lerp(target, strength);
    this.camera.lookAt(this.cameraTarget);
  }

  private updateMission(dt: number) {
    this.train.position.x += this.trainDirection * 27 * dt;
    if (this.train.position.x > 290) this.trainDirection = -1;
    if (this.train.position.x < -290) this.trainDirection = 1;
    this.train.rotation.y = this.trainDirection > 0 ? 0 : Math.PI;
    this.trainBeacon.rotation.y = -this.train.rotation.y;
    if (!this.missionActive || this.paused) return;
    const distance = this.position.distanceTo(this.train.position);
    if (!this.followComplete && distance < 78 && this.position.y < 98) {
      this.followProgress = clamp(this.followProgress + dt / 7.5, 0, 1);
      if (this.followProgress >= 1) {
        this.followComplete = true;
        this.callbacks.onEvent({ type: "follow-complete" });
      }
    } else if (!this.followComplete) {
      this.followProgress = Math.max(0, this.followProgress - dt * 0.045);
    }
    if (this.followComplete && !this.scanComplete && this.tool === "scan" && distance < 72) {
      this.scanProgress = clamp(this.scanProgress + dt / 5.5, 0, 1);
      if (this.scanProgress >= 1) {
        this.scanComplete = true;
        this.callbacks.onEvent({ type: "scan-complete" });
        if (!this.sideOfferSent) {
          this.sideOfferSent = true;
          window.setTimeout(() => this.callbacks.onEvent({ type: "side-offer" }), 900);
        }
      }
    }
  }

  private updateCargo(dt: number) {
    if (!this.cargo) return;
    this.cargo.velocity.x += Math.sin(THREE.MathUtils.degToRad(this.weather.windDirection)) * this.weather.windSpeed * 0.0012;
    this.cargo.velocity.z -= Math.cos(THREE.MathUtils.degToRad(this.weather.windDirection)) * this.weather.windSpeed * 0.0012;
    this.cargo.velocity.y = -Math.min(7.2, 2.8 + (this.cargo.releasedAt.y - this.cargo.mesh.position.y) * 0.035);
    this.cargo.mesh.position.addScaledVector(this.cargo.velocity, dt);
    this.cargo.mesh.rotation.y += dt * 0.4;
    if (this.cargo.mesh.position.y <= 1.1) {
      const dx = this.cargo.mesh.position.x - this.dropTarget.position.x;
      const dz = this.cargo.mesh.position.z - this.dropTarget.position.z;
      const distance = Math.hypot(dx, dz);
      const score = Math.round(clamp(100 - distance * 4.2, 10, 100));
      this.cargo.mesh.position.y = 1.1;
      this.callbacks.onEvent({ type: "drop-complete", score, distance });
      this.sideQuestActive = false;
      this.dropTarget.visible = false;
      this.cargo = undefined;
    }
  }

  private updateCollision(dt: number) {
    this.collisionCooldown = Math.max(0, this.collisionCooldown - dt);
    if (this.collisionCooldown > 0 || this.position.y > 120 || this.paused) return;
    for (const bounds of this.bounds) {
      if (
        Math.abs(this.position.x - bounds.x) < bounds.halfX + 2.1 &&
        Math.abs(this.position.z - bounds.z) < bounds.halfZ + 2.1 &&
        this.position.y < bounds.height + 2.2
      ) {
        this.position.copy(this.safePosition);
        this.heading = this.safeHeading;
        this.pitch = 0;
        this.yawRate = 0;
        this.pitchRate = 0;
        this.forward.set(Math.sin(this.heading), 0, -Math.cos(this.heading));
        this.velocity.copy(this.forward).multiplyScalar(this.speed);
        this.collisionCooldown = 2.2;
        this.callbacks.onEvent({ type: "collision" });
        return;
      }
    }
    if (this.position.y > 5) {
      this.safePosition.copy(this.position);
      this.safeHeading = this.heading;
    }
  }

  private updateLanding(dt: number) {
    this.landingElapsed += dt;
    const t = clamp(this.landingElapsed / 5.2, 0, 1);
    const smooth = t * t * (3 - 2 * t);
    const target = new THREE.Vector3(0, 3.1, 286);
    const control = this.landingStart.clone().lerp(target, 0.52);
    control.y = Math.max(this.landingStart.y + 28, 86);
    const a = this.landingStart.clone().lerp(control, smooth);
    const b = control.clone().lerp(target, smooth);
    this.position.copy(a.lerp(b, smooth));
    this.heading = THREE.MathUtils.lerp(this.heading, Math.PI, dt * 0.9);
    this.pitch = THREE.MathUtils.lerp(this.pitch, -0.08, dt * 0.8);
    this.updatePlaneVisual();
    const side = this.position.clone().add(new THREE.Vector3(20, 8, 24));
    this.camera.position.lerp(side, 1 - Math.exp(-dt * 3.4));
    this.camera.lookAt(this.position);
    if (t >= 1) {
      this.callbacks.onEvent({ type: "landed" });
      this.setMode("hangar");
    }
  }

  private updateEnvironment(dt: number) {
    if (this.rain && this.world.visible) {
      this.rain.position.x = this.camera.position.x;
      this.rain.position.z = this.camera.position.z;
      const positions = this.rain.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < positions.count; i += 1) {
        let y = positions.getY(i) - dt * 66;
        if (y < 0) y = 160;
        positions.setY(i, y);
      }
      positions.needsUpdate = true;
    }
  }

  private emitTelemetry() {
    const homeX = 0;
    const homeZ = 300;
    const homeDx = homeX - this.position.x;
    const homeDz = homeZ - this.position.z;
    const absoluteHomeBearing = Math.atan2(homeDx, -homeDz);
    const relativeHomeBearing = Math.atan2(
      Math.sin(absoluteHomeBearing - this.heading),
      Math.cos(absoluteHomeBearing - this.heading),
    );
    this.callbacks.onTelemetry({
      altitude: Math.round(this.position.y),
      speed: this.position.y >= 116 ? 8 : this.speed,
      heading: this.heading,
      positionX: Math.round(this.position.x),
      positionZ: Math.round(this.position.z),
      trainX: Math.round(this.train.position.x),
      trainZ: Math.round(this.train.position.z),
      homeDistance: Math.round(Math.hypot(homeDx, homeDz)),
      homeBearing: relativeHomeBearing,
      cruise: this.position.y >= 116,
      trainDistance: Math.round(this.position.distanceTo(this.train.position)),
      followProgress: this.followProgress,
      scanProgress: this.scanProgress,
      tool: this.tool,
      vectorMode: this.vectorMode,
    });
  }

  getStatus() {
    return {
      mode: this.mode,
      altitude: Math.round(this.position.y),
      heading: headingLabel(this.heading),
      missionActive: this.missionActive,
      cruise: this.position.y >= 116,
      followProgress: Math.round(this.followProgress * 100),
      scanProgress: Math.round(this.scanProgress * 100),
    };
  }

  private shapeInput(raw: number) {
    const deadZone = 0.03;
    const amount = Math.abs(raw);
    if (amount <= deadZone) return 0;
    const normalized = clamp((amount - deadZone) / (1 - deadZone), 0, 1);
    const exponent = THREE.MathUtils.lerp(0.65, 2.35, 0.35);
    return Math.sign(raw) * Math.pow(normalized, exponent);
  }

  private resize() {
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  }

  dispose() {
    cancelAnimationFrame(this.animationFrame);
    this.resizeObserver.disconnect();
    this.renderer.domElement.remove();
    this.renderer.dispose();
    this.scene.traverse((object) => {
      if (object instanceof THREE.Mesh || object instanceof THREE.Line || object instanceof THREE.Points) {
        object.geometry?.dispose();
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        materials.forEach((material) => material?.dispose());
      }
    });
  }
}
