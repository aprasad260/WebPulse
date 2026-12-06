# Slide outline (10 slides)

1. **Title** – WebPulse: Predictive Network-Aware Web App. Name, SNH-WD-04, SpectoV National Hackathon.
2. **Problem** – Web apps react to bad networks only after they are slow. Users see spinners, failures, lost work.
3. **Idea** – Anticipate degradation and change behaviour before it hurts.
4. **How it works** – Monitor -> Predict -> Adapt (one diagram, three boxes).
5. **Prediction** – 5-reading moving average + trend + failure count, 3-in-a-row rule so it does not flap. Explainable, no ML claim.
6. **Adaptive actions** – SD images (255 KB -> 9 KB), queued analytics sent as a batch, lessons prefetched, sync 5 s -> 20 s, offline-first.
7. **Live demo** – Screenshot: chips, warning banner, activity log.
8. **Results (simulated)** – Benchmark chart, clearly labelled SIMULATED, with your own latest numbers and a one-line note that the baseline reloads everything by design.
9. **Tech and offline** – HTML/CSS/vanilla JS, Fetch API wrapper, Service Worker + Cache API, Chart.js; works offline after the first visit.
10. **Limits and next steps** – Heuristic prediction, simulated network, tested in Chromium only. Next: real-user monitoring, per-resource prediction, shared bandwidth model, ML on real traces.
