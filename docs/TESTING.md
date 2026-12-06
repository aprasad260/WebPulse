# Testing notes

Be honest in the submission: only the items marked TESTED were run.

## TESTED (headless Chromium 158, page served from localhost with `python -m http.server`)
- Page loads with no JavaScript errors.
- No request is sent to `index.html?wp=...`; ping, sync and images use their own files.
- All 4 course images load as real images (HD 960x540).
- Service worker registers, becomes active, controls the page, and its cache holds app files, 8 images and 3 lessons.
- Slow network: after about 7 s the alert shows "Degraded: average latency 607 ms is above the 400 ms threshold", images switch to SD (about 9 KB each), and the log shows prefetch, sync-interval change and queuing.
- Degrading network: "Network looks stable" -> "Connectivity degradation likely within approximately 4 seconds" (about 21 s in) -> "Degraded: average latency 422 ms is above the 400 ms threshold" (about 27 s in). The early warning came only a few seconds before the threshold was crossed.
- Opening a lesson loads the real lesson file.
- Benchmark runs and fills the table. One run produced (simulated): avg page time 1214 ms vs 299 ms, data 17193 KB vs 9242 KB, requests 160 vs 85, failure rate 15.0% vs 4.7%, visits with a failed critical request 10 vs 0, visits needing no critical request 0 vs 9. Numbers vary slightly between runs because the real probe time varies.
- Offline: with the network disabled and the page reloaded, the app still loads from the service worker, shows "You are offline", shows all 4 images from the offline copy, and opens a lesson "from offline copy".

## NOT tested
- Chart.js drawing. The test sandbox had no internet, so Chart.js was replaced by a stub. The chart data and titles were checked in code, but the real charts were not seen on screen. Check them yourself.
- VS Code Live Server specifically (the same files were served by Python's server).
- Netlify / HTTPS deployment.
- Firefox, Safari, Edge, phones and tablets. Layout on small screens was not checked.
- Offline Chart.js: depends on the CDN file being cached on an earlier online visit.
- Long runs (more than a few minutes) and very slow real networks.

## How to re-check quickly (5 minutes)
1. Open the page online, wait 5 s, reload once.
2. Press Slow, watch the alert and the log. Press Good, watch it recover.
3. Press Degrading, wait about 45 s.
4. Click Run benchmark; check the table and both benchmark charts.
5. In Chrome DevTools > Network, tick Offline, reload, click a lesson.
6. Check that all six charts draw and that no red errors appear in the Console.
