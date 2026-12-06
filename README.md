# WebPulse – Predictive Network-Aware Web Application

**SpectoV National Hackathon · Web Development track · SNH-WD-04**

WebPulse is a small learning-dashboard web app that watches its own network connection, predicts when the connection is about to get worse, and changes how it works *before* the user notices: lower-resolution images, queued non-critical requests, fewer syncs, prefetched lessons and an offline copy of the app.

Built with plain HTML, CSS and JavaScript (no framework, no backend), Chart.js, the Fetch API, a Service Worker and the Cache API.

## Run it

**Option 1 – VS Code:** open the folder, right-click `index.html`, choose *Open with Live Server*.

**Option 2 – any static server:**
```
cd webpulse
python -m http.server 8000
```
then open http://localhost:8000

The service worker needs `localhost` or HTTPS, so do not open `index.html` by double-clicking it (`file://`). Chart.js loads from the cdnjs CDN, so load the page once while online.

**Deploy:** drag the whole `webpulse` folder onto Netlify Drop (https://app.netlify.com/drop). Netlify serves HTTPS, so the service worker works.

## Project structure

```
index.html        page layout
styles.css        styling
app.js            simulator, monitor, predictor, adaptation, charts, benchmark
sw.js             service worker (offline app shell, images and lessons)
assets/
  images/         4 courses x HD (~255 KB) and SD (~9 KB) JPEG
  lessons/        3 text lessons
  api/            tiny real files used for ping, sync and analytics requests
docs/             architecture, testing notes, slide outline, demo script, checklist
```

## What it does

1. **Network simulator** – Good, Slow and Degrading presets, plus sliders for added latency, request failures and bandwidth. Every request in the app goes through one fetch wrapper (`netFetch`) that makes a real request and then adds the simulated delay, failure and bandwidth limit on top.
2. **Monitoring** – a small real request every 2 seconds measures latency. The Network Information API values are shown where the browser supports them.
3. **Prediction** – a 5-reading moving average, a least-squares trend and a failure count. A warning needs 3 readings in a row and clears after 3 calm readings (no flapping). It is a simple, explainable heuristic, not machine learning, and the warning text says it is an estimate.
4. **Adaptation** – when degradation is predicted (or the browser is offline): SD images instead of HD, non-critical requests queued and sent as one batch, lessons prefetched, sync interval 5 s to 20 s, repeat requests served from cache.
5. **Offline** – the service worker caches the app files, all images and all lessons. If the real network fails, images and lessons are read from that cache.
6. **Dashboard** – live latency chart with warning threshold, request success/failure, average load time and data transferred per request type.
7. **Benchmark** – 20 modelled visits under identical degrading conditions, run without and with adaptation.

## Important: what is simulated

- The simulator adds delay, failures and bandwidth limits **on top of** your real connection. It does not throttle your actual network.
- The benchmark is a **simulation**. Network conditions are modelled and the waits are compressed so it finishes in seconds. File sizes are the real sizes of the files in `assets/`. The baseline reloads everything on every visit by design, so the benchmark shows what adaptation can save under those assumptions, not a measurement on real networks.
- Bandwidth is modelled per request; simultaneous requests do not share it.

## Browser notes

Tested in Chromium only (see `docs/TESTING.md`). The Network Information API exists in Chromium browsers and is not available in Safari or Firefox; the app shows "not supported here" and works without it.

## Documentation

- `docs/ARCHITECTURE.md` – how each part works
- `docs/TESTING.md` – what was tested and what was not
- `docs/PPT_OUTLINE.md` – 10-slide outline
- `docs/DEMO_SCRIPT.md` – 2–3 minute demo script
- `docs/SUBMISSION_CHECKLIST.md` – final checklist
- `docs/CHANGELOG.md` – changes made in this version
