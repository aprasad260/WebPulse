# Changes in this version

Fixed
- Requests no longer all go to `index.html`. Ping, sync, analytics, images and lessons are real separate files in `assets/`.
- "Low-resolution images" are now real: a separate SD file (~9 KB) replaces the HD file (~255 KB). Data usage uses real file sizes.
- Offline: service worker now precaches images and lessons; the app falls back to the cached copy when the network fails (also after a reload).
- Failed requests are no longer averaged into the load-time chart.
- "Prefetch" message no longer claims lessons are cached when offline.
- Benchmark is labelled SIMULATED in the title, table, note and chart titles; time and data are now in two separate charts; visits with no critical request are listed.
- Chart titles and axis labels clarified. A chart error can no longer break the app.
- Added empty favicon (no console 404).

Unchanged: design, simulator, predictor, adaptive actions, dashboard layout.
