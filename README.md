# Aeroway
A cozy portrait flight-life game above a living Jakarta-inspired metropolis.

Fly a little utility aircraft, explore the city, photograph and scan the Central Line, deliver an optional parcel and return to your hangar. The in-game pilot phone holds messages, missions, weather, maps, photos and the logbook. Game progress, including photographs, is saved locally in the browser.

The standalone edition runs entirely on GitHub Pages with WebGL, React and Three.js. No ChatGPT account, backend, connected app or API credentials are required. Live weather for the fixed city coordinates comes from Open-Meteo; fallback conditions are available offline. After the first successful visit, the service worker precaches the complete game shell for offline use. On mobile, install from a compatible browser's app menu.

## Develop
Use a recent Node.js (22.13+).
```sh
npm ci
npm run dev
npm run build
npm test
```
The static publish folder is `dist/`. It uses relative paths so it can be deployed below a project path such as `/aeroway/`. A Pages deployment should upload that folder, not the entire repository.

The standalone deployment has a different origin from the earlier hosted version. Browser-local old save data stays with the previous origin and does not automatically transfer.
