'use strict';
/* ========== Helpers & settings ========== */
const $ = id => document.getElementById(id);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0;
const save = (k, v) => { try { localStorage.setItem('wp_' + k, JSON.stringify(v)); } catch {} };
const load = (k, d) => { try { return JSON.parse(localStorage.getItem('wp_' + k)) ?? d; } catch { return d; } };

// Real files live in /assets. SIZES are the sizes of those files (fallback only): as soon as a file has been
// downloaded, its true size is stored in sizeOf and used for data usage and for the simulated bandwidth delay.
const SIZES = { hi: 257000, lo: 9200, resource: 6100, sync: 46, analytics: 18, ping: 2 };
const sizeOf = {};
const ENDPOINT = { ping: 'assets/api/ping.txt', sync: 'assets/api/sync.json', analytics: 'assets/api/analytics.json' };
const SLUGS = ['networking', 'ml-basics', 'web-performance', 'cyber-security'];
const LESSONS = ['tcp-congestion', 'how-cdns-work', 'http-caching'];
const imageUrl = (i, kind) => `assets/images/${SLUGS[i]}-${kind === 'hi' ? 'hd' : 'sd'}.jpg`;
const lessonUrl = i => `assets/lessons/${LESSONS[i]}.txt`;
const kb = b => (b / 1000).toFixed(b < 10000 ? 1 : 0);
const OFFLINE_CACHE = 'webpulse-v3';                  // must match VERSION in sw.js
const KINDS = ['hi', 'lo', 'resource', 'sync', 'analytics'];
const LABEL = { hi: 'Image HD', lo: 'Image SD', resource: 'Lesson', sync: 'Sync', analytics: 'Analytics' };
const PRESETS = { good: { lat: 40, fail: 0, bw: 8000 }, slow: { lat: 600, fail: 10, bw: 400 }, degrading: { lat: 40, fail: 0, bw: 8000 } };

const cfg = Object.assign({ warn: 400, need: 3, rise: 25 }, load('cfg', {}));   // prediction thresholds (editable in the UI)
const INTERVAL = 2, WINDOW = 5, HORIZON = 20;        // seconds between readings, readings per average, forecast horizon (s)
const SYNC_FAST = 5, SYNC_SLOW = 20, CACHE_TTL = 60000, QUEUE_MAX = 50;
const savedMode = load('mode', 'good');
const sim = { mode: PRESETS[savedMode] ? savedMode : 'good', ...PRESETS.good, t0: Date.now() };
if (PRESETS[sim.mode]) Object.assign(sim, PRESETS[sim.mode]);
const stats = { ok: 0, fail: 0, times: {}, bytes: {}, hits: 0 };

const sessionEvents = [];

function log(msg, cls = '') {
  const timestamp = new Date();

  // Save event for the Network Health Report
  sessionEvents.push({
    time: timestamp.toISOString(),
    message: msg,
    type: cls || 'info'
  });

  // Display event in the dashboard activity log
  const li = document.createElement('li');
  li.className = cls;
  li.textContent = timestamp.toLocaleTimeString() + '  ' + msg;

  $('log').prepend(li);

  // Keep only the latest 40 events visible
  while ($('log').children.length > 40) {
    $('log').lastChild.remove();
  }
}

  const li = document.createElement('li');
  li.className = cls;
  li.textContent = timestamp.toLocaleTimeString() + '  ' + msg;

  $('log').prepend(li);

  while ($('log').children.length > 40) {
    $('log').lastChild.remove();
  }
}

/* ========== 1. The common fetch wrapper ========== */
// Every request goes through here. It makes a REAL fetch (real latency),
// then adds SIMULATED delay / failure / bandwidth limit on top.
async function cachedCopy(url) {                       // copy stored by the service worker; used only when the network is down
  try { return (await caches.match(url, { cacheName: OFFLINE_CACHE, ignoreSearch: true })) || null; } catch { return null; }
}
// Options: kind (request type), cond (network conditions), scale (compresses the simulated wait, benchmark only),
// rand (dice for simulated failure), record (add to live stats), offlineOk (may fall back to the service-worker copy
// when the real network fails), light (benchmark: probe with the tiny ping file, but charge the real size of `url`).
async function netFetch(url, o = {}) {
  const { kind = 'sync', cond = sim, scale = 1, rand = Math.random(), record = true, offlineOk = false, light = false } = o;
  let ok = true, real = 0, added = 0, blob = null, fromCache = false, bytes = o.bytes ?? sizeOf[url] ?? SIZES[kind];
  const t0 = performance.now();
  try {
    try {
      const target = light ? ENDPOINT.ping : url;
      const r = await fetch(target + (target.includes('?') ? '&' : '?') + 'wp=' + Date.now(), { cache: 'no-store' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const b = await r.blob();
      real = performance.now() - t0;
      if (!light) { blob = b; if (o.bytes === undefined) { bytes = b.size; sizeOf[url] = b.size; } }
    } catch (err) {                                      // real network failure (e.g. offline)
      if (!offlineOk || light) throw err;
      const hit = await cachedCopy(url);
      if (!hit) throw err;
      blob = await hit.blob(); fromCache = true; real = performance.now() - t0;
    }
    if (!fromCache) {
      added = cond.lat + bytes * 8 / cond.bw;            // simulated latency + transfer time (bytes x 8 / kbps = ms)
      if (rand * 100 < cond.fail) { added = cond.lat; await sleep(added * scale); throw new Error('Simulated failure'); }
      await sleep(added * scale);
    }
  } catch (e) { ok = false; }
  const ms = real + added;                              // effective time = real + simulated
  if (record) {
    if (ok && fromCache) stats.hits++;
    else if (ok) { (stats.times[kind] ||= []).push(ms); stats.ok++; stats.bytes[kind] = (stats.bytes[kind] || 0) + bytes; }
    else stats.fail++;                                  // failed requests are counted, but not averaged into load times
  }
  return { ok, ms, real, bytes: ok && !fromCache ? bytes : 0, blob, fromCache };
}

/* ========== 2. Prediction engine (explainable) ========== */
// Uses only readings that were actually collected:
//  - level: moving average of the last 5 successful latency readings
//  - trend: least-squares slope over those readings (ms per reading)
//  - forecast: if the trend continues for HORIZON seconds, will the average pass the warning threshold?
//  - failures: 2+ failed readings out of the last 5 also count as a risk
// A risk must repeat `need` readings in a row to raise a warning, and `need` calm readings in a row to clear it.
function slopeOf(w) {
  const n = w.length, xm = (n - 1) / 2, ym = avg(w);
  let num = 0, den = 0;
  w.forEach((y, x) => { num += (x - xm) * (y - ym); den += (x - xm) ** 2; });
  return den ? num / den : 0;
}
class Predictor {
  constructor(c) { this.c = c; this.ms = []; this.f = []; this.bad = 0; this.good = 0; this.degraded = false; }
  push(ms, ok = true) {
    this.f.push(ok ? 0 : 1); if (this.f.length > WINDOW) this.f.shift();
    if (ok) { this.ms.push(ms); if (this.ms.length > 30) this.ms.shift(); }   // failures are counted, not mixed into latency
    const w = this.ms.slice(-WINDOW), ma = avg(w);
    const slope = w.length >= 4 ? slopeOf(w) : 0;
    const fails = this.f.reduce((a, b) => a + b, 0);
    const overLimit = ma > this.c.warn;
    const rising = slope > this.c.rise && ma + slope * (HORIZON / INTERVAL) > this.c.warn;
    const failing = fails >= 2;
    const risk = overLimit || rising || failing;
    this.bad = risk ? this.bad + 1 : 0;
    this.good = risk ? 0 : this.good + 1;
    if (!this.degraded && this.bad >= this.c.need) this.degraded = true;
    else if (this.degraded && this.good >= this.c.need) this.degraded = false;     // hysteresis: no flapping
    const eta = rising ? Math.max(1, Math.round((this.c.warn - ma) / (slope / INTERVAL))) : 0;
    return { ma, slope, fails, overLimit, rising, failing, degraded: this.degraded, eta };
  }
}

/* ========== 3. Adaptive resource management ========== */
const A = { active: false };
const cache = new Map(), queue = [], imgCache = {};
let imgSeq = 0, flushing = false;
const fresh = key => Date.now() - (cache.get(key) || 0) < CACHE_TTL;

function showImage(i, c) {
  const box = $('img' + i); let im = box.querySelector('img');
  if (!im) { im = document.createElement('img'); im.alt = ''; box.prepend(im); }   // decorative: the course title is the heading
  if (!c.url) c.url = URL.createObjectURL(c.blob);
  im.src = c.url;
}
async function loadImages() {
  const kind = A.active ? 'lo' : 'hi', tag = kind === 'hi' ? 'HD' : 'SD', seq = ++imgSeq;
  await Promise.all(COURSES.map(async (c, i) => {
    const badge = $('b' + i), key = kind + i; let text, img = imgCache[key];
    if (img) { stats.hits++; text = tag + ' · cached'; }                      // already downloaded, no request
    else {
      const r = await netFetch(imageUrl(i, kind), { kind, offlineOk: true });
      if (r.ok) { img = imgCache[key] = { blob: r.blob }; text = r.fromCache ? `${tag} · offline copy` : `${tag} · ${kb(r.bytes)} KB · ${Math.round(r.ms)} ms`; }
      else if (badge.dataset.has) return;                                     // keep the image already on screen
      else text = 'failed';
    }
    if (seq !== imgSeq) return;                                               // a newer switch started, ignore stale result
    badge.textContent = text; badge.dataset.has = text === 'failed' ? '' : '1';
    if (img) showImage(i, img);
    $('img' + i).classList.toggle('sd', kind === 'lo');
  }));
}

async function prefetch() {
  if (!navigator.onLine) {
    log('Offline: lesson prefetch skipped', 'act');
    return;
  }

  try {
    const lessonCache = await caches.open('webpulse-lessons-v1');
    let downloaded = 0;

    for (let i = 0; i < RES.length; i++) {
      const url = lessonUrl(i);
      const existing = await lessonCache.match(url);

      if (existing) continue;

      const r = await netFetch(url, {
        kind: 'resource',
        offlineOk: false
      });

      if (r.ok && r.blob) {
        await lessonCache.put(url, new Response(r.blob));
        downloaded++;
      }
    }

    log(`Prefetched and cached ${downloaded} lesson(s)`, 'act');
  } catch (error) {
    log('Lesson prefetch failed: ' + error.message, 'warn');
  }
}


async function cachedGet(key, kind, url) {
  // Use actual stored responses for learning resources.
  if (kind === 'resource') {
    try {
      const lessonCache = await caches.open('webpulse-lessons-v1');
      const saved = await lessonCache.match(url);

      if (!navigator.onLine) {
        if (saved) {
          log(`Opened "${key}" from offline lesson cache`, 'act');
          return {
            ok: true,
            ms: 0,
            blob: await saved.blob(),
            fromCache: true
          };
        }

        return { ok: false, ms: 0 };
      }

      const r = await netFetch(url, {
        kind,
        offlineOk: false
      });

      if (r.ok && r.blob) {
        await lessonCache.put(url, new Response(r.blob));
        cache.set(key, Date.now());
        return r;
      }

      if (saved) {
        log(`Request failed; using saved lesson "${key}"`, 'act');
        return {
          ok: true,
          ms: 0,
          blob: await saved.blob(),
          fromCache: true
        };
      }

      return r;
    } catch (error) {
      log('Lesson cache error: ' + error.message, 'warn');
      return { ok: false, ms: 0 };
    }
  }

  // Keep the existing timestamp-based behavior for other requests.
  if (A.active && fresh(key)) {
    stats.hits++;
    log(`Served "${key}" from cache (no request sent)`, 'act');
    return { ok: true, ms: 0 };
  }

  const r = await netFetch(url, { kind, offlineOk: true });

  if (r.ok) cache.set(key, Date.now());
  else if (cache.has(key)) {
    log(`Request failed, using cached "${key}"`, 'act');
    return { ok: true, ms: 0 };
  }

  return r;
}

function track(ev) {                                   // non-critical request
  if (A.active) {
    if (queue.length >= QUEUE_MAX) queue.shift();
    queue.push(ev); log(`Queued non-critical request "${ev}" (${queue.length} waiting)`, 'act');
  } else { flush(); netFetch(ENDPOINT.analytics, { kind: 'analytics' }); }
}
async function flush() {
  if (flushing || !queue.length || !navigator.onLine) return;
  flushing = true;
  const batch = queue.splice(0);
  const r = await netFetch(ENDPOINT.analytics, { kind: 'analytics', bytes: (sizeOf[ENDPOINT.analytics] ?? SIZES.analytics) * batch.length });
  if (r.ok) log(`Sent ${batch.length} queued requests as one batch`, 'act');
  else { queue.unshift(...batch); log(`Batch failed, ${batch.length} requests stay queued`, 'warn'); }
  flushing = false;
}
function adapt(on) {
  on = on && $('adaptive').checked;
  if (on === A.active) return;
  A.active = on;
  if (on) {
    log('Degradation expected, adapting now', 'warn');
    log('Images switched to low resolution', 'act'); loadImages();
    log('Prefetching lessons while the network still works', 'act'); prefetch();
    log(`Sync interval ${SYNC_FAST} s → ${SYNC_SLOW} s`, 'act');
    log('Non-critical requests queued; repeat requests use cache', 'act');
  } else {
    log($('adaptive').checked ? 'Network recovered, back to normal operation' : 'Adaptation turned off, back to normal operation', 'ok');
    loadImages(); flush(); log(`Sync interval back to ${SYNC_FAST} s`, 'act');
  }
}
async function syncLoop() {
  if (navigator.onLine) {                              // no point syncing while offline
    const r = await netFetch(ENDPOINT.sync, { kind: 'sync' });
    if (!r.ok) log('Progress sync failed, will retry', 'warn');
  }
  setTimeout(syncLoop, (A.active ? SYNC_SLOW : SYNC_FAST) * 1000);
}

/* ========== 4. Dashboard content ========== */
const COURSES = [{ t: 'Networking Fundamentals', p: 72, h: 205 }, { t: 'Machine Learning Basics', p: 45, h: 260 },
  { t: 'Web Performance', p: 30, h: 185 }, { t: 'Cyber Security Essentials', p: 15, h: 225 }];
const RES = ['Lecture notes: TCP congestion control', 'Video: How CDNs work', 'Quiz: HTTP caching'];

function renderContent() {
  $('courses').innerHTML = COURSES.map((c, i) => `<article class="card"><div class="img" id="img${i}" style="--h:${c.h}"><span class="badge" id="b${i}">loading…</span></div>
    <h3>${c.t}</h3><div class="bar"><i style="width:${c.p}%"></i></div><p>${c.p}% complete</p><button data-c="${i}">Continue</button></article>`).join('');
  $('resources').innerHTML = RES.map((r, i) => `<li class="link" tabindex="0" data-r="${i}">${r}</li>`).join('');
}
function addRecent(text) { const li = document.createElement('li'); li.textContent = text; $('recent').prepend(li); while ($('recent').children.length > 8) $('recent').lastChild.remove(); }

async function openResource(i) {
  const title = RES[i];
  const viewer = $('lessonViewer');
  const contentBox = $('lessonContent');

  viewer.hidden = false;
  $('lessonTitle').textContent = title;
  contentBox.textContent = 'Loading lesson...';

  try {
  const r = await cachedGet('res:' + i, 'resource', lessonUrl(i));

  if (!r.ok || !r.blob) {
    throw new Error('Lesson unavailable');
  }

  const text = await r.blob.text();
  contentBox.textContent = text;

  addRecent(`Opened "${title}" (${r.fromCache ? 'offline copy' : Math.round(r.ms) + ' ms'})`);
  } catch (error) {
    contentBox.textContent =
      'Sorry, this lesson is currently unavailable. Please try again.';
    addRecent(`Could not open "${title}"`);
  }
}


/* ========== 5. Monitoring loop ========== */
const P = new Predictor(cfg);
const series = { labels: [], data: [] };
function setAlert(cls, text) { $('alert').className = 'alert ' + cls; $('alert').textContent = text; }

async function tick() {
  const r = await netFetch(ENDPOINT.ping, { kind: 'ping' });
  const s = P.push(r.ms, r.ok), off = !navigator.onLine;
  series.labels.push(new Date().toLocaleTimeString()); series.data.push(r.ok ? Math.round(r.ms) : null);   // null = gap in the chart
  if (series.data.length > 30) { series.labels.shift(); series.data.shift(); }

  $('chipOnline').textContent = off ? 'Offline' : 'Online'; $('chipOnline').classList.toggle('bad', off);
  $('chipLat').textContent = r.ok ? `Latency: ${Math.round(r.ms)} ms (real ${Math.round(r.real)} + simulated ${Math.round(r.ms - r.real)})` : 'Latency: request failed';
  $('chipQ').textContent = 'Quality: ' + (off ? 'Offline' : s.degraded || s.failing ? 'Poor' : s.ma < 150 ? 'Good' : 'Fair');

  // A warning is shown only when the configured condition behind it is true.
  if (off) setAlert('bad', 'You are offline. Showing cached content.');
  else if (s.degraded && s.overLimit) setAlert('bad', `Degraded: average latency ${Math.round(s.ma)} ms is above the ${cfg.warn} ms threshold.`);
  else if (s.degraded && s.failing) setAlert('warn', `${s.fails} of the last ${WINDOW} requests failed. The connection is likely unstable.`);
  else if (s.degraded && s.rising) setAlert('warn', `Connectivity degradation likely within approximately ${s.eta} seconds (estimate from the latency trend, not a guarantee).`);
  else if (s.degraded) setAlert('warn', `Recovering: adaptations stay on until ${cfg.need} calm readings in a row.`);
  else setAlert('ok', 'Network looks stable.');
  adapt(s.degraded || off);
  updateCharts();
}
async function monitor() {                              // waits for each reading to finish, so readings never overlap
  try { await tick(); } catch (e) { console.error('Monitor error', e); }
  setTimeout(monitor, INTERVAL * 1000);
}

/* ========== 6. Charts ========== */
const ch = {};
function initCharts() {
  if (!window.Chart) { log('Chart.js did not load (first visit offline?)', 'warn'); return; }
  try {
    Chart.defaults.color = '#8fa3c0'; Chart.defaults.borderColor = '#1b2c47'; Chart.defaults.maintainAspectRatio = false;
    const mk = (id, type, labels, sets, title, legend = false, yTitle = '') => new Chart($(id), { type, data: { labels, datasets: sets },
      options: { plugins: { title: { display: true, text: title }, legend: { display: legend } },
        ...(yTitle ? { scales: { y: { title: { display: true, text: yTitle } } } } : {}) } });
    ch.lat = mk('cLat', 'line', [], [{ label: 'Latency (ms)', data: [], borderColor: '#22d3ee', tension: .3, pointRadius: 0 },
      { label: 'Warning threshold', data: [], borderColor: '#f59e0b', borderDash: [6, 4], pointRadius: 0 }], 'Latency over time (real + simulated)', true, 'ms');
    ch.rate = mk('cRate', 'doughnut', ['Success', 'Failed'], [{ label: 'Requests', data: [0, 0], backgroundColor: ['#3b82f6', '#ef4444'], borderWidth: 0 }], 'Requests: success vs failure (all request types)', true);
    ch.load = mk('cLoad', 'bar', KINDS.map(k => LABEL[k]), [{ label: 'Avg load time (ms)', data: [], backgroundColor: '#3b82f6' }], 'Avg load time by request type (successful, real + simulated)', false, 'ms');
    ch.data = mk('cData', 'bar', KINDS.map(k => LABEL[k]), [{ label: 'Data transferred (KB)', data: [], backgroundColor: '#22d3ee' }], 'Data transferred by request type (KB, real file sizes)', false, 'KB');
    const bs = c => [{ label: 'Normal', data: [0], backgroundColor: '#64748b' }, { label: 'WebPulse', data: [0], backgroundColor: '#22d3ee' }];
    ch.benchT = mk('cBenchT', 'bar', ['Avg page time'], bs(), 'SIMULATED benchmark: avg page time (ms)', true, 'ms');
    ch.benchD = mk('cBenchD', 'bar', ['Data used'], bs(), 'SIMULATED benchmark: data used (KB)', true, 'KB');
  } catch (e) { console.error('Chart setup failed', e); log('Charts could not be drawn', 'warn'); for (const k in ch) delete ch[k]; }
}
function updateCharts() {
  if (!ch.lat) return;
  try {
    ch.lat.data.labels = series.labels; ch.lat.data.datasets[0].data = series.data;
    ch.lat.data.datasets[1].data = series.data.map(() => cfg.warn);
    ch.rate.data.datasets[0].data = [stats.ok, stats.fail];
    ch.load.data.datasets[0].data = KINDS.map(k => Math.round(avg(stats.times[k] || [])));
    ch.data.data.datasets[0].data = KINDS.map(k => Math.round((stats.bytes[k] || 0) / 1000));
    ['lat', 'rate', 'load', 'data'].forEach(k => ch[k].update('none'));
  } catch (e) { console.error('Chart update failed', e); }
}

/* ========== 7. Benchmark: same conditions, with and without adaptation ========== */
async function bench(adaptOn) {
  const p = new Predictor(cfg), done = new Set(), r = { time: 0, fail: 0, bytes: 0, n: 0, badVisits: 0, noReq: 0 };
  const rnd = (i, k) => { const x = Math.sin(i * 131 + k * 17.7 + 7) * 10000; return x - Math.floor(x); };   // same "dice" for both runs
  let deg = false;
  for (let i = 0; i < 20; i++) {
    const cond = { lat: 40 + i * i * 4, fail: Math.min(30, i * 1.5), bw: 8000 - i * 370 };
    const jobs = [[7, 'ping', ENDPOINT.ping]];
    for (let k = 0; k < 4; k++) {
      if (adaptOn && deg && (done.has('hi' + k) || done.has('lo' + k))) continue;       // reuse cached copy
      const kind = adaptOn && deg ? 'lo' : 'hi';
      jobs.push([k, kind, imageUrl(k, kind)]);
    }
    if (!adaptOn || !deg || i % 4 === 0) jobs.push([4, 'sync', ENDPOINT.sync]);                         // fewer syncs
    if (!adaptOn || !deg) jobs.push([5, 'analytics', ENDPOINT.analytics], [6, 'analytics', ENDPOINT.analytics]);                 // skip non-critical
    const res = await Promise.all(jobs.map(([k, kind, u]) => netFetch(u, { kind, cond, scale: .01, rand: rnd(i, k), record: false, light: true }).then(x => ({ ...x, kind, k }))));
    res.forEach(x => { r.n++; r.bytes += x.bytes; if (!x.ok) r.fail++; else if (x.kind === 'hi' || x.kind === 'lo') done.add(x.kind + x.k); });
    const crit = res.filter(x => ['hi', 'lo', 'sync'].includes(x.kind));
    if (crit.some(x => !x.ok)) r.badVisits++;
    if (!crit.length) r.noReq++;                                                          // visit needed no critical request (everything reused)
    r.time += Math.max(0, ...crit.filter(x => x.ok).map(x => x.ms));                    // slowest SUCCESSFUL critical request (failures are reported separately)
    const ping = res.find(x => x.kind === 'ping');
    deg = p.push(ping.ms, ping.ok).degraded;
  }
  return { ms: r.time / 20, fail: r.fail / r.n * 100, kb: r.bytes / 1000, n: r.n, bad: r.badVisits, none: r.noReq };
}
async function runBench() {
  $('bBtn').disabled = true; $('bOut').textContent = 'Running both tests on identical simulated conditions…';
  try {
    const a = await bench(false), b = await bench(true);
    const diff = (x, y) => x > 0 ? (Math.abs(x - y) / x * 100).toFixed(0) + '% ' + (y <= x ? 'lower' : 'higher') : '–';
    $('bOut').innerHTML = `<table><tr><th>SIMULATED benchmark (20 modelled visits)</th><th>Normal</th><th>WebPulse</th><th>Change</th></tr>
      <tr><td>Avg page time (successful requests only)</td><td>${a.ms.toFixed(0)} ms</td><td>${b.ms.toFixed(0)} ms</td><td>${diff(a.ms, b.ms)}</td></tr>
      <tr><td>Data used</td><td>${a.kb.toFixed(0)} KB</td><td>${b.kb.toFixed(0)} KB</td><td>${diff(a.kb, b.kb)}</td></tr>
      <tr><td>Requests sent</td><td>${a.n}</td><td>${b.n}</td><td>${diff(a.n, b.n)}</td></tr>
      <tr><td>Failure rate</td><td>${a.fail.toFixed(1)}%</td><td>${b.fail.toFixed(1)}%</td><td>${(b.fail - a.fail).toFixed(1)} points</td></tr>
      <tr><td>Visits with a failed critical request (of 20)</td><td>${a.bad}</td><td>${b.bad}</td><td>${b.bad - a.bad}</td></tr>
      <tr><td>Visits needing no critical request (counted as 0 ms)</td><td>${a.none}</td><td>${b.none}</td><td>${b.none - a.none}</td></tr></table>
      <p class="note">Simulated: network delay, failures and bandwidth are modelled; file sizes are the real sizes of the files in /assets. Not a measurement of a real network.</p>`;
    if (ch.benchT) {
      ch.benchT.data.datasets[0].data = [Math.round(a.ms)]; ch.benchT.data.datasets[1].data = [Math.round(b.ms)]; ch.benchT.update();
      ch.benchD.data.datasets[0].data = [Math.round(a.kb)]; ch.benchD.data.datasets[1].data = [Math.round(b.kb)]; ch.benchD.update();
    }
    log('Benchmark finished', 'ok');
  } catch (e) { $('bOut').textContent = 'Benchmark failed: ' + e.message; }
  $('bBtn').disabled = false;
}

/* ========== 8. Simulator controls ========== */
function showSim() {
  const u = { lat: ' ms', fail: ' %', bw: ' kbps' };
  [['lat', 'Lat'], ['fail', 'Fail'], ['bw', 'Bw']].forEach(([k, n]) => { $('s' + n).value = sim[k]; $('o' + n).textContent = Math.round(sim[k]) + u[k]; });
  $('chipSim').textContent = `Simulated: +${Math.round(sim.lat)} ms, ${Math.round(sim.fail)}% failures, ${Math.round(sim.bw)} kbps`;
  document.querySelectorAll('#modes button').forEach(b => b.classList.toggle('on', b.dataset.m === sim.mode));
}

/* ========== 9. Start-up ========== */
document.addEventListener('DOMContentLoaded', () => {
  renderContent(); showSim(); initCharts();
  $('adaptive').checked = load('adaptive', true);
  $('cWarn').value = cfg.warn; $('cNeed').value = cfg.need; $('cRise').value = cfg.rise;

  $('modes').onclick = e => {
    const m = e.target.dataset.m; if (!m) return;
    sim.mode = m; sim.t0 = Date.now(); Object.assign(sim, PRESETS[m]); save('mode', m); showSim(); log(`Simulator: ${m} network`);
  };
  [['Lat', 'lat'], ['Fail', 'fail'], ['Bw', 'bw']].forEach(([n, k]) => $('s' + n).oninput = e => { sim[k] = +e.target.value; sim.mode = 'custom'; showSim(); });
  $('adaptive').onchange = e => { save('adaptive', e.target.checked); log('Adaptation ' + (e.target.checked ? 'enabled' : 'disabled')); adapt(P.degraded || !navigator.onLine); };
  const num = (id, key, min, max, def) => $(id).onchange = e => { cfg[key] = Math.min(max, Math.max(min, +e.target.value || def)); e.target.value = cfg[key]; save('cfg', cfg); log(`Threshold updated: ${key} = ${cfg[key]}`); };
  num('cWarn', 'warn', 50, 5000, 400); num('cNeed', 'need', 1, 10, 3); num('cRise', 'rise', 1, 500, 25);

$('bBtn').onclick = runBench;

$('courses').onclick = e => {
  const i = e.target.dataset.c;
  if (i) {
    track('continue:' + COURSES[i].t);
    addRecent('Continued “' + COURSES[i].t + '”');
  }
};

$('resources').onclick = e => {
  const i = e.target.dataset.r;
  if (i) openResource(+i);
};

$('resources').onkeydown = e => {
  if (e.key === 'Enter' && e.target.dataset.r) {
    openResource(+e.target.dataset.r);
  }
};

$('closeLesson').onclick = () => {
  $('lessonViewer').hidden = true;
};

// NEW: Export Network Health Report
$('exportReport').onclick = () => {
  const report = {
    title: 'WebPulse Network Health Report',
    generatedAt: new Date().toLocaleString(),
    totalEvents: sessionEvents.length,
    events: sessionEvents
  };

  const blob = new Blob(
    [JSON.stringify(report, null, 2)],
    { type: 'application/json' }
  );

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');

  a.href = url;
  a.download = 'WebPulse-Network-Health-Report.json';

  document.body.appendChild(a);
 a.click();
a.remove();

setTimeout(() => URL.revokeObjectURL(url), 1000);
  log('Network Health Report exported successfully', 'ok');
};

window.addEventListener('offline', () =>
  log('Browser went offline, serving cached content', 'warn')
);

window.addEventListener('online', () => log('Back online', 'ok'));

const c = navigator.connection;                     // Network Information API (Chromium only)
  $('chipNet').textContent = c ? `Browser API: ${c.effectiveType}, ${c.downlink} Mbps, rtt ${c.rtt} ms` : 'Browser API: not supported here';

  setInterval(() => {                                   // "Degrading" mode ramps up over 40 seconds
    if (sim.mode !== 'degrading') return;
    const f = Math.min(1, (Date.now() - sim.t0) / 40000);
    Object.assign(sim, { lat: 40 + 1460 * f * f, fail: 25 * f * f, bw: 8000 - 7700 * f }); showSim();
  }, 1000);
  monitor();
  setInterval(() => track('heartbeat'), 8000);
  loadImages(); syncLoop();
  log('WebPulse started');

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js')
    .then(() => log('Service worker active: app files cached for offline use', 'ok'))
    .catch(() => log('Service worker unavailable (use localhost or HTTPS)', 'warn'));
});
