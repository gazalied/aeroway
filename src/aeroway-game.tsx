
import {
  AerowayEngine,
  type FlightEvent,
  type FlightTelemetry,
  type PhotoResult,
  type ToolMode,
  type WeatherVisual,
} from "./game/aeroway-engine";
import {
  Airplay,
  Aperture,
  ArrowLeft,
  BookOpen,
  Camera,
  Check,
  ChevronRight,
  CircleDollarSign,
  CloudRain,
  Compass,
  Gauge,
  Home,
  Inbox,
  Info,
  ListChecks,
  Map,
  MessageCircle,
  Navigation,
  Package,
  Pause,
  Plane,
  Play,
  Power,
  Radio,
  ScanLine,
  Send,
  Settings2,
  Smartphone,
  Sparkles,
  TrainFront,
  Volume2,
  VolumeX,
  Wind,
  Wrench,
  X,
} from "lucide-react";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";

type Phase = "title" | "story" | "hangar" | "flight" | "landing" | "summary";
type PhoneApp = "home" | "messages" | "flight-list" | "map" | "weather" | "photos" | "logbook";
type MissionStage = "idle" | "find" | "follow" | "scan" | "photo" | "complete";

type SaveData = {
  started: boolean;
  money: number;
  flights: number;
  sticker: boolean;
  railLights: boolean;
  bestPhoto: number;
  bestDrop: number;
  lastPhoto?: string;
};

type WeatherState = WeatherVisual & {
  temperature: number;
  code: number;
  label: string;
  source: "live" | "cached" | "fallback";
  updatedAt: number;
};

const SAVE_KEY = "aeroway-save-v1";
const WEATHER_KEY = "aeroway-weather-v1";
const defaultSave: SaveData = {
  started: false,
  money: 80,
  flights: 0,
  sticker: false,
  railLights: false,
  bestPhoto: 0,
  bestDrop: 0,
};

const fallbackWeather: WeatherState = {
  isDay: false,
  rainy: false,
  cloud: 55,
  windSpeed: 8,
  windDirection: 285,
  temperature: 27,
  code: 2,
  label: "Cloudy blue hour",
  source: "fallback",
  updatedAt: Date.now(),
};

const appItems: Array<{ id: PhoneApp; label: string; icon: typeof Inbox }> = [
  { id: "messages", label: "Messages", icon: MessageCircle },
  { id: "flight-list", label: "Flight List", icon: ListChecks },
  { id: "map", label: "City Map", icon: Map },
  { id: "weather", label: "Weather", icon: CloudRain },
  { id: "photos", label: "Photos", icon: Aperture },
  { id: "logbook", label: "Logbook", icon: BookOpen },
];

const toolItems: Array<{ id: ToolMode; label: string; icon: typeof Camera }> = [
  { id: "scan", label: "Scanner", icon: ScanLine },
  { id: "camera", label: "Camera", icon: Camera },
  { id: "drop", label: "Cargo", icon: Package },
];

function weatherLabel(code: number) {
  if (code === 0) return "Clear";
  if ([1, 2].includes(code)) return "Partly cloudy";
  if (code === 3) return "Overcast";
  if ([45, 48].includes(code)) return "Fog along the coast";
  if ([51, 53, 55, 56, 57].includes(code)) return "Drizzle";
  if ([61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return "Rain over the city";
  if ([95, 96, 99].includes(code)) return "Thunderstorms nearby";
  return "Mixed skies";
}

function formatJakartaTime(date = new Date()) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Jakarta",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

function formatJakartaDay(date = new Date()) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Jakarta",
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(date);
}

function useJakartaWeather() {
  const [clock, setClock] = useState(() => new Date());
  const [weather, setWeather] = useState<WeatherState>(() => {
    if (typeof window === "undefined") return fallbackWeather;
    try {
      const cached = window.localStorage.getItem(WEATHER_KEY);
      return cached ? (JSON.parse(cached) as WeatherState) : fallbackWeather;
    } catch {
      return fallbackWeather;
    }
  });

  useEffect(() => {
    const timer = window.setInterval(() => setClock(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      try {
        const response = await fetch(
          "https://api.open-meteo.com/v1/forecast?latitude=-6.1256&longitude=106.6559&current=temperature_2m,is_day,precipitation,rain,weather_code,cloud_cover,wind_speed_10m,wind_direction_10m,visibility&timezone=Asia%2FJakarta",
          { signal: controller.signal },
        );
        if (!response.ok) throw new Error("Weather unavailable");
        const payload = (await response.json()) as {
          current: {
            temperature_2m: number;
            is_day: number;
            precipitation: number;
            rain: number;
            weather_code: number;
            cloud_cover: number;
            wind_speed_10m: number;
            wind_direction_10m: number;
          };
        };
        const next: WeatherState = {
          temperature: Math.round(payload.current.temperature_2m),
          isDay: Boolean(payload.current.is_day),
          rainy: payload.current.rain > 0 || payload.current.precipitation > 0 || payload.current.weather_code >= 51,
          code: payload.current.weather_code,
          cloud: payload.current.cloud_cover,
          windSpeed: Math.round(payload.current.wind_speed_10m),
          windDirection: payload.current.wind_direction_10m,
          label: weatherLabel(payload.current.weather_code),
          source: "live",
          updatedAt: Date.now(),
        };
        setWeather(next);
        window.localStorage.setItem(WEATHER_KEY, JSON.stringify(next));
      } catch (error) {
        if ((error as Error).name === "AbortError") return;
        setWeather((current) => ({ ...current, source: current.source === "fallback" ? "fallback" : "cached" }));
      }
    };
    void load();
    const refresh = window.setInterval(load, 15 * 60_000);
    return () => {
      controller.abort();
      window.clearInterval(refresh);
    };
  }, []);

  return { weather, clock, time: formatJakartaTime(clock), day: formatJakartaDay(clock) };
}

function loadSave(): SaveData {
  if (typeof window === "undefined") return defaultSave;
  try {
    const stored = window.localStorage.getItem(SAVE_KEY);
    return stored ? { ...defaultSave, ...(JSON.parse(stored) as SaveData) } : defaultSave;
  } catch {
    return defaultSave;
  }
}

function saveGame(save: SaveData) {
  window.localStorage.setItem(SAVE_KEY, JSON.stringify(save));
}

function IconButton({
  label,
  onClick,
  children,
  className = "",
  disabled = false,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
  className?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className={`icon-button ${className}`}
    >
      {children}
    </button>
  );
}

export default function AerowayGame() {
  const canvasHost = useRef<HTMLDivElement>(null);
  const engine = useRef<AerowayEngine | null>(null);
  const audio = useRef<{ context: AudioContext; oscillator: OscillatorNode; gain: GainNode } | null>(null);
  const completionHandler = useRef<() => void>(() => undefined);
  const { weather, time, day } = useJakartaWeather();
  const initialWeather = useRef(weather);
  const [phase, setPhase] = useState<Phase>("title");
  const [save, setSave] = useState<SaveData>(defaultSave);
  const [hydrated, setHydrated] = useState(false);
  const [phoneOpen, setPhoneOpen] = useState(false);
  const [phoneApp, setPhoneApp] = useState<PhoneApp>("home");
  const [storyStep, setStoryStep] = useState(0);
  const [selectedMission, setSelectedMission] = useState(false);
  const [missionStage, setMissionStage] = useState<MissionStage>("idle");
  const [telemetry, setTelemetry] = useState<FlightTelemetry>({
    altitude: 34,
    speed: 22,
    heading: 0,
    positionX: 0,
    positionZ: 242,
    trainX: -240,
    trainZ: -108,
    homeDistance: 58,
    homeBearing: Math.PI,
    cruise: false,
    trainDistance: 999,
    followProgress: 0,
    scanProgress: 0,
    tool: "none",
    vectorMode: false,
  });
  const [toolMenu, setToolMenu] = useState(false);
  const [tool, setTool] = useState<ToolMode>("none");
  const [photo, setPhoto] = useState<PhotoResult | null>(null);
  const [sideOffer, setSideOffer] = useState(false);
  const [sideAccepted, setSideAccepted] = useState(false);
  const [dropResult, setDropResult] = useState<{ score: number; distance: number } | null>(null);
  const [collisionCount, setCollisionCount] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const [vectorMode, setVectorMode] = useState(false);
  const [muted, setMuted] = useState(false);
  const [freeFlight, setFreeFlight] = useState(false);
  const [summary, setSummary] = useState<{ gross: number; repairs: number; net: number; mainDone: boolean } | null>(null);
  const [installPrompt, setInstallPrompt] = useState<Event | null>(null);
  const missionStageRef = useRef(missionStage);
  const photoRef = useRef(photo);
  const dropRef = useRef(dropResult);
  const collisionRef = useRef(collisionCount);
  const selectedMissionRef = useRef(selectedMission);
  const saveRef = useRef(save);

  useEffect(() => {
    const task = window.setTimeout(() => {
      const next = loadSave();
      setSave(next);
      saveRef.current = next;
      setHydrated(true);
    }, 0);
    return () => window.clearTimeout(task);
  }, []);

  useEffect(() => {
    saveRef.current = save;
  }, [save]);
  useEffect(() => {
    missionStageRef.current = missionStage;
  }, [missionStage]);
  useEffect(() => {
    photoRef.current = photo;
  }, [photo]);
  useEffect(() => {
    dropRef.current = dropResult;
  }, [dropResult]);
  useEffect(() => {
    collisionRef.current = collisionCount;
  }, [collisionCount]);
  useEffect(() => {
    selectedMissionRef.current = selectedMission;
  }, [selectedMission]);

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast((current) => (current === message ? null : current)), 2800);
  }, []);

  const handleFlightEvent = useCallback(
    (event: FlightEvent) => {
      if (event.type === "follow-complete") {
        setMissionStage("scan");
        showToast("Train pace recorded. Equip the scanner.");
      }
      if (event.type === "scan-complete") {
        setMissionStage("photo");
        showToast("Rail scan complete. Frame the train on the bridge.");
      }
      if (event.type === "side-offer") setSideOffer(true);
      if (event.type === "drop-complete") {
        const result = { score: event.score, distance: event.distance };
        setDropResult(result);
        dropRef.current = result;
        showToast(`Parcel landed ${event.distance.toFixed(1)} m from target.`);
      }
      if (event.type === "collision") {
        setCollisionCount((count) => {
          collisionRef.current = count + 1;
          return count + 1;
        });
        showToast("Soft rewind — repairs will be deducted from this flight only.");
      }
      if (event.type === "landed") completionHandler.current();
    },
    [showToast],
  );

  const handleTelemetry = useCallback((next: FlightTelemetry) => {
    setTelemetry(next);
    if (missionStageRef.current === "find" && next.followProgress > 0) {
      missionStageRef.current = "follow";
      setMissionStage("follow");
    }
  }, []);

  useEffect(() => {
    if (!canvasHost.current || engine.current) return;
    const instance = new AerowayEngine(
      canvasHost.current,
      { onTelemetry: handleTelemetry, onEvent: handleFlightEvent },
      initialWeather.current,
    );
    engine.current = instance;
    return () => {
      instance.dispose();
      engine.current = null;
    };
  }, [handleFlightEvent, handleTelemetry]);

  useEffect(() => {
    engine.current?.applyWeather(weather);
  }, [weather]);

  useEffect(() => {
    engine.current?.setRailLights(save.railLights);
  }, [save.railLights]);

  useEffect(() => {
    engine.current?.setPaused(phoneOpen);
  }, [phoneOpen]);

  useEffect(() => {
    if ("serviceWorker" in navigator && import.meta.env.PROD) void navigator.serviceWorker.register(new URL("./sw.js", window.location.href)).catch(() => {});
    const onInstall = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event);
    };
    window.addEventListener("beforeinstallprompt", onInstall);
    return () => window.removeEventListener("beforeinstallprompt", onInstall);
  }, []);

  const stopAudio = useCallback(() => {
    if (!audio.current) return;
    const current = audio.current;
    current.gain.gain.setTargetAtTime(0, current.context.currentTime, 0.08);
    window.setTimeout(() => {
      current.oscillator.stop();
      void current.context.close();
    }, 180);
    audio.current = null;
  }, []);

  const startAudio = useCallback(() => {
    if (muted || audio.current) return;
    const AudioContextClass =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return;
    const context = new AudioContextClass();
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    const filter = context.createBiquadFilter();
    oscillator.type = "triangle";
    oscillator.frequency.value = 68;
    filter.type = "lowpass";
    filter.frequency.value = 260;
    gain.gain.value = 0.032;
    oscillator.connect(filter).connect(gain).connect(context.destination);
    oscillator.start();
    audio.current = { context, oscillator, gain };
  }, [muted]);

  useEffect(() => {
    if (muted) stopAudio();
  }, [muted, stopAudio]);

  const goHangar = useCallback(() => {
    setPhase("hangar");
    setPhoneOpen(false);
    setPhoneApp("home");
    stopAudio();
    window.setTimeout(() => engine.current?.setMode("hangar"), 0);
  }, [stopAudio]);

  const beginNewStory = useCallback(() => {
    const fresh = { ...defaultSave, started: true };
    saveGame(fresh);
    setSave(fresh);
    setStoryStep(0);
    setSelectedMission(false);
    selectedMissionRef.current = false;
    setPhase("story");
    setPhoneOpen(false);
    engine.current?.setMode("title");
  }, []);

  const chooseMission = useCallback(() => {
    setSelectedMission(true);
    selectedMissionRef.current = true;
    setPhoneApp("flight-list");
    showToast("Added to today’s Flight List.");
  }, [showToast]);

  const startFlight = useCallback(
    (isFree = false) => {
      setFreeFlight(isFree);
      setPhase("flight");
      setPhoneOpen(false);
      setMissionStage(isFree ? "idle" : "find");
      missionStageRef.current = isFree ? "idle" : "find";
      setPhoto(null);
      photoRef.current = null;
      setSideOffer(false);
      setSideAccepted(false);
      setDropResult(null);
      dropRef.current = null;
      setCollisionCount(0);
      collisionRef.current = 0;
      setTool("none");
      engine.current?.setMode("flight");
      engine.current?.setMissionActive(!isFree);
      engine.current?.setTool("none");
      startAudio();
    },
    [startAudio],
  );

  const takePhoto = useCallback(() => {
    const result = engine.current?.capturePhoto();
    if (!result) return;
    setPhoto(result);
    photoRef.current = result;
    if (missionStageRef.current === "photo" && result.score >= 45) {
      setMissionStage("complete");
      missionStageRef.current = "complete";
      showToast(`Photo scored ${result.score}. Main commission complete.`);
    } else if (missionStageRef.current === "photo") {
      showToast(`Photo scored ${result.score}. Reframe the train and try for 45+.`);
    } else {
      showToast(`Practice photo scored ${result.score}.`);
    }
  }, [showToast]);

  const selectTool = useCallback((nextTool: ToolMode) => {
    setTool(nextTool);
    engine.current?.setTool(nextTool);
    setToolMenu(false);
  }, []);

  const acceptSideQuest = useCallback(() => {
    setSideOffer(false);
    setSideAccepted(true);
    engine.current?.activateSideQuest();
    showToast("Rooftop parcel added. The amber beam marks the drop zone.");
  }, [showToast]);

  const completeFlight = useCallback(() => {
    const mainDone = missionStageRef.current === "complete" && selectedMissionRef.current;
    const photoScore = photoRef.current?.score ?? 0;
    const dropScore = dropRef.current?.score ?? 0;
    const gross = (mainDone ? 120 + photoScore : 20) + (dropScore ? 30 + Math.round(dropScore * 0.45) : 0);
    const repairs = Math.min(gross, collisionRef.current * 8);
    const net = gross - repairs;
    const previous = saveRef.current;
    const next: SaveData = {
      ...previous,
      started: true,
      money: previous.money + net,
      flights: previous.flights + 1,
      sticker: previous.sticker || mainDone,
      railLights: previous.railLights || mainDone,
      bestPhoto: Math.max(previous.bestPhoto, photoScore),
      bestDrop: Math.max(previous.bestDrop, dropScore),
      lastPhoto: photoRef.current?.dataUrl ?? previous.lastPhoto,
    };
    saveGame(next);
    setSave(next);
    setSummary({ gross, repairs, net, mainDone });
    setPhase("summary");
    stopAudio();
  }, [stopAudio]);

  useEffect(() => {
    completionHandler.current = completeFlight;
  }, [completeFlight]);

  const returnHome = useCallback(() => {
    setPhoneOpen(false);
    setPhase("landing");
    engine.current?.beginLanding();
  }, []);

  const toggleVector = useCallback(() => {
    setVectorMode((current) => {
      engine.current?.setVectorMode(!current);
      return !current;
    });
  }, []);

  const install = useCallback(async () => {
    if (!installPrompt) return;
    const prompt = installPrompt as Event & { prompt?: () => Promise<void> };
    await prompt.prompt?.();
    setInstallPrompt(null);
  }, [installPrompt]);

  const objective = useMemo(() => {
    if (freeFlight) return "Free flight — explore anywhere, then climb to Cruise when you want the phone.";
    if (missionStage === "find") return `Locate the Central Line train · ${telemetry.trainDistance} m`;
    if (missionStage === "follow") return "Match the train’s path and stay nearby.";
    if (missionStage === "scan") return "Equip Scanner and hold close to the train.";
    if (missionStage === "photo") return "Equip Camera and photograph the train crossing the bridge.";
    if (missionStage === "complete") return "Commission complete. Explore, finish the parcel, or return home.";
    return "Choose a commission from the hangar phone.";
  }, [freeFlight, missionStage, telemetry.trainDistance]);

  useEffect(() => {
    const context = (
      document as unknown as {
        modelContext?: {
          registerTool: (tool: Record<string, unknown>, options?: { signal: AbortSignal }) => unknown;
        };
      }
    ).modelContext;
    if (!context?.registerTool) return;
    const lifecycle = new AbortController();
    const register = (toolDefinition: Record<string, unknown>) => {
      try {
        void Promise.resolve(context.registerTool(toolDefinition, { signal: lifecycle.signal })).catch(() => undefined);
      } catch {
        // The game remains fully usable in browsers without WebMCP support.
      }
    };
    register({
      name: "read_aeroway_status",
      title: "Read Aeroway status",
      description: "Read the current Aeroway screen, save progress, weather, and active flight status without changing the game.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      annotations: { readOnlyHint: true, untrustedContentHint: false },
      execute: async () => ({
        phase,
        money: save.money,
        completedFlights: save.flights,
        selectedMission,
        weather: weather.label,
        flight: engine.current?.getStatus() ?? null,
      }),
    });
    register({
      name: "start_aeroway_story",
      title: "Start Aeroway story",
      description: "Start a fresh Aeroway story save and open the license introduction.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      annotations: { readOnlyHint: false, untrustedContentHint: false },
      execute: async () => {
        beginNewStory();
        return { status: "story_started", chapter: "Private Utility License" };
      },
    });
    register({
      name: "select_aeroway_commission",
      title: "Select Aeroway commission",
      description: "Add The Last Train Through Central commission to the visible Flight List while in the hangar.",
      inputSchema: {
        type: "object",
        properties: { commissionId: { type: "string", enum: ["last-train-central"] } },
        required: ["commissionId"],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false, untrustedContentHint: false },
      execute: async (input: unknown) => {
        const value = input as { commissionId?: string };
        if (value.commissionId !== "last-train-central") throw new Error("Unknown commission");
        if (phase !== "hangar") throw new Error("Commission can only be selected in the hangar");
        chooseMission();
        return { status: "selected", commissionId: value.commissionId };
      },
    });
    return () => lifecycle.abort();
  }, [beginNewStory, chooseMission, phase, save.flights, save.money, selectedMission, weather.label]);

  const phoneIsFlight = phase === "flight";

  return (
    <main className="aeroway-shell">
      <div ref={canvasHost} className="canvas-host" />
      <div className="atmosphere-noise" aria-hidden="true" />

      <header className="world-status">
        <div>
          <span className="eyebrow">WESTERN AEROWAY · JKT</span>
          <strong>{time}</strong>
        </div>
        <div className="weather-chip">
          {weather.rainy ? <CloudRain size={16} /> : <Wind size={16} />}
          <span>{weather.temperature}° · {weather.label}</span>
        </div>
      </header>

      {phase === "title" && (
        <section className="title-screen" aria-label="Aeroway main menu">
          <div className="title-copy">
            <span className="title-kicker">A PERSONAL FLIGHT LIFE</span>
            <h1>AEROWAY</h1>
            <p>One little plane. One enormous city. Take the work that suits the evening.</p>
          </div>
          <div className="title-menu">
            {hydrated && save.started && (
              <button className="primary-action" onClick={goHangar} type="button">
                <Play size={19} fill="currentColor" /> Continue · {save.flights} flights
              </button>
            )}
            <button className={save.started ? "secondary-action" : "primary-action"} onClick={beginNewStory} type="button">
              <Sparkles size={19} /> New story
            </button>
            <button className="secondary-action" onClick={() => startFlight(true)} type="button">
              <Navigation size={19} /> Free flight
            </button>
            {installPrompt && (
              <button className="quiet-action" onClick={install} type="button">
                <Smartphone size={18} /> Install Aeroway
              </button>
            )}
          </div>
          <div className="title-context">
            <span>{day}</span>
            <span>Live Tangerang weather · {weather.source}</span>
          </div>
        </section>
      )}

      {phase === "story" && (
        <section className="story-screen" aria-label="Aeroway opening story">
          <div className="story-card">
            <div className="license-mark"><Plane size={26} /></div>
            <span className="eyebrow">CHAPTER 00 · CLEARANCE</span>
            {storyStep === 0 && (
              <>
                <h2>PRIVATE UTILITY PILOT</h2>
                <p>Your license arrived at 06:42. It permits one aircraft, daylight or night operations, and useful work above the metropolitan aeroways.</p>
              </>
            )}
            {storyStep === 1 && (
              <>
                <h2>HALL 7, WESTERN COAST</h2>
                <p>The old transport hall comes with a desk, a runway slot, and—somehow—a perfectly ordinary little house built inside it.</p>
              </>
            )}
            {storyStep === 2 && (
              <>
                <h2>YOUR FIRST MORNING</h2>
                <p>The plane is ready. The city is already asking for small favors. You may work, wander, photograph, or simply fly.</p>
              </>
            )}
            <button
              className="primary-action"
              type="button"
              onClick={() => {
                if (storyStep < 2) setStoryStep((step) => step + 1);
                else goHangar();
              }}
            >
              {storyStep < 2 ? "Continue" : "Open the hangar"}<ChevronRight size={19} />
            </button>
            <span className="story-count">{storyStep + 1} / 3</span>
          </div>
        </section>
      )}

      {phase === "hangar" && !phoneOpen && (
        <section className="hangar-ui" aria-label="Hangar workspace">
          <div className="hangar-label">
            <span className="eyebrow">HALL 7 · HOME / WORKSHOP</span>
            <h2>Good {weather.isDay ? "day" : "evening"}.</h2>
            <p>The desk lamp is on. One new request is waiting.</p>
          </div>
          <div className="hangar-points">
            <button type="button" onClick={() => { setPhoneOpen(true); setPhoneApp("home"); }}>
              <Smartphone size={22} /><span>Phone</span><small>1 new request</small>
            </button>
            <button type="button" onClick={() => showToast(save.sticker ? "Railway sticker fitted. The plane is yours." : "Finish a city commission to earn your first sticker.") }>
              <Wrench size={22} /><span>Workbench</span><small>Customize plane</small>
            </button>
            <button type="button" onClick={() => { saveGame(save); showToast("Rested. Save kept on this device."); }}>
              <Home size={22} /><span>Little house</span><small>Rest & save</small>
            </button>
          </div>
          <div className="hangar-footer">
            <div><CircleDollarSign size={17} /><span>Rp {save.money.toLocaleString("id-ID")}k</span></div>
            <IconButton label="Return to title" onClick={() => { setPhase("title"); engine.current?.setMode("title"); }}><Power size={19} /></IconButton>
          </div>
        </section>
      )}

      {(phase === "flight" || phase === "landing") && !phoneOpen && (
        <section className="flight-ui" aria-label="Flight instruments">
          <div className="flight-topbar">
            <div className="instrument"><span>ALT</span><strong>{telemetry.altitude}</strong><small>m</small></div>
            <div className="objective-card">
              <span>{freeFlight ? "OPEN SKY" : "COMMISSION"}</span>
              <p>{phase === "landing" ? "Autoland engaged · returning to Hall 7" : objective}</p>
            </div>
            <IconButton label={muted ? "Unmute engine" : "Mute engine"} onClick={() => setMuted((value) => !value)}>
              {muted ? <VolumeX size={19} /> : <Volume2 size={19} />}
            </IconButton>
          </div>

          {phase === "flight" && telemetry.cruise && (
            <button
              type="button"
              className="cruise-card"
              onClick={() => { setPhoneOpen(true); setPhoneApp("map"); }}
            >
              <Pause size={18} />
              <span><strong>CRUISE HOLD</strong><small>Aircraft stable · tap to open phone</small></span>
              <ChevronRight size={18} />
            </button>
          )}

          {missionStage === "follow" && (
            <ProgressWidget label="Pace match" value={telemetry.followProgress} icon={<TrainFront size={17} />} />
          )}
          {missionStage === "scan" && (
            <ProgressWidget label="Rail coverage" value={telemetry.scanProgress} icon={<ScanLine size={17} />} />
          )}

          {phase === "flight" && <FlightMiniMap telemetry={telemetry} />}

          {sideOffer && (
            <div className="radio-offer">
              <Radio size={20} />
              <div><strong>Nearby request</strong><p>Could you drop a parcel at the rooftop market?</p></div>
              <button type="button" onClick={acceptSideQuest}>Accept</button>
              <IconButton label="Pass on request" onClick={() => setSideOffer(false)}><X size={18} /></IconButton>
            </div>
          )}

          {photo && tool === "camera" && (
            <div className="score-pop"><Camera size={16} /> Latest frame · {photo.score}</div>
          )}
          {dropResult && <div className="score-pop drop"><Package size={16} /> Drop · {dropResult.score}</div>}

          {phase === "flight" && (
            <div className="flight-bottom">
              <div className={`tool-fan ${toolMenu ? "open" : ""}`}>
                {toolItems.map((item, index) => {
                  const ToolIcon = item.icon;
                  const unavailable = item.id === "drop" && !sideAccepted;
                  return (
                    <button
                      type="button"
                      key={item.id}
                      disabled={unavailable}
                      className={tool === item.id ? "active" : ""}
                      style={{ "--tool-index": index } as React.CSSProperties}
                      onClick={() => selectTool(item.id)}
                      title={unavailable ? "Accept a cargo request first" : item.label}
                    >
                      <ToolIcon size={21} /><span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
              {tool === "camera" && (
                <button className="tool-action shutter" type="button" onClick={takePhoto}><Camera size={22} /> Capture</button>
              )}
              {tool === "drop" && sideAccepted && !dropResult && (
                <button className="tool-action drop-action" type="button" onClick={() => engine.current?.releaseCargo()}><Package size={22} /> Release</button>
              )}
              <button className={`tool-hub ${toolMenu ? "active" : ""}`} type="button" onClick={() => setToolMenu((value) => !value)}>
                <Settings2 size={24} /><span>Tools</span>
              </button>
              <IconButton label="Toggle vector city" onClick={toggleVector} className={vectorMode ? "vector-active" : ""}><ScanLine size={20} /></IconButton>
            </div>
          )}
          {phase === "flight" && <div className="control-hint">Drag to steer · pull down to climb · two fingers inspect camera</div>}
        </section>
      )}

      {phoneOpen && (
        <PhoneView
          app={phoneApp}
          setApp={setPhoneApp}
          close={() => setPhoneOpen(false)}
          time={time}
          day={day}
          weather={weather}
          save={save}
          selectedMission={selectedMission}
          chooseMission={chooseMission}
          startFlight={() => startFlight(false)}
          inFlight={phoneIsFlight}
          canReturn={freeFlight || missionStage === "complete"}
          returnHome={returnHome}
          telemetry={telemetry}
        />
      )}

      {phase === "summary" && summary && (
        <section className="summary-screen">
          <div className="summary-card">
            <div className="summary-plane"><Plane size={34} /></div>
            <span className="eyebrow">FLIGHT LOG · {time}</span>
            <h2>{summary.mainDone ? "The city noticed." : "Welcome home."}</h2>
            <p>{summary.mainDone ? "Central Line bridge lights now remain on after dark. A small part of the city is different because you flew today." : "No commission required. The time in the air still counts."}</p>
            <div className="summary-grid">
              <div><span>Photo</span><strong>{photo?.score ?? "—"}</strong></div>
              <div><span>Drop</span><strong>{dropResult?.score ?? "—"}</strong></div>
              <div><span>Gross</span><strong>+{summary.gross}k</strong></div>
              <div><span>Repairs</span><strong>-{summary.repairs}k</strong></div>
            </div>
            <div className="summary-total"><span>Flight earnings</span><strong>Rp {summary.net}k</strong></div>
            {summary.mainDone && <div className="reward"><Sparkles size={18} /> Central Line railway sticker earned</div>}
            <button className="primary-action" type="button" onClick={goHangar}>Back in the hangar <ChevronRight size={19} /></button>
          </div>
        </section>
      )}

      {toast && <output className="toast" aria-live="polite">{toast}</output>}
      <div className="landscape-note"><Smartphone size={26} /><strong>Rotate to portrait</strong><span>Aeroway is designed for one-handed phone play.</span></div>
    </main>
  );
}

function ProgressWidget({ label, value, icon }: { label: string; value: number; icon: React.ReactNode }) {
  return (
    <div className="progress-widget">
      <div>{icon}<span>{label}</span><strong>{Math.round(value * 100)}%</strong></div>
      <div className="progress-track"><span style={{ width: `${value * 100}%` }} /></div>
    </div>
  );
}

function PhoneView({
  app,
  setApp,
  close,
  time,
  day,
  weather,
  save,
  selectedMission,
  chooseMission,
  startFlight,
  inFlight,
  canReturn,
  returnHome,
  telemetry,
}: {
  app: PhoneApp;
  setApp: (app: PhoneApp) => void;
  close: () => void;
  time: string;
  day: string;
  weather: WeatherState;
  save: SaveData;
  selectedMission: boolean;
  chooseMission: () => void;
  startFlight: () => void;
  inFlight: boolean;
  canReturn: boolean;
  returnHome: () => void;
  telemetry: FlightTelemetry;
}) {
  return (
    <section className="phone-os" aria-label="Pilot phone">
      <header className="phone-status">
        <div><strong>{time}</strong><span>WESTERN CELL</span></div>
        <div><span>{weather.temperature}°</span><Wind size={15} /><span>{weather.windSpeed} km/h</span></div>
      </header>
      <div className="phone-titlebar">
        {app !== "home" ? (
          <button type="button" onClick={() => setApp("home")}><ArrowLeft size={21} /> Apps</button>
        ) : <span className="eyebrow">PILOT PHONE</span>}
        <IconButton label="Close phone" onClick={close}><X size={21} /></IconButton>
      </div>

      <div className="phone-content">
        {app === "home" && (
          <>
            <div className="phone-greeting"><span>{day}</span><h2>{inFlight ? "Cruise is holding." : "What are we flying?"}</h2><p>{inFlight ? `Altitude ${telemetry.altitude} m · the plane will wait.` : "One new commission. No obligation."}</p></div>
            <div className="app-grid">
              {appItems.map((item) => {
                const AppIcon = item.icon;
                return <button type="button" key={item.id} onClick={() => setApp(item.id)}><span><AppIcon size={24} /></span><strong>{item.label}</strong>{item.id === "messages" && <i>1</i>}</button>;
              })}
            </div>
          </>
        )}

        {app === "messages" && (
          <div className="phone-page">
            <div className="page-heading"><Inbox size={23} /><div><span>MESSAGES</span><h2>New work nearby</h2></div></div>
            <article className="message-thread">
              <div className="sender"><span>CL</span><div><strong>Central Line Office</strong><small>06:48 · Verified dispatcher</small></div></div>
              <h3>The Last Train Through Central</h3>
              <p>Morning. The final overnight train is crossing the old elevated line. We need its pace logged, a structural scan, and one clean photograph as it passes the canal bridge.</p>
              <ul><li>Follow the train</li><li>Scan rail supports</li><li>Photograph the bridge crossing</li></ul>
              <div className="message-meta"><span>Est. 8–12 min</span><span>Base 120k + quality</span></div>
              <button className="phone-primary" type="button" onClick={chooseMission} disabled={selectedMission}>
                {selectedMission ? <><Check size={18} /> In Flight List</> : <><Send size={18} /> Forward to Flight List</>}
              </button>
            </article>
          </div>
        )}

        {app === "flight-list" && (
          <div className="phone-page">
            <div className="page-heading"><ListChecks size={23} /><div><span>TODAY</span><h2>Flight List</h2></div></div>
            {selectedMission ? (
              <article className="flight-card">
                <div className="flight-card-top"><TrainFront size={25} /><div><span>MAIN COMMISSION</span><h3>The Last Train Through Central</h3></div></div>
                <ol><li><span>01</span>Match the train</li><li><span>02</span>Scan the line</li><li><span>03</span>Take the photograph</li></ol>
                {!inFlight && <button className="phone-primary" type="button" onClick={startFlight}><Plane size={19} /> Begin flight</button>}
              </article>
            ) : <div className="empty-state"><Plane size={36} /><h3>Nothing loaded</h3><p>Forward a request from Messages, or fly without a plan.</p><button type="button" onClick={() => setApp("messages")}>Open Messages</button></div>}
            {inFlight && (
              <article className="return-card"><span>RETURN</span><h3>Autoland to Hall 7</h3><p>{canReturn ? "Your plane will climb, route west, and land cinematically." : "The main commission is unfinished, but you may still return without penalty."}</p><button className="phone-primary" type="button" onClick={returnHome}><Home size={19} /> Return home</button></article>
            )}
          </div>
        )}

        {app === "map" && (
          <div className="phone-page map-page">
            <div className="page-heading"><Map size={23} /><div><span>LIVE CITY MAP</span><h2>West Metro Aeroways</h2></div></div>
            <CityMap inFlight={inFlight} railLights={save.railLights} telemetry={telemetry} />
            {inFlight && (
              <div className="home-guidance">
                <Home size={19} />
                <div><strong>Hall 7 hangar</strong><span>{telemetry.homeDistance} m · {relativeBearingLabel(telemetry.homeBearing)}</span></div>
                <Navigation size={20} style={{ transform: `rotate(${THREE_DEGREES(telemetry.homeBearing)}deg)` }} />
              </div>
            )}
            <div className="map-key"><span><i className="plane-dot" />Your aircraft</span><span><i className="train-dot" />Central Line</span><span><i className="target-dot" />Commission area</span></div>
            <p className="map-note">The map marks destinations, not routes. Every boulevard and altitude is yours to choose.</p>
          </div>
        )}

        {app === "weather" && (
          <div className="phone-page">
            <div className="page-heading"><CloudRain size={23} /><div><span>TANGERANG · LIVE</span><h2>{weather.label}</h2></div></div>
            <div className="weather-hero"><strong>{weather.temperature}°</strong><span>Real-time city conditions</span></div>
            <div className="weather-grid"><div><Wind size={19} /><span>Wind</span><strong>{weather.windSpeed} km/h</strong></div><div><Compass size={19} /><span>Direction</span><strong>{Math.round(weather.windDirection)}°</strong></div><div><CloudRain size={19} /><span>Cloud</span><strong>{weather.cloud}%</strong></div><div><Gauge size={19} /><span>Flight</span><strong>{weather.rainy ? "Wet" : "Clear"}</strong></div></div>
            <div className="weather-advice"><Info size={18} /><p>{weather.rainy ? "Rain reduces distant visibility and makes cargo drift harder to judge." : "Good visibility. Coastal crosswind still affects parachute drops."}</p></div>
            <small className="attribution">Weather data by Open-Meteo · {weather.source}</small>
          </div>
        )}

        {app === "photos" && (
          <div className="phone-page">
            <div className="page-heading"><Aperture size={23} /><div><span>SKYFRAME</span><h2>Your photographs</h2></div></div>
            {save.lastPhoto ? <div className="photo-entry"><img src={save.lastPhoto} alt="Your latest in-game aerial photograph" width={420} height={560} /><div><span>Best stock score</span><strong>{save.bestPhoto}</strong></div></div> : <div className="empty-state"><Camera size={36} /><h3>No photographs yet</h3><p>Equip the camera during flight. The city, framing, timing, and stability determine the score.</p></div>}
          </div>
        )}

        {app === "logbook" && (
          <div className="phone-page">
            <div className="page-heading"><BookOpen size={23} /><div><span>PERSONAL RECORD</span><h2>Flight logbook</h2></div></div>
            <div className="log-stats"><div><strong>{save.flights}</strong><span>Flights</span></div><div><strong>{save.bestPhoto || "—"}</strong><span>Best photo</span></div><div><strong>{save.bestDrop || "—"}</strong><span>Best drop</span></div></div>
            <div className="city-change"><span className={save.railLights ? "complete" : ""}><Airplay size={19} /></span><div><strong>Central Line lights</strong><p>{save.railLights ? "Permanent change: the canal bridge is illuminated after dark." : "Complete the Central Line commission to change this part of the city."}</p></div></div>
            <div className="city-change"><span className={save.sticker ? "complete" : ""}><Sparkles size={19} /></span><div><strong>Railway sticker</strong><p>{save.sticker ? "Unlocked and fitted at the workbench." : "An empty place remains on the fuselage."}</p></div></div>
          </div>
        )}
      </div>
    </section>
  );
}

function mapCoordinate(x: number, z: number, width: number, height: number, padding: number) {
  const usableWidth = width - padding * 2;
  const usableHeight = height - padding * 2;
  return {
    x: padding + clampNumber((x + 420) / 840, 0, 1) * usableWidth,
    y: padding + clampNumber((z + 520) / 1140, 0, 1) * usableHeight,
  };
}

function clampNumber(value: number, minimum: number, maximum: number) {
  return Math.max(minimum, Math.min(maximum, value));
}

function THREE_DEGREES(radians: number) {
  return radians * 180 / Math.PI;
}

function relativeBearingLabel(radians: number) {
  const degrees = Math.round(Math.abs(THREE_DEGREES(radians)));
  if (degrees < 18) return "straight ahead";
  if (degrees > 162) return "behind you";
  return `${degrees}° ${radians > 0 ? "right" : "left"}`;
}

function FlightMiniMap({ telemetry }: { telemetry: FlightTelemetry }) {
  const plane = mapCoordinate(telemetry.positionX, telemetry.positionZ, 100, 100, 7);
  const train = mapCoordinate(telemetry.trainX, telemetry.trainZ, 100, 100, 7);
  const home = mapCoordinate(0, 300, 100, 100, 7);
  return (
    <aside className="flight-minimap" aria-label={`Navigation map. Hall 7 is ${telemetry.homeDistance} metres, ${relativeBearingLabel(telemetry.homeBearing)}.`}>
      <div><Map size={15} /><strong>NAV</strong><span>N↑</span></div>
      <svg viewBox="0 0 100 100" role="img" aria-label="Live aircraft, train and hangar positions">
        <rect x="0" y="0" width="100" height="100" />
        <path d="M50 5 L50 95 M5 42 L95 42" />
        <line x1={plane.x} y1={plane.y} x2={home.x} y2={home.y} />
        <circle className="mini-home" cx={home.x} cy={home.y} r="5" />
        <circle className="mini-train" cx={train.x} cy={train.y} r="3" />
        <path className="mini-plane" d="M0 -5 L3 4 L0 2 L-3 4 Z" transform={`translate(${plane.x} ${plane.y}) rotate(${THREE_DEGREES(telemetry.heading)})`} />
        <text x={home.x + 7} y={home.y + 3}>H7</text>
      </svg>
      <p><Home size={13} /><span>Hall 7 · {telemetry.homeDistance} m</span><strong>{relativeBearingLabel(telemetry.homeBearing)}</strong></p>
    </aside>
  );
}

function CityMap({ inFlight, railLights, telemetry }: { inFlight: boolean; railLights: boolean; telemetry: FlightTelemetry }) {
  const plane = mapCoordinate(telemetry.positionX, telemetry.positionZ, 320, 360, 18);
  const train = mapCoordinate(telemetry.trainX, telemetry.trainZ, 320, 360, 18);
  const home = mapCoordinate(0, 300, 320, 360, 18);
  return (
    <svg className="city-map" viewBox="0 0 320 360" role="img" aria-label="Stylized city map showing the coast, central skyline, train, mountain, hangar and mission area">
      <rect width="320" height="360" fill="#e8e1d2" />
      <path d="M0 50 C65 63 115 43 166 57 C220 70 267 40 320 52 L320 0 L0 0 Z" fill="#7ba4ac" />
      <path d="M148 54 L170 360" stroke="#b8a987" strokeWidth="34" />
      <path d="M0 174 L320 205" stroke="#b8a987" strokeWidth="28" />
      <path d="M8 90 L314 137" stroke={railLights ? "#c76b45" : "#66777b"} strokeWidth="7" strokeDasharray="3 5" />
      <g fill="#667777">
        <rect x="34" y="94" width="72" height="54" /><rect x="206" y="80" width="68" height="70" />
        <rect x="24" y="210" width="95" height="62" /><rect x="200" y="226" width="91" height="58" />
        <rect x="53" y="292" width="65" height="38" /><rect x="202" y="305" width="49" height="30" />
      </g>
      <path d="M210 337 L244 274 L274 337 Z" fill="#507260" />
      {inFlight && <line x1={plane.x} y1={plane.y} x2={home.x} y2={home.y} stroke="#d47748" strokeWidth="2" strokeDasharray="5 5" />}
      <circle cx={home.x} cy={home.y} r="9" fill="#d19a54" />
      <circle cx="160" cy="139" r="15" fill="none" stroke="#c95a48" strokeWidth="4" />
      <rect x={train.x - 10} y={train.y - 4} width="20" height="8" rx="2" fill="#c95a48" />
      {inFlight && <path d="M0 -9 l6 15 -6 -3 -6 3 Z" fill="#234f59" transform={`translate(${plane.x} ${plane.y}) rotate(${THREE_DEGREES(telemetry.heading)})`} />}
      <text x="14" y="27">JAVA SEA</text><text x="206" y="176">CENTRAL</text><text x={home.x + 13} y={home.y + 3}>HALL 7</text><text x="222" y="354">SALAK</text>
    </svg>
  );
}
