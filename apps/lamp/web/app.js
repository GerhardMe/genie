'use strict';
// Lamp: the screen as a light, like a tent lantern. Three kinds of light: Lamp (a plain glow, candle
// to daylight or any colour), Flame (a slowly moving fire drawn from Perlin noise, like a candle behind
// paper) and Flashlight (the phone's torch: steady, strobe or SOS).
//   swipe up/down   brightness        swipe sideways   colour
//   tap             the controls: brightness rail, colour strip, the kinds of light, the sleep timer.
//                   They are written in the light's own shade and fade away by themselves.
const G = window.genie || null;
const $ = s => document.querySelector(s);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const levels = G ? G.device.torchLevels() : 0;
const K_MIN = 1600, K_MAX = 6500;
const S = Object.assign({ mode: 'lamp', level: .6, pos: (2700 - K_MIN) / (K_MAX - K_MIN) / 2, flameLevel: .7, flameTone: .55,
  torchLevel: levels, pattern: 'steady', seen: 0 }, JSON.parse(localStorage.getItem('lamp') || '{}'));
const save = () => localStorage.setItem('lamp', JSON.stringify(S));

// ------------------------------------------------------------------ colour
function kelvinRGB(k) {   // Tanner Helland's fit of the black-body curve
  const t = k / 100;
  const r = t <= 66 ? 255 : 329.7 * Math.pow(t - 60, -.1332);
  const g = t <= 66 ? 99.47 * Math.log(t) - 161.12 : 288.12 * Math.pow(t - 60, -.0755);
  const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.52 * Math.log(t - 10) - 305.04;
  return [r, g, b].map(v => clamp(v, 0, 255));
}
function hueRGB(h) {
  const f = n => { const k = (n + h / 30) % 12; return 255 * (1 - Math.max(-1, Math.min(k - 3, 9 - k, 1))); };
  return [f(0), f(8), f(4)];
}
// The colour strip: the left half runs through whites from candle to daylight, the right half
// continues from daylight blue round the colour wheel (fading in, so there is no jump).
function posRGB(p) {
  if (p <= .5) return kelvinRGB(K_MIN + (K_MAX - K_MIN) * p * 2);
  const u = (p - .5) * 2, hue = (215 + u * 345) % 360, sat = clamp(u / .15, 0, 1);
  return mix(kelvinRGB(K_MAX), hueRGB(hue), sat);
}
const posName = p => p <= .5 ? Math.round((K_MIN + (K_MAX - K_MIN) * p * 2) / 100) * 100 + ' K' : '';
const rgb = (c, m = 1) => `rgb(${c.map(v => Math.round(clamp(v * m, 0, 255))).join(',')})`;
const STRIP = `linear-gradient(90deg,${Array.from({ length: 17 }, (_, i) => rgb(posRGB(i / 16))).join(',')})`;
// One brightness: the top part drives the backlight, the bottom part darkens the picture too, so the
// lamp goes far dimmer than the screen's lowest setting.
function output(L) {
  if (!G) return { backlight: -1, inten: .03 + .97 * Math.pow(L, 1.4) };
  if (L >= .25) return { backlight: Math.pow((L - .25) / .75, 1.6), inten: 1 };
  return { backlight: 0, inten: .03 + .97 * Math.pow(L / .25, 1.5) };
}
// Text is the light itself, a shade darker (or, on a dim light, a shade brighter).
// Strong enough to read at a glance, yet still the light's own colour.
// The brighter the light looks (yellow and white more than red or blue), the darker the ink.
function inkFor(c, m) {
  const lum = (.2126 * c[0] + .7152 * c[1] + .0722 * c[2]) / 255 * m;
  return lum > .22 ? rgb(c, m * clamp(.66 - .4 * lum, .28, .6)) : rgb(c, Math.min(1, m * 2.6 + .1));
}

// ------------------------------------------------------------------ Perlin noise (improved, 3D)
const P = new Uint8Array(512);
{ const p = Array.from({ length: 256 }, (_, i) => i); for (let i = 255; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; } for (let i = 0; i < 512; i++) P[i] = p[i & 255]; }
const fade = t => t * t * t * (t * (t * 6 - 15) + 10);
const lerp = (a, b, t) => a + t * (b - a);
function grad(h, x, y, z) { h &= 15; const u = h < 8 ? x : y, v = h < 4 ? y : h === 12 || h === 14 ? x : z; return ((h & 1) ? -u : u) + ((h & 2) ? -v : v); }
function noise(x, y, z) {
  const X = Math.floor(x) & 255, Y = Math.floor(y) & 255, Z = Math.floor(z) & 255;
  x -= Math.floor(x); y -= Math.floor(y); z -= Math.floor(z);
  const u = fade(x), v = fade(y), w = fade(z);
  const A = P[X] + Y, AA = P[A] + Z, AB = P[A + 1] + Z, B = P[X + 1] + Y, BA = P[B] + Z, BB = P[B + 1] + Z;
  return lerp(lerp(lerp(grad(P[AA], x, y, z), grad(P[BA], x - 1, y, z), u), lerp(grad(P[AB], x, y - 1, z), grad(P[BB], x - 1, y - 1, z), u), v),
    lerp(lerp(grad(P[AA + 1], x, y, z - 1), grad(P[BA + 1], x - 1, y, z - 1), u), lerp(grad(P[AB + 1], x, y - 1, z - 1), grad(P[BB + 1], x - 1, y - 1, z - 1), u), v), w);
}
// fire colours from ember to candle-white; flameTone slides along them
const FIRE = [[0, [40, 4, 0]], [.3, [150, 32, 0]], [.5, [225, 85, 5]], [.68, [255, 140, 25]], [.84, [255, 190, 80]], [1, [255, 232, 170]]];
function fire(v) {
  v = clamp(v, 0, 1);
  for (let i = 1; i < FIRE.length; i++) if (v <= FIRE[i][0]) { const [a, ca] = FIRE[i - 1], [b, cb] = FIRE[i]; return mix(ca, cb, (v - a) / (b - a)); }
  return FIRE[FIRE.length - 1][1];
}
const FIRE_STRIP = `linear-gradient(90deg,${Array.from({ length: 9 }, (_, i) => rgb(fire(.35 + i / 8 * .5))).join(',')})`;

// ------------------------------------------------------------------ the page
const lamp = $('#lamp'), light = $('#light'), cv = $('#flame'), ui = $('#ui'), stat = $('#stat'), say = $('#say');
const rail = $('#rail'), strip = $('#strip'), torchBtn = $('#torch');
const c2 = cv.getContext('2d');

let dim = 1;            // falls to 0 while the sleep timer fades the light out
let lastBacklight = null;
function backlight(v) { if (G && v !== lastBacklight) { lastBacklight = v; G.screen.brightness(v); } }
const level = () => S.mode === 'flame' ? S.flameLevel : S.mode === 'torch' ? (S.torchLevel || 1) / Math.max(1, levels) : S.level;
const tone = () => S.mode === 'flame' ? S.flameTone : S.pos;
function apply() {
  let ink, shown;
  if (S.mode === 'lamp') {
    const { backlight: bl, inten } = output(S.level), c = posRGB(S.pos), m = inten * dim;
    shown = rgb(c, m); light.style.backgroundColor = shown; ink = inkFor(c, m);
    backlight(bl * (dim < 1 ? dim : 1));
  } else if (S.mode === 'flame') {
    const { backlight: bl, inten } = output(S.flameLevel), m = inten * dim, c = fire(.35 + S.flameTone * .5);
    shown = rgb(c, m * .8); ink = inkFor(c, m * .85);
    backlight(bl * (dim < 1 ? dim : 1));
  } else {
    shown = '#000'; ink = 'rgba(255,236,210,.55)';
    backlight(-1);
  }
  lamp.style.setProperty('--ink', ink);
  lamp.style.setProperty('--light', shown);
  rail.querySelector('i').style.top = (1 - level()) * 100 + '%';
  rail.setAttribute('aria-valuenow', Math.round(level() * 100));
  rail.hidden = S.mode === 'torch' && levels < 2;
  strip.hidden = S.mode === 'torch';
  strip.querySelector('i').style.left = tone() * 100 + '%';
  strip.style.setProperty('--dot', S.mode === 'flame' ? rgb(fire(.35 + tone() * .5)) : rgb(posRGB(tone())));
  strip.style.setProperty('--strip', S.mode === 'flame' ? FIRE_STRIP : STRIP);
}

// ------------------------------------------------------------------ flame
let raf = 0, last = 0;
const t0 = performance.now();
function sizeCanvas() { const W = 36; cv.width = W; cv.height = Math.max(40, Math.round(W * lamp.clientHeight / Math.max(1, lamp.clientWidth))); }
let img = null;
function drawFlame(now) {
  raf = requestAnimationFrame(drawFlame);
  if (now - last < 40) return;   // ~25 fps is plenty for a flame
  last = now;
  const W = cv.width, H = cv.height, t = (now - t0) / 1000;
  if (!img || img.width !== W || img.height !== H) img = c2.createImageData(W, H);
  const { inten } = output(S.flameLevel), m = inten * dim, tn = S.flameTone;
  const flick = .07 * noise(t * 2.3, 0, 7.7) + .04 * noise(t * 6.1, 3.1, 1.3);   // the whole light breathes
  const d = img.data;
  for (let y = 0; y < H; y++) {
    const fy = y / H;
    for (let x = 0; x < W; x++) {
      const fx = x / W;
      // rising, morphing noise: two octaves drifting upwards, slowly changing shape
      const n = noise(fx * 2.2, fy * 1.6 + t * .55, t * .3) * .65 + noise(fx * 5, fy * 4 + t * 1.2, t * .6 + 9) * .35;
      const glow = 1 - Math.hypot((fx - .5) * 1.1, (fy - .62) * .8) * .9;   // brightest a little below centre
      const v = .22 + tn * .38 + glow * .32 + n * .38 + flick;
      const c = fire(v), i = (y * W + x) * 4;
      d[i] = c[0] * m; d[i + 1] = c[1] * m; d[i + 2] = c[2] * m; d[i + 3] = 255;
    }
  }
  c2.putImageData(img, 0, 0);
}

// ------------------------------------------------------------------ flashlight
let torchOn = false, patT = 0;
function setTorch(on) { if (levels > 0) G.device.torch(on ? (levels > 1 ? S.torchLevel || levels : 1) : 0); }
function startTorch() {
  clearTimeout(patT); torchOn = true;
  if (S.pattern === 'steady') setTorch(true);
  else {
    // strobe: ~8 flashes a second; SOS: ··· ––– ··· in Morse timing
    const U = 220, dots = n => Array.from({ length: 3 }, () => [[1, n * U], [0, U]]).flat();
    const seq = S.pattern === 'strobe' ? [[1, 60], [0, 60]] : [...dots(1), [0, 2 * U], ...dots(3), [0, 2 * U], ...dots(1), [0, 6 * U]];
    let i = 0;
    (function step() { const [on, ms] = seq[i++ % seq.length]; setTorch(!!on); patT = setTimeout(step, ms); })();
  }
  torchBtn.classList.add('on');
}
function stopTorch() { clearTimeout(patT); torchOn = false; setTorch(false); torchBtn.classList.remove('on'); }
function toggleTorch() {
  if (!levels) return tell(G ? 'No flashlight on this phone' : 'The flashlight works in the installed app', 2500);
  torchOn ? stopTorch() : startTorch();
  if (G) G.device.vibrate(15);
}

// ------------------------------------------------------------------ words
let sayT = 0;
function tell(text, ms = 1100) { say.innerHTML = text; say.classList.add('show'); clearTimeout(sayT); if (ms) sayT = setTimeout(() => say.classList.remove('show'), ms); }
let battery = null;
if (!G && navigator.getBattery) navigator.getBattery().then(b => { battery = b; drawStat(); b.onlevelchange = b.onchargingchange = drawStat; }).catch(() => {});
function drawStat() {
  let s = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  let pct = -1, chg = false;
  if (G) { const b = G.device.battery(); pct = b.level; chg = b.charging; }
  else if (battery) { pct = Math.round(battery.level * 100); chg = battery.charging; }
  if (pct >= 0) s += ' ' + pct + '%' + (chg ? ' +' : '');
  stat.textContent = s;
}
setInterval(drawStat, 10000);

// ------------------------------------------------------------------ the controls
// Shown by a tap, hidden again after a while without a touch; with the flashlight they stay.
let hideT = 0, adjT = 0;
const stays = () => S.mode === 'torch';
function showUI() { ui.classList.add('show'); poke(); }
function hideUI() { if (!stays()) ui.classList.remove('show'); }
function poke() { clearTimeout(hideT); if (!stays()) hideT = setTimeout(hideUI, 4500); }
function adjusting() { ui.classList.add('adjust'); clearTimeout(adjT); adjT = setTimeout(() => ui.classList.remove('adjust'), 1200); }
ui.addEventListener('pointerdown', () => poke());

const words = (box, lead, list, cur, pick) => {
  box.replaceChildren(...(lead ? [Object.assign(document.createElement('span'), { className: 'lead', textContent: lead })] : []),
    ...list.map(([k, name]) => {
      const b = document.createElement('button');
      b.textContent = name; b.className = k === cur ? 'on' : '';
      b.onclick = () => { pick(k); drawWords(); };
      return b;
    }));
};
const SLEEP = [[0, 'off'], [15, '15'], [30, '30'], [60, '60'], [90, '90 min']];
function drawWords() {
  words($('#modes'), '', [['lamp', 'Lamp'], ['flame', 'Flame'], ['torch', 'Flashlight']], S.mode, setMode);
  words($('#patterns'), '', S.mode === 'torch' && levels ? [['steady', 'Steady'], ['strobe', 'Strobe'], ['sos', 'SOS']] : [], S.pattern,
    k => { S.pattern = k; save(); if (torchOn) startTorch(); });
  const left = timerEnd ? Math.ceil((timerEnd - Date.now()) / 60000) : 0;
  const cur = timerEnd ? SLEEP.reduce((a, b) => b[0] && Math.abs(b[0] - left) < Math.abs(a[0] - left) ? b : a, SLEEP[1])[0] : 0;
  words($('#sleep'), timerEnd ? 'Sleep in ' + left + ' min' : 'Sleep', SLEEP, cur, n => {
    timerEnd = n ? Date.now() + n * 60000 : 0; dim = 1; apply();
  });
}

function setMode(m) {
  if (S.mode === 'torch' && m !== 'torch') stopTorch();
  S.mode = m; save();
  lamp.dataset.mode = m;
  light.hidden = m !== 'lamp';
  cv.hidden = m !== 'flame';
  torchBtn.hidden = m !== 'torch';
  cancelAnimationFrame(raf);
  if (m === 'flame') { sizeCanvas(); raf = requestAnimationFrame(drawFlame); }
  apply(); drawWords();
  if (stays()) showUI(); else poke();
}

// ------------------------------------------------------------------ dragging: the screen, the rail, the strip
function setLevel(L) {
  if (S.mode === 'lamp') S.level = L;
  else if (S.mode === 'flame') S.flameLevel = L;
  else if (levels > 1) { S.torchLevel = clamp(Math.round(L * levels), 1, levels); if (torchOn && S.pattern === 'steady') setTorch(true); }
  else return;
  apply(); adjusting();
  tell(Math.max(1, Math.round(level() * 100)) + '%');
}
function setTone(h) {
  if (S.mode === 'torch') return;
  if (S.mode === 'flame') S.flameTone = h; else S.pos = h;
  apply(); adjusting();
  const n = S.mode === 'lamp' ? posName(S.pos) : '';
  n ? tell(n) : say.classList.remove('show');
}
// the rail and the strip: the ring goes where the finger is
function slider(el, vertical, set) {
  const at = e => { const b = el.getBoundingClientRect(); return vertical ? clamp(1 - (e.clientY - b.top) / b.height, 0, 1) : clamp((e.clientX - b.left) / b.width, 0, 1); };
  el.addEventListener('pointerdown', e => { e.stopPropagation(); el.setPointerCapture(e.pointerId); set(at(e)); poke(); el.onpointermove = ev => { set(at(ev)); poke(); }; });
  const end = () => { if (el.onpointermove) { el.onpointermove = null; save(); } };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
}
slider(rail, true, setLevel);
slider(strip, false, setTone);
torchBtn.addEventListener('pointerdown', e => e.stopPropagation());
torchBtn.onclick = () => { toggleTorch(); poke(); };
$('#panel').addEventListener('pointerdown', e => { if (ui.classList.contains('show')) e.stopPropagation(); });

// the screen: swipe up/down for brightness, sideways for colour, tap for the controls (with the
// flashlight, a tap anywhere switches it, as in the dark the button is hard to find)
let g = null;
lamp.addEventListener('pointerdown', e => {
  if (dim < 1 && !timerEnd) { dim = 1; awake(true); apply(); }   // woken after the timer
  g = { x: e.clientX, y: e.clientY, axis: null, id: e.pointerId, level: level(), h: tone() };
  lamp.setPointerCapture(e.pointerId);
});
lamp.addEventListener('pointermove', e => {
  if (!g || e.pointerId !== g.id) return;
  const dx = e.clientX - g.x, dy = e.clientY - g.y;
  if (!g.axis && Math.hypot(dx, dy) > 12) g.axis = Math.abs(dy) >= Math.abs(dx) ? 'y' : 'x';
  if (g.axis === 'y') setLevel(clamp(g.level - dy / (lamp.clientHeight * .7), 0, 1));
  else if (g.axis === 'x') setTone(clamp(g.h + dx / (lamp.clientWidth * .9), 0, 1));
});
const up = e => {
  if (!g || e.pointerId !== g.id) return;
  if (!g.axis) {
    if (S.mode === 'torch') toggleTorch();
    else ui.classList.contains('show') ? (clearTimeout(hideT), hideUI()) : showUI();
  } else save();
  g = null;
};
lamp.addEventListener('pointerup', up);
lamp.addEventListener('pointercancel', up);

// ------------------------------------------------------------------ sleep timer: fades the light out over its last minute
let timerEnd = 0;
const FADE = 60000;
setInterval(() => {
  if (!timerEnd) return;
  const left = timerEnd - Date.now();
  if (ui.classList.contains('show')) drawWords();
  if (left > FADE) return;
  dim = clamp(left / FADE, 0, 1); apply();
  if (left <= 0) { timerEnd = 0; dim = 0; stopTorch(); apply(); awake(false); hideUI(); drawWords(); }
}, 1000);

function awake(on) { if (G) G.screen.keepOn(on); }
document.addEventListener('visibilitychange', () => {
  if (document.hidden && torchOn && S.pattern !== 'steady') stopTorch();
  if (!document.hidden) { drawStat(); if (G) G.screen.fullscreen(true); lastBacklight = null; apply(); }
});
addEventListener('resize', () => { if (S.mode === 'flame') sizeCanvas(); });

awake(true);
if (G) G.screen.fullscreen(true);   // light the whole screen, bars and all
setMode(S.mode);
drawStat();
// the first few times, say what the screen does
if (S.seen < 3) { S.seen++; save(); setTimeout(() => tell('Swipe up or down: brightness<br>Sideways: colour', 3500), 400); }
showUI();
