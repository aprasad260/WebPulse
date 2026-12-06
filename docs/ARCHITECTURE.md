# Architecture

## Request flow
All app requests go through `netFetch(url, options)` in `app.js`:
1. Makes a **real** `fetch` (with `?wp=<timestamp>` and `cache: 'no-store'`) to a real file in `assets/`.
2. Reads the real file size (`blob.size`) and remembers it.
3. Adds **simulated** latency + transfer time (`bytes x 8 / kbps`), and rolls the dice for a simulated failure.
4. If the real network fails and `offlineOk` is set, returns the copy stored by the service worker instead.
5. Records stats (times of successful requests, bytes, success/failure counts).

Request types: `ping` (assets/api/ping.txt), `sync`, `analytics`, `hi`/`lo` images, `resource` (lessons).

## Prediction (`Predictor`)
Uses only readings actually collected, one every 2 s.
- **Level:** moving average of the last 5 successful latency readings.
- **Trend:** least-squares slope over those readings (ms per reading).
- **Forecast:** if the trend continues for 20 s, will the average pass the warning threshold?
- **Failures:** 2 or more failed readings in the last 5 also counts as risk.
- **Hysteresis:** a risk must repeat `need` times (default 3) to raise a warning, and `need` calm readings clear it.
Thresholds (warn = 400 ms, need = 3, rise = 25 ms/reading) are editable in the UI.

Warning messages are shown only when their condition is true: over the threshold, failures, or rising trend with an estimated number of seconds (labelled as an estimate).

## Adaptation (`adapt`)
On: low-resolution (SD) images, non-critical requests queued (max 50) and sent as one batch, lessons prefetched, sync every 20 s instead of 5 s, repeat requests served from an in-memory cache (60 s). Off: back to HD, queue flushed, sync every 5 s.

## Service worker (`sw.js`)
- Precaches app files, 8 images, 3 lessons and Chart.js (one failed file does not block install).
- App files: network first (3 s timeout), then cache. CDN: cache first.
- Requests with `?wp=` are never touched, so monitoring and simulated requests always hit the real network.
- Cache name `webpulse-v3` must match `OFFLINE_CACHE` in `app.js`. When you change files, bump both.

## Benchmark
20 visits, conditions get worse each visit (same "dice" for both runs). Each visit loads 4 images, a sync and 2 analytics calls. With adaptation after degradation is predicted: SD images, cached images are reused, fewer syncs, analytics skipped. Real latency is probed with the tiny ping file; transfer time uses the real file sizes. Visits that need no critical request are counted as 0 ms and listed in the table.

## Known limitations
- Prediction is a heuristic on a short window; it can miss sudden drops and cannot see the future.
- The simulator does not throttle the real network and does not share bandwidth between parallel requests.
- Benchmark is a simulation and favours adaptation by design (the baseline never reuses anything).
- Chart.js comes from a CDN (precached by the service worker after the first online visit).
- In-memory caches are lost on reload; the service-worker cache persists.
