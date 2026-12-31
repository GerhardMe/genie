'use strict';
const $ = id => document.getElementById(id);
const STEP = 0.18, BAR = 4, ROWS = 15, MAX = 12, AHEAD = 0.12;   // seconds per step, steps loops snap to, notes on the screen
const VOICES = ['Bell', 'Pluck', 'Pad', 'Bass'];
const MOODS = [['Dawn', [0, 2, 4, 7, 9]], ['Night', [0, 3, 5, 7, 10]], ['Garden', [0, 2, 3, 7, 8]], ['Drift', [0, 2, 6, 7, 11]]];

let state = { loops: [], voice: 0, mood: 0 };
try { state = Object.assign(state, JSON.parse(localStorage.getItem('state'))); } catch {}
// loop: { v: voice, p: [[x, y, t]…] with x, y in 0..1 and t in seconds, steps, at: step it starts on }
let loops = state.loops.map(prepare), cleared = null;
const live = new Map();   // pointer id -> line being drawn
let ripples = [];
const save = () => { state.loops = loops.map(({ v, p, steps, at }) => ({ v, p, steps, at })); localStorage.setItem('state', JSON.stringify(state)); };

/* time: seconds of playing, standing still while paused or away */
// A saved drawing waits for Play, so opening the app never makes a noise by itself.
let playing = !loops.length, base = 0, since = playing ? performance.now() : null, nextStep = 0;
const running = () => playing && !document.hidden;
const time = () => since === null ? base : base + (performance.now() - since) / 1000;
function sync() {
  base = time(); since = running() ? performance.now() : null;
  if (audio) running() ? audio.resume() : audio.suspend();
  if (window.genie) genie.screen.keepOn(running() && loops.length > 0);
}

/* sound */
let audio = null, out, offset = null;
function wake() {
  if (!audio) {
    audio = new AudioContext({ latencyHint: 'interactive' });
    const comp = audio.createDynamicsCompressor(), echo = audio.createDelay(1), back = audio.createGain(), wet = audio.createGain(), soft = audio.createBiquadFilter();
    out = audio.createGain(); out.gain.value = 0.5;
    echo.delayTime.value = STEP * 3; back.gain.value = 0.38; wet.gain.value = 0.32; soft.frequency.value = 2200;
    out.connect(comp); out.connect(echo); echo.connect(soft); soft.connect(back); back.connect(echo); soft.connect(wet); wet.connect(comp);
    comp.connect(audio.destination);
    audio.onstatechange = () => { offset = null; hint(); };
  }
  if (running() && audio.state !== 'running') audio.resume();
}
function row(y) { return Math.min(ROWS - 1, Math.max(0, Math.floor((1 - y) * ROWS))); }
function tone(freq, type, t, gain, attack, decay, pan, cut) {
  const o = audio.createOscillator(), g = audio.createGain(), p = audio.createStereoPanner();
  o.type = type; o.frequency.value = freq; p.pan.value = pan;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  let last = o;
  if (cut) { const f = audio.createBiquadFilter(); f.frequency.setValueAtTime(cut, t); f.frequency.exponentialRampToValueAtTime(cut / 5, t + decay); o.connect(f); last = f; }
  last.connect(g); g.connect(p); p.connect(out);
  o.start(t); o.stop(t + attack + decay + 0.02);
}
function note(v, x, y, at, loud) {
  ripples.push({ v, x, y, at });
  if (!audio || audio.state !== 'running') return;
  const now = audio.currentTime - time();
  if (offset === null || Math.abs(now - offset) > 0.04) offset = now;
  const t = Math.max(audio.currentTime, at + offset), pan = (x - 0.5) * 1.4, r = row(y);
  const semi = MOODS[state.mood][1][r % 5] + 12 * Math.floor(r / 5), f = 220 * 2 ** (semi / 12);
  if (v === 0) { tone(f * 2, 'sine', t, 0.2 * loud, 0.004, 1.1, pan); tone(f * 5.4, 'sine', t, 0.04 * loud, 0.002, 0.25, pan); }
  else if (v === 1) tone(f, 'sawtooth', t, 0.17 * loud, 0.004, 0.35, pan, 3200);
  else if (v === 2) { tone(f, 'triangle', t, 0.11 * loud, 0.12, 0.9, pan); tone(f * 1.006, 'triangle', t, 0.11 * loud, 0.12, 0.9, -pan); }
  else tone(f / 4, 'triangle', t, 0.45 * loud, 0.008, 0.5, pan * 0.4);
}

/* loops */
function place(p, t) {   // where the finger was at t
  let i = 1;
  while (i < p.length && p[i][2] < t) i++;
  if (i >= p.length) return p[p.length - 1];
  const a = p[i - 1], b = p[i], k = Math.max(0, (t - a[2]) / (b[2] - a[2] || 1));
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
}
// A step sounds when the line has reached a new note, and on every beat if it stays on one.
function prepare(l) {
  const len = l.p[l.p.length - 1][2];
  l.notes = []; l.from = 0;
  let before = -1;
  for (let k = 0; k < l.steps; k++) {
    if (k * STEP > len) { l.notes.push(null); continue; }
    const [x, y] = place(l.p, k * STEP), r = row(y);
    l.notes.push(r !== before || k % BAR === 0 ? [x, y, k % BAR ? 0.75 : 1] : null);
    before = r;
  }
  return l;
}
function schedule() {
  if (since === null) return;
  const now = time();
  if (nextStep * STEP < now - 0.1) nextStep = Math.ceil(now / STEP);   // fell behind: skip, don't rush
  for (; nextStep * STEP < now + AHEAD; nextStep++) {
    for (const l of loops) {
      if (nextStep < l.from) continue;
      const n = l.notes[(((nextStep - l.at) % l.steps) + l.steps) % l.steps];
      if (n) note(l.v, n[0], n[1], nextStep * STEP, n[2]);
    }
    for (const d of live.values()) {
      const [x, y] = d.p[d.p.length - 1], r = row(y);
      if (r !== d.row) note(d.v, x, y, nextStep * STEP, 0.9);
      d.row = r;
    }
  }
}
setInterval(schedule, 30);

/* drawing */
const canvas = $('c'), g = canvas.getContext('2d');
let W = 0, H = 0, colours = [], dark = true;
const spot = e => { const b = canvas.getBoundingClientRect(); return [(e.clientX - b.left) / W, (e.clientY - b.top) / H].map(n => +Math.min(1, Math.max(0, n)).toFixed(4)); };
canvas.addEventListener('pointerdown', e => {
  if (loops.length + live.size >= MAX) return hint('Twelve lines is a full sky', 'Undo one to draw another');
  playing = true; wake(); sync(); label();
  canvas.setPointerCapture(e.pointerId);
  const [x, y] = spot(e);
  live.set(e.pointerId, { v: state.voice, p: [[x, y, 0]], t0: time(), row: row(y) });
  note(state.voice, x, y, time(), 0.9);
  hint();
});
canvas.addEventListener('pointermove', e => {
  const d = live.get(e.pointerId);
  if (!d) return;
  const [x, y] = spot(e), last = d.p[d.p.length - 1];
  if (Math.hypot((x - last[0]) * W, (y - last[1]) * H) < (d.p.length === 1 ? 8 : 3)) return;
  const t = time() - d.t0;
  if (t > 24) return;   // long enough
  d.p.push([x, y, +t.toFixed(3)]);
});
canvas.addEventListener('pointerup', e => {
  const d = live.get(e.pointerId);
  if (!d) return;
  live.delete(e.pointerId);
  const len = d.p[d.p.length - 1][2];
  const steps = d.p.length === 1 ? BAR * 2 : Math.max(BAR, Math.ceil((len / STEP + 0.01) / BAR) * BAR);
  const at = Math.ceil(nextStep / BAR) * BAR;
  loops.push(Object.assign(prepare({ v: d.v, p: d.p, steps, at }), { from: at }));
  cleared = null; save(); sync(); label();
});
canvas.addEventListener('pointercancel', e => { live.delete(e.pointerId); hint(); });

function resize() {
  const b = canvas.getBoundingClientRect(), r = Math.min(2, devicePixelRatio || 1);
  W = b.width; H = b.height;
  canvas.width = Math.round(W * r); canvas.height = Math.round(H * r);
  g.setTransform(r, 0, 0, r, 0, 0);
  for (const l of loops) l.path = null;
}
const scheme = matchMedia('(prefers-color-scheme: dark)');
function theme() {
  const s = getComputedStyle(document.documentElement);
  colours = VOICES.map((_, i) => s.getPropertyValue('--v' + i).trim());
  dark = scheme.matches;
}
scheme.addEventListener('change', theme);
addEventListener('resize', resize);

function trace(p) {   // smoothed through the midpoints
  const path = new Path2D();
  path.moveTo(p[0][0] * W, p[0][1] * H);
  for (let i = 1; i < p.length - 1; i++)
    path.quadraticCurveTo(p[i][0] * W, p[i][1] * H, (p[i][0] + p[i + 1][0]) / 2 * W, (p[i][1] + p[i + 1][1]) / 2 * H);
  const e = p[p.length - 1];
  path.lineTo(e[0] * W, e[1] * H);
  return path;
}
function dot(x, y, r, alpha) { g.globalAlpha = alpha; g.beginPath(); g.arc(x * W, y * H, r, 0, 7); g.fill(); }
function frame() {
  requestAnimationFrame(frame);
  const now = time();
  g.globalCompositeOperation = 'source-over';
  g.clearRect(0, 0, W, H);
  g.globalCompositeOperation = dark ? 'lighter' : 'multiply';
  g.lineCap = g.lineJoin = 'round';
  for (const l of loops) {
    g.strokeStyle = g.fillStyle = colours[l.v];
    const len = l.p[l.p.length - 1][2], dur = l.steps * STEP;
    if (len) {
      l.path = l.path || trace(l.p);
      g.globalAlpha = 0.28; g.lineWidth = 2; g.stroke(l.path);
    } else dot(l.p[0][0], l.p[0][1], 5, 0.5);
    if (now < l.from * STEP || !len) continue;
    // A comet: the last stretch of the line, thinning out behind the head, and fading in the rest at the end.
    const t = (((now - l.at * STEP) % dur) + dur) % dur, N = 18, TAIL = 0.7;
    let a = place(l.p, Math.min(len, Math.max(0, t - TAIL)));
    for (let i = 1; i <= N; i++) {
      const s = t - TAIL + TAIL * i / N;
      if (s < 0) continue;
      if (s > len) break;
      const b = place(l.p, s), k = i / N;
      g.globalAlpha = k * 0.9; g.lineWidth = 1 + 6 * k;
      g.beginPath(); g.moveTo(a[0] * W, a[1] * H); g.lineTo(b[0] * W, b[1] * H); g.stroke();
      a = b;
    }
    if (t <= len) { const h = place(l.p, t); dot(h[0], h[1], 16, 0.16); dot(h[0], h[1], 5, 1); }
  }
  for (const d of live.values()) {
    g.strokeStyle = g.fillStyle = colours[d.v];
    g.globalAlpha = 0.9; g.lineWidth = 4; g.stroke(trace(d.p));
    const e = d.p[d.p.length - 1]; dot(e[0], e[1], 22, 0.2);
  }
  ripples = ripples.filter(r => now - r.at < 0.9);
  for (const r of ripples) {
    const k = (now - r.at) / 0.9;
    if (k < 0) continue;
    g.strokeStyle = colours[r.v]; g.globalAlpha = (1 - k) ** 2 * 0.7; g.lineWidth = 1.5;
    g.beginPath(); g.arc(r.x * W, r.y * H, 6 + 44 * Math.sqrt(k), 0, 7); g.stroke();
  }
  g.globalAlpha = 1;
}

/* controls */
let hintTimer;
function hint(title, text) {
  clearTimeout(hintTimer);
  if (title) hintTimer = setTimeout(hint, 2200);
  else if (!loops.length && !live.size) [title, text] = ['Draw a line', 'It will sing it back to you'];
  else if (loops.length && !playing && !audio) [title, text] = ['Your drawing is still here', 'Press Play to hear it'];
  if (title) { $('hintTitle').textContent = title; $('hintText').textContent = text; }
  $('hint').classList.toggle('off', !title);
}
function label() {
  $('play').textContent = playing ? 'Pause' : 'Play';
  $('mood').textContent = MOODS[state.mood][0];
  $('mood').setAttribute('aria-label', 'Mood: ' + MOODS[state.mood][0]);
  $('undo').disabled = !loops.length && !cleared;
  $('clear').disabled = !loops.length;
  [...$('voices').children].forEach((b, i) => b.setAttribute('aria-pressed', i === state.voice));
  hint();
}
VOICES.forEach((name, i) => {
  const b = document.createElement('button'), dotEl = document.createElement('i');
  b.style.setProperty('--c', `var(--v${i})`);
  b.append(dotEl, name);
  b.onclick = () => { state.voice = i; save(); label(); };
  $('voices').append(b);
});
document.querySelectorAll('nav').forEach(n => n.addEventListener('click', wake));
$('play').onclick = () => { playing = !playing; sync(); label(); };
$('mood').onclick = () => { state.mood = (state.mood + 1) % MOODS.length; save(); label(); };
$('undo').onclick = () => { if (cleared) { loops = cleared; cleared = null; } else loops.pop(); save(); sync(); label(); };
$('clear').onclick = () => { cleared = loops; loops = []; save(); sync(); label(); };
document.addEventListener('visibilitychange', () => { live.clear(); sync(); hint(); });

theme(); resize(); label(); sync(); frame();
