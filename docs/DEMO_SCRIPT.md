# Demo script (about 2 min 45 s)

**Before you start:** open the deployed (or localhost) page, wait 5 s, reload once, set mode to Good. Keep the activity log and charts visible. Have DevTools closed.

**0:00 – Problem (20 s)**
"Most web apps only react after the network is already slow. WebPulse predicts the slowdown and adapts first."

**0:20 – The app (25 s)**
"This is a learning dashboard. Every request goes through one fetch wrapper. It makes a real request, then adds simulated delay, failures and bandwidth limits. The chips at the top show real and simulated latency."

**0:45 – Degrading network (60 s)**
Click Degrading.
"Latency is rising. WebPulse tracks a moving average and the trend. Here is the early warning: degradation likely within a few seconds. This is an estimate from the trend, not a guarantee."
Point at the log as it fills:
"Images switched from HD, about 255 KB, to SD, about 9 KB. Lessons were prefetched. Non-critical requests are queued and sent as one batch. Sync slows from every 5 to every 20 seconds."
Press Good: "When the network recovers, it returns to normal."

**1:45 – Dashboard and benchmark (40 s)**
"These charts show latency against the warning threshold, request success and failure, load time and data transferred."
Click Run benchmark.
"This is a simulation: 20 modelled visits under identical degrading conditions, with and without WebPulse. The baseline reloads everything every time, so these numbers show what adaptation can save under those assumptions. They are not a real-network measurement."

**2:25 – Offline (20 s)**
Turn on Offline in DevTools (or airplane mode), reload, click a lesson.
"The service worker cached the app, images and lessons, so it still opens."

**2:45 – Close (10 s)**
"WebPulse: monitor, predict, adapt. Plain JavaScript, no backend. Thank you."

**If something breaks:** skip the offline step and say it works after the first online visit; never claim a result you did not see on screen.
