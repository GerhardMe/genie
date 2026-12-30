'use strict';
const $ = id => document.getElementById(id);
const G = window.genie || null;
const DEFAULTS = { crowd: .55, far: .4, noise: .5, shape: 'tide', length: '60' };
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch { return d; } };
const save = (k, v) => localStorage.setItem(k, JSON.stringify(v));
const S = { ...DEFAULTS, ...load('settings', {}) };
const ABOUT = {
  tide: 'Every few minutes the voices leave and come back. Afterwards you see when.',
  sink: 'Clear at first, then slowly under the noise until only noise is left. They return at the end.',
  stay: 'The same crowd from beginning to end.',
};
const OPEN = 8 * 60;   // minutes: how long "Open" can go on

// ---------- the course of a session: [seconds, how present the voices are 0..1], joined by straight lines
function makePlan(shape, minutes) {
  const L = (minutes || OPEN) * 60, r = (a, b) => a + Math.random() * (b - a);
  let points = [[0, 1], [L, 1]];
  if (shape === 'sink') {
    const back = Math.min(300, L * .1), end = L - back;
    const down = Math.min(L * .4, 1800);
    points = [[0, 1], [down * .15, 1], [down, .12], [down + 60, 0], [end - 60, 0], [end + back * .5, .8], [L, .8]];
  } else if (shape === 'tide') {
    points = [[0, 1]];
    let t = r(180, 300);
    while (t < L - 420) {
      const fall = r(40, 110), gone = r(60, 300), rise = r(40, 120), stay = r(90, 300), high = r(.45, 1);
      const [, before] = points.at(-1);
      points.push([t, before], [t + fall, 0], [t + fall + gone, 0], [t + fall + gone + rise, high]);
      t += fall + gone + rise + stay;
    }
    points = points.filter(p => p[0] < L - 60);
    points.push([L, points.at(-1)[1]]);
  }
  return { points, length: L, fadeIn: 90, fadeOut: Math.min(180, L * .1), shape, open: !minutes };
}
function levelAt(points, t) {
  for (let i = 1; i < points.length; i++) if (t <= points[i][0]) {
    const [a, b] = [points[i - 1], points[i]];
    return a[1] + (b[1] - a[1]) * (t - a[0]) / (b[0] - a[0] || 1);
  }
  return points.at(-1)[1];
}

// ---------- sound
let voices = null, sound = null;
async function getVoices() {
  const [ogg, info] = await Promise.all([fetch('voices.ogg').then(r => r.arrayBuffer()), fetch('voices.json').then(r => r.json())]);
  const buf = await new OfflineAudioContext(1, 1, info.rate).decodeAudioData(ogg), f = buf.getChannelData(0);
  const pcm = new Int16Array(f.length);
  for (let i = 0; i < f.length; i++) pcm[i] = Math.max(-1, Math.min(1, f[i])) * 32767;
  return { pcm, rate: info.rate, speakers: info.speakers };
}
function room(ctx) {   // a hard room, dull at the far end: what turns nearby syllables into "someone next door"
  const n = ctx.sampleRate * 1.6 | 0, b = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = b.getChannelData(c); let lp = 0;
    for (let i = 0; i < n; i++) {
      const t = i / n;
      lp += ((Math.random() * 2 - 1) - lp) * (.5 - .42 * t);
      d[i] = lp * Math.exp(-6.5 * t) * Math.min(1, i / 300);
    }
  }
  return b;
}
async function addCrowd(ctx) {   // by way of a blob: requests from worklets don't always reach the shell, which serves our files
  const url = URL.createObjectURL(new Blob([await fetch('crowd.js').then(r => r.text())], { type: 'text/javascript' }));
  try { await ctx.audioWorklet.addModule(url); } finally { URL.revokeObjectURL(url); }
}
let starting = 0;
async function start(plan) {
  stop();
  const me = ++starting;
  const ctx = new AudioContext({ latencyHint: 'playback' });
  try {
    [voices] = await Promise.all([voices || getVoices(), addCrowd(ctx), ctx.resume()]);
  } catch (e) { ctx.close(); throw e; }
  if (me !== starting) { ctx.close(); return null; }
  const node = new AudioWorkletNode(ctx, 'crowd', { numberOfInputs: 0, numberOfOutputs: 2, outputChannelCount: [2, 2], processorOptions: voices });
  const dry = ctx.createGain(), wet = ctx.createGain(), verb = ctx.createConvolver(), low = ctx.createBiquadFilter(), loud = ctx.createGain(), lim = ctx.createDynamicsCompressor();
  verb.buffer = room(ctx);
  low.type = 'highpass'; low.frequency.value = 90; loud.gain.value = 1.8;
  Object.entries({ threshold: -8, knee: 6, ratio: 12, attack: .004, release: .25 }).forEach(([k, v]) => { lim[k].value = v; });
  node.connect(dry, 0); node.connect(verb, 0).connect(wet); node.connect(low, 1);
  dry.connect(low); wet.connect(low); low.connect(loud).connect(lim).connect(ctx.destination);
  sound = { ctx, node, dry, wet, plan, t: 0 };
  const mine = sound;
  node.port.onmessage = ({ data }) => {
    mine.t = data.t;
    if (data.end) { ctx.close(); if (sound === mine) { sound = null; if (plan) finish(mine); } }
    else if (sound === mine && plan) tick(mine);
  };
  // A call or another app can take the sound away: take it back as soon as we may.
  ctx.onstatechange = () => { if (sound === mine && ctx.state !== 'running') wake(); };
  tune();
  if (plan) node.port.postMessage({ plan });
  return mine;
}
function wake() { if (sound && sound.ctx.state !== 'running' && sound.ctx.state !== 'closed') sound.ctx.resume().catch(() => {}); }
function tune() {
  if (!sound) return;
  const t = sound.ctx.currentTime;
  sound.node.port.postMessage({ set: { crowd: S.crowd, far: S.far, noise: S.noise } });
  sound.dry.gain.setTargetAtTime(1 - S.far * .75, t, .1);
  sound.wet.gain.setTargetAtTime(S.far * .9 + .06, t, .1);
}
function stop() {   // fades out over a moment, then closes itself
  starting++;
  if (!sound) return null;
  const s = sound; sound = null;
  s.node.port.postMessage({ stop: true });
  setTimeout(() => { if (s.ctx.state !== 'closed') s.ctx.close(); }, 3000);
  return s;
}

// ---------- writing that isn't: the look of voices with nothing said
const css = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
function dice(seed) { return () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
// One line of it from x to end; size(x) is the height of the letters, 0 a flat line.
function scribble(c, r, x, end, y, size, gaps, wide = 1) {
  c.beginPath(); c.moveTo(x, y);
  let letters = 3 + r() * 7;
  while (x < end) {
    const h = size(x);
    if (h < .6) { x += 1; c.lineTo(x, y); continue; }
    if (letters-- < 0) {
      x += h * wide * (.7 + r() * .5); letters = 2 + r() * 8;
      gaps ? c.moveTo(x, y) : c.lineTo(x, y);
      continue;
    }
    const k = r(), w = h * wide * (.35 + r() * .4), up = k < .16 ? 2.1 : k < .24 ? -1.2 : .75 + r() * .35;
    if (k > .72) c.bezierCurveTo(x + w * 1.3, y - h * up, x - w * .5, y - h * up, x + w * .25, y - h * .1);   // a loop
    else c.bezierCurveTo(x + w * .3, y - h * up * 1.2, x + w * .7, y - h * up, x + w * .6, y);
    c.quadraticCurveTo(x + w * .7, y + h * .12, x + w, y);
    x += w;
  }
  c.stroke();
}
function canvas(el) {
  const d = Math.min(3, devicePixelRatio || 1), w = el.clientWidth, h = el.clientHeight;
  el.width = w * d; el.height = h * d;
  const c = el.getContext('2d'); c.scale(d, d); c.lineCap = c.lineJoin = 'round';
  return [c, w, h];
}
function drawPage() {
  const el = $('page');
  if (!el.clientHeight) return;
  const [c, w, h] = canvas(el);
  const ink = c.strokeStyle = c.fillStyle = css('--ink');
  const n = Math.round(3 + S.crowd ** 1.5 * 25), size = 17 - S.far * 11;
  for (let i = 0; i < n; i++) {   // each voice keeps its own line however the dials stand
    const r = dice(i * 977 + 5), near = r(), s = size * (.65 + near * .7);
    const y = h * (.16 + .74 * ((i * .618 + .3) % 1)), x = -20 + r() * w * .35;
    c.globalAlpha = (.35 + near * .6) * (1 - S.far * .45) * (1 - S.noise * .4);
    c.lineWidth = Math.max(.7, s * .1);
    scribble(c, r, x, x + w * (.5 + r() * .6), y, () => s, true);
  }
  const r = dice(42), grains = S.noise ** 1.4 * w * h * .085;
  c.fillStyle = ink;
  for (let i = 0; i < grains; i++) {
    const a = r(), y = r() * h;
    c.globalAlpha = .25 + a * .5;
    c.fillRect(r() * w, y, 1.1, 1.1);
  }
}
let drawing = 0;
const redraw = () => { cancelAnimationFrame(drawing); drawing = requestAnimationFrame(() => { $('after').hidden ? drawPage() : drawTrace(); }); };

// ---------- during
let session = null, peeking = 0;
const minutes = s => { const m = Math.max(1, Math.round(s / 60)); return m + ' min'; };
function tick(s) {
  const { plan, t } = s;
  $('left').textContent = plan.open ? minutes(t) + ' so far' : minutes(plan.length - t) + ' left';
  if (t - (s.saved || 0) > 30) { s.saved = t; keep(s); }
}
function keep(s) { save('last', { points: s.plan.points, shape: s.plan.shape, noise: S.noise, length: s.plan.length, t: Math.min(s.t, s.plan.length) }); }
function peek() {
  $('peek').classList.add('on');
  clearTimeout(peeking); peeking = setTimeout(() => $('peek').classList.remove('on'), 5000);
}
function dark(on) {
  $('dark').hidden = !on; $('setup').hidden = on;
  if (G) { G.screen.keepOn(on); G.screen.fullscreen(on); G.screen.brightness(on ? 0 : -1); }
}
async function begin() {
  if (session) return;
  $('wrong').hidden = true; session = {};
  listening(false); dark(true); $('left').textContent = 'Lie back'; peek();
  try { session = await start(makePlan(S.shape, +S.length)); } catch (e) { fail(e); }
}
function fail(e) {
  session = null; dark(false); listening(false);
  $('wrong').textContent = 'The voices could not start. Close Murmur and open it again.'; $('wrong').hidden = false;
  console.warn(e);
}
function finish(s) {
  session = null; clearTimeout(peeking); $('peek').classList.remove('on');
  dark(false);
  if (s && s.t > 120) { keep(s); showAfter(); } else home();
}

// ---------- after: when there were voices, and when there were none
function silences(l) {
  const out = []; let from = null;
  for (let t = 0; t <= l.t; t += 5) {
    const none = levelAt(l.points, t) < .02;
    if (none && from === null) from = t;
    if (from !== null && (!none || t + 5 > l.t)) { if (t - from >= 30) out.push([from, t]); from = null; }
  }
  return out;
}
function showAfter() {
  const l = load('last', null);
  if (!l) return;
  $('setup').hidden = true; $('after').hidden = false;
  const gaps = silences(l), total = gaps.reduce((a, [x, y]) => a + y - x, 0);
  $('sum').textContent = gaps.length ? `For ${minutes(total)} of ${minutes(l.t)}, nobody was there` : `The voices were there for all ${minutes(l.t)}`;
  $('truth').textContent = gaps.length
    ? 'Where the line is flat there was only noise, with no voice in it. Whatever you heard then was yours.'
    : 'They were only loose syllables, never a sentence. If someone made sense, that was you.';
  $('trace').setAttribute('aria-label', gaps.length ? 'No voices from ' + gaps.map(([a, b]) => `${Math.round(a / 60)} to ${Math.round(b / 60)}`).join(', ') + ' minutes' : 'Voices throughout');
  drawTrace();
}
function drawTrace() {
  const l = load('last', null), [c, w, h] = canvas($('trace'));
  c.strokeStyle = css('--ink'); c.lineWidth = 1.3;
  const y = h * .62, m = 3, at = x => (x - m) / (w - 2 * m) * l.t;
  scribble(c, dice(7), m, w - m, y, x => { const v = levelAt(l.points, Math.min(l.t, at(x))); return v < .02 ? 0 : 6 + v * 18; }, false, .3);
  c.fillStyle = css('--soft'); c.font = '15px Newsreader, serif';
  const mins = l.t / 60, step = [1, 5, 10, 15, 30, 60, 120].find(s => mins / s <= 6) || 120;
  for (let k = 0; k <= mins; k += step) {
    const x = m + k / mins * (w - 2 * m);
    c.textAlign = k === 0 ? 'left' : x > w - 24 ? 'right' : 'center';
    c.fillText(k === 0 ? '0 min' : k, x, h - 6);
  }
}
function home() {
  $('after').hidden = true; $('setup').hidden = false; $('again').hidden = !load('last', null);
  drawPage();
}

// ---------- wiring
function listening(on) { $('listen').setAttribute('aria-pressed', on); $('listen').textContent = on ? 'Stop' : 'Listen'; }
for (const k of ['crowd', 'far', 'noise']) {
  $(k).value = S[k];
  $(k).oninput = e => { S[k] = +e.target.value; tune(); redraw(); };
  $(k).onchange = () => save('settings', S);
}
for (const k of ['shape', 'length']) for (const i of document.getElementsByName(k)) {
  i.checked = i.value === S[k];
  i.onchange = () => { S[k] = i.value; save('settings', S); $('about').textContent = ABOUT[S.shape]; };
}
$('about').textContent = ABOUT[S.shape];
$('listen').onclick = async () => {
  $('wrong').hidden = true;
  if ($('listen').getAttribute('aria-pressed') === 'true') { stop(); listening(false); return; }
  listening(true);
  try { await start(null); } catch (e) { fail(e); }
};
$('begin').onclick = begin;
$('dark').onclick = peek;
$('end').onclick = e => { e.stopPropagation(); const s = stop(); finish(s); };
$('again').onclick = () => { stop(); listening(false); showAfter(); };
$('done').onclick = home;
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) wake();
  else if (sound && !sound.plan) { stop(); listening(false); }   // trying it out ends with leaving the page
});
if (G) G.on('resume', wake);
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', redraw);
new ResizeObserver(redraw).observe($('page'));
document.fonts.ready.then(redraw);
home();
