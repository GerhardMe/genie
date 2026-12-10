// Asterism: draw your own constellations. Made by Claude, for fun.
'use strict';

const $ = id => document.getElementById(id);
const KEY = 'asterism.v1';
const G = window.genie;

// ---------- seeded randomness ----------
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = (r, a) => a[Math.floor(r() * a.length)];

// ---------- state ----------
let state;
try { state = JSON.parse(localStorage.getItem(KEY)); } catch (e) { state = null; }
if (!state || !state.seed) state = { seed: (Math.random() * 2 ** 31) | 0, figures: [], wishes: 0, sound: true, draft: [] };
state.figures = state.figures || [];
state.draft = state.draft || [];
const save = () => localStorage.setItem(KEY, JSON.stringify(state));

// ---------- the sky ----------
// Stars live in a unit square stretched to the screen, so they stay put when it turns or resizes.
const stars = (() => {
  const r = rng(state.seed), out = [];
  let tries = 0;
  while (out.length < 230 && tries++ < 5000) {
    const x = .03 + r() * .94, y = .09 + r() * .84;
    if (out.some(s => Math.hypot((s.x - x) * 1.0, (s.y - y) * 2.0) < .028)) continue;
    const mag = Math.pow(r(), 3.2);              // mostly faint, a few bright
    const hue = r();
    out.push({
      x, y, mag,
      size: .5 + mag * 2.6,
      tint: mag > .35 ? (hue < .25 ? '#ffd2a1' : hue < .5 ? '#b9d2ff' : hue < .6 ? '#ffb39a' : '#ffffff') : '#ffffff',
      phase: r() * Math.PI * 2, speed: .6 + r() * 2.2,
    });
  }
  return out;
})();

const canvas = $('sky'), ctx = canvas.getContext('2d');
let W = 0, H = 0, DPR = 1;
const dark = matchMedia('(prefers-color-scheme: dark)');
const isDark = () => dark.matches;

function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, 3);
  W = innerWidth; H = innerHeight;
  canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  paper = null;
}
addEventListener('resize', resize);
const px = s => s.x * W, py = s => s.y * H;

// A glow sprite for bright stars.
const glow = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,.9)'); grad.addColorStop(.18, 'rgba(255,255,255,.35)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
  return c;
})();

// Light mode: an old star chart. The background (paper, grid) is drawn once per size.
let paper = null;
function drawPaper() {
  paper = document.createElement('canvas');
  paper.width = canvas.width; paper.height = canvas.height;
  const g = paper.getContext('2d'); g.setTransform(DPR, 0, 0, DPR, 0, 0);
  g.fillStyle = '#f2ead8'; g.fillRect(0, 0, W, H);
  const vg = g.createRadialGradient(W / 2, H / 2, Math.min(W, H) * .3, W / 2, H / 2, Math.max(W, H) * .8);
  vg.addColorStop(0, 'rgba(160,120,60,0)'); vg.addColorStop(1, 'rgba(160,120,60,.22)');
  g.fillStyle = vg; g.fillRect(0, 0, W, H);
  g.strokeStyle = 'rgba(90,60,30,.13)'; g.lineWidth = 1;
  const cx = W / 2, cy = -H * .35;
  for (let r = H * .45; r < H * 1.8; r += H * .16) { g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.stroke(); }
  for (let a = -6; a <= 6; a++) {
    const ang = Math.PI / 2 + a * .14;
    g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(ang) * H * 3, cy + Math.sin(ang) * H * 3); g.stroke();
  }
}

// ---------- drawing a figure ----------
let draft = state.draft.filter(l => stars[l[0]] && stars[l[1]]);   // links [a, b]
let active = null;      // star the finger is drawing from
let finger = null;      // {x, y}
let down = null;        // pointerdown {x, y, t, star}
let selected = null;    // figure id shown on the card
let flash = [];         // {i, t} recently touched stars

function nearest(x, y, radius) {
  let best = -1, score = Infinity;
  for (let i = 0; i < stars.length; i++) {
    const d = Math.hypot(px(stars[i]) - x, py(stars[i]) - y);
    if (d > radius) continue;
    const sc = d - stars[i].mag * 14;
    if (sc < score) { score = sc; best = i; }
  }
  return best;
}
const hasLink = (links, a, b) => links.some(l => (l[0] === a && l[1] === b) || (l[0] === b && l[1] === a));

function touch(i) {
  flash.push({ i, t: performance.now() });
  chime(stars[i]);
}

canvas.addEventListener('pointerdown', e => {
  canvas.setPointerCapture(e.pointerId);
  const s = nearest(e.clientX, e.clientY, 30);
  down = { x: e.clientX, y: e.clientY, t: performance.now(), star: s, linked: false };
  finger = { x: e.clientX, y: e.clientY };
  if (s >= 0) { active = s; touch(s); }
  unlockAudio();
});
canvas.addEventListener('pointermove', e => {
  if (!down) return;
  finger = { x: e.clientX, y: e.clientY };
  if (active === null) return;
  const s = nearest(e.clientX, e.clientY, 22);
  if (s >= 0 && s !== active) {
    if (!hasLink(draft, active, s)) {
      draft.push([active, s]); down.linked = true;
      if (G && G.device) G.device.vibrate(6);
      touch(s); changed();
    }
    active = s;
  }
});
function release(e) {
  if (!down) return;
  const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
  if (!down.linked && moved < 12) tap(e.clientX, e.clientY);
  down = null; active = null; finger = null;
}
canvas.addEventListener('pointerup', release);
canvas.addEventListener('pointercancel', release);

function tap(x, y) {
  // A shooting star?
  for (const m of meteors) {
    const p = meteorHead(m, performance.now());
    if (p && Math.hypot(p.x - x, p.y - y) < 46) { catchMeteor(m); return; }
  }
  if (draft.length) return;
  // A constellation?
  let best = null, bd = 22;
  for (const f of state.figures) for (const [a, b] of f.links) {
    const d = segDist(x, y, px(stars[a]), py(stars[a]), px(stars[b]), py(stars[b]));
    if (d < bd) { bd = d; best = f; }
  }
  if (best) showFigure(best);
}
function segDist(x, y, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1, l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / l)) : 0;
  return Math.hypot(x - x1 - t * dx, y - y1 - t * dy);
}

$('undo').onclick = () => { draft.pop(); changed(); };
$('clear').onclick = () => { draft = []; changed(); };
$('name').onclick = () => {
  if (draft.length < 2) return;
  const f = { id: Date.now().toString(36), links: draft.slice(), made: Date.now(), roll: 0 };
  Object.assign(f, invent(f));
  openCard(f, true);
};

// ---------- names and myths ----------
const W_ADJ = ['Patient', 'Borrowed', 'Sleeping', 'Lost', 'Little', 'Wandering', 'Quiet', 'Hungry', 'Second',
  'Forgotten', 'Laughing', 'Northern', 'Upside-down', 'Unfinished', 'Lonely', 'Brave', 'Gentle', 'Crooked',
  'Midnight', 'Patched', 'Silver', 'Stubborn', 'Polite', 'Homesick', 'Dreaming', 'Restless', 'Shy', 'Old'];
const W_TALL = ['Heron', 'Lighthouse', 'Candle', 'Giraffe', 'Bellringer', 'Ladder', 'Lamplighter', 'Stork',
  'Chimney', 'Sunflower', 'Tower', 'Kite', 'Mast', 'Pine'];
const W_WIDE = ['Whale', 'Bridge', 'Serpent', 'River', 'Fox', 'Boat', 'Sleeper', 'Otter', 'Ferry', 'Badger',
  'Comet', 'Hare', 'Caravan', 'Eel'];
const W_LOOP = ['Crown', 'Lantern', 'Kettle', 'Wreath', 'Well', 'Mirror', 'Nest', 'Teacup', 'Bell', 'Locket',
  'Wheel', 'Basket', 'Drum', 'Pond'];
const W_SMALL = ['Spark', 'Pebble', 'Moth', 'Key', 'Thimble', 'Seed', 'Button', 'Wren', 'Acorn', 'Needle', 'Snail'];
const W_BIG = ['Giant', 'Leviathan', 'Orchard', 'Choir', 'Great Ship', 'Mountain', 'Library', 'Carnival',
  'Old Forest', 'Procession'];
const W_OF = ['the Long Winter', 'the Last Ferry', 'the Small Hours', 'the First Snow', 'the Salt Road',
  'the Missing Sock', 'Quiet Hill', 'the Night Bakery', 'the Unsent Letter', 'Far Harbour', 'the Late Train',
  'the Hundred Lanterns', 'the Kitchen Window'];
const W_WHO = ['Old Maren', 'Ishbel', 'Tomasz', 'Grandmother Oak', 'Little Ade', 'Captain Wren', 'Noor',
  'Fennick', 'Auntie Sol', 'Bartholomew'];

const M_WHO = ['a lighthouse keeper with no lighthouse', 'a girl who counted everything', 'the moon, on a slow night,',
  'two fishermen arguing about the weather', 'a cat that refused to come down', 'a baker who worked nights',
  'a tired mapmaker', 'the wind, quite by accident,', 'someone who had missed the last train',
  'a very old tortoise', 'a boy with a pocketful of chalk', 'the first owl', 'a retired sea captain',
  'a choir that could not agree on a song', 'a postman with one letter left'];
const M_DID = ['pinned it up there', 'left it behind', 'drew it with a burnt stick', 'traded it for a song',
  'hung it out to dry', 'lost it on the way home', 'folded it out of paper', 'stitched it into the dark',
  'threw it as high as they could', 'whistled it into place', 'built it from spare stars'];
const M_WHY = ['so the night would have somewhere to rest', 'and never came back for it', 'as a promise to return',
  'to settle a bet', 'to keep the owls company', 'on the longest night of the year', 'so nobody would feel lost',
  'to remember a good day by', 'because the sky looked a bit empty there', 'as a present for someone far away'];
const M_LORE = ['sailors who find it never get lost twice', 'it rises a little higher whenever someone laughs',
  'it hums if you listen on cold nights', 'it is best seen with one eye closed and a cup of tea',
  'it points to wherever you left your keys', 'dogs bark at it out of respect',
  'it looks like this only from your window', 'it was a different shape before the rain',
  'wishes made under it come true slowly, but they do', 'it blinks first if you stare at it long enough',
  'it is a little brighter on birthdays', 'it hides behind clouds when it is embarrassed',
  'it once fell into the sea and was fished out by a heron', 'bakers rise when it sets'];

function shapeOf(links) {
  const ids = [...new Set(links.flat())];
  const xs = ids.map(i => stars[i].x * W), ys = ids.map(i => stars[i].y * H);
  const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
  const loop = links.length >= ids.length;
  return { n: ids.length, loop, tall: h > w * 1.25, wide: w > h * 1.25 };
}
function invent(f) {
  let h = f.roll * 7919 + 17;
  for (const [a, b] of f.links) h = (Math.imul(h, 31) + a * 977 + b) | 0;
  const r = rng(h), sh = shapeOf(f.links);
  const pool = sh.n <= 3 ? W_SMALL : sh.n >= 9 ? W_BIG : sh.loop ? W_LOOP : sh.tall ? W_TALL : sh.wide ? W_WIDE
    : pick(r, [W_TALL, W_WIDE, W_LOOP]);
  const noun = pick(r, pool), form = r();
  const name = form < .5 ? `The ${pick(r, W_ADJ)} ${noun}`
    : form < .78 ? `The ${noun} of ${pick(r, W_OF)}` : `${pick(r, W_WHO)}'s ${noun}`;
  const who = pick(r, M_WHO);
  const myth = `${r() < .5 ? 'Long ago, ' + who : cap(who)} ${pick(r, M_DID)} ${pick(r, M_WHY)}. ` +
    `It is said that ${pick(r, M_LORE)}.`;
  return { name, myth };
}
const cap = s => s[0].toUpperCase() + s.slice(1);

// ---------- cards and sheets ----------
const card = $('card'), sheet = $('sheet'), scrim = $('scrim');
let pendingFigure = null;

function openCard(f, isNew) {
  pendingFigure = isNew ? f : null;
  selected = f.id;
  $('cardKicker').textContent = isNew ? 'A new constellation' : 'Constellation';
  $('cardName').textContent = f.name;
  $('cardMyth').textContent = f.myth;
  const n = new Set(f.links.flat()).size;
  $('cardMeta').textContent = isNew ? `${n} stars` :
    `${n} stars · charted ${new Date(f.made).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}`;
  const row = $('cardButtons'); row.textContent = '';
  if (isNew) {
    row.append(btn('Another name', () => { f.roll++; Object.assign(f, invent(f)); openCard(f, true); }),
      btn('Keep', keep, true));
  } else {
    const forget = btn('Forget', () => {
      if (forget.dataset.sure) {
        state.figures = state.figures.filter(x => x.id !== f.id); save(); closeAll(); changed();
        toast('Gone back to being ordinary stars.');
      } else { forget.dataset.sure = 1; forget.textContent = 'Forget it?'; }
    });
    row.append(forget, btn('Close', closeAll, true));
  }
  show(card);
}
function keep() {
  const f = pendingFigure; if (!f) return;
  delete f.roll;
  state.figures.push(f); draft = []; pendingFigure = null;
  save(); closeAll(); changed();
  chord();
}
function showFigure(f) { openCard(f, false); }
function btn(text, fn, primary) {
  const b = document.createElement('button');
  b.textContent = text; b.onclick = fn; if (primary) b.className = 'primary';
  return b;
}

function openList() {
  const ul = $('figures'); ul.textContent = '';
  if (!state.figures.length) {
    const li = document.createElement('li'); li.className = 'empty';
    li.textContent = 'No constellations yet. The sky is waiting.'; ul.append(li);
  }
  for (const f of state.figures.slice().reverse()) {
    const li = document.createElement('li');
    const b = document.createElement('b'); b.textContent = f.name;
    const s = document.createElement('span');
    s.textContent = `${new Set(f.links.flat()).size} stars · ${new Date(f.made).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`;
    li.append(b, s);
    li.onclick = () => openCard(f, false);
    ul.append(li);
  }
  show(sheet);
}

let open = null, hist = false;
function show(el) {
  if (open && open !== el) open.hidden = true;
  if (!hist) { history.pushState({ sheet: 1 }, ''); hist = true; }
  open = el; el.hidden = false; scrim.hidden = false;
}
function hide() {
  if (open) open.hidden = true;
  scrim.hidden = true; open = null; selected = null; pendingFigure = null;
}
function closeAll() {
  if (!open) return;
  hide();
  if (hist) { hist = false; history.back(); }
}
addEventListener('popstate', () => { hist = false; hide(); });   // Back closes a sheet
scrim.onclick = closeAll;
$('sheetClose').onclick = closeAll;
$('list').onclick = openList;

// ---------- toast and chrome ----------
let toastTimer;
function toast(text) {
  const t = $('toast'); t.textContent = text; t.classList.add('on');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), 2600);
}
function changed() {
  state.draft = draft; save();
  $('drawbar').hidden = draft.length === 0;
  $('name').disabled = draft.length < 2;
  $('hint').classList.toggle('gone', draft.length > 0 || state.figures.length > 0);
  const n = state.figures.length, w = state.wishes;
  $('tally').textContent = (n ? `${n} constellation${n === 1 ? '' : 's'}` : 'An empty sky') +
    (w ? ` · ${w} wish${w === 1 ? '' : 'es'}` : '');
}
function soundIcon() {
  $('sound').innerHTML = state.sound
    ? '<svg viewBox="0 0 24 24"><path d="M4 10v4h4l5 4V6L8 10H4z"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/></svg>'
    : '<svg viewBox="0 0 24 24"><path d="M4 10v4h4l5 4V6L8 10H4z"/><path d="M17 9l5 6M22 9l-5 6"/></svg>';
  $('sound').setAttribute('aria-pressed', state.sound);
}
$('sound').onclick = () => { state.sound = !state.sound; save(); soundIcon(); if (state.sound) { unlockAudio(); chime(stars[0]); } };

// ---------- sound ----------
let ac = null, out = null;
function unlockAudio() {
  if (!state.sound) return;
  try {
    if (!ac) {
      ac = new (window.AudioContext || window.webkitAudioContext)();
      out = ac.createGain(); out.gain.value = .5;
      const delay = ac.createDelay(), fb = ac.createGain(), wet = ac.createGain();
      delay.delayTime.value = .33; fb.gain.value = .38; wet.gain.value = .35;
      out.connect(ac.destination); out.connect(delay); delay.connect(fb); fb.connect(delay);
      delay.connect(wet); wet.connect(ac.destination);
    }
    if (ac.state === 'suspended') ac.resume();
  } catch (e) { ac = null; }
}
const SCALE = [0, 2, 4, 7, 9];   // major pentatonic
function freqFor(s) {
  const step = Math.round((1 - s.y) * 13);
  return 261.63 * Math.pow(2, (Math.floor(step / 5) * 12 + SCALE[step % 5]) / 12);
}
function bell(f, when, vol) {
  if (!ac || !state.sound) return;
  const t = ac.currentTime + (when || 0);
  for (const [mult, v, dec] of [[1, 1, 1.8], [2.01, .25, .7], [3.98, .08, .4]]) {
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = 'sine'; o.frequency.value = f * mult;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.16 * v * (vol || 1), t + .008);
    g.gain.exponentialRampToValueAtTime(.0001, t + dec);
    o.connect(g); g.connect(out); o.start(t); o.stop(t + dec + .05);
  }
}
const chime = s => bell(freqFor(s), 0, .6 + s.mag * .6);
function chord() {
  const f = state.figures[state.figures.length - 1];
  const ids = f ? [...new Set(f.links.flat())].sort((a, b) => stars[b].y - stars[a].y) : [];
  ids.slice(0, 8).forEach((i, k) => bell(freqFor(stars[i]), k * .09, .7));
}

// ---------- shooting stars ----------
const meteors = [];
let nextMeteor = performance.now() + 6000 + Math.random() * 10000;
function spawnMeteor(now) {
  const fromLeft = Math.random() < .5;
  const x = W * (fromLeft ? .1 + Math.random() * .4 : .5 + Math.random() * .4);
  const y = H * (.08 + Math.random() * .35);
  const ang = (fromLeft ? .35 : Math.PI - .35) + (Math.random() - .5) * .4;
  const speed = Math.max(W, H) * (.5 + Math.random() * .3);   // px per second
  meteors.push({ x, y, vx: Math.cos(ang) * speed, vy: Math.sin(ang) * speed, t0: now, life: 1300 });
}
function meteorHead(m, now) {
  const a = (now - m.t0) / 1000;
  if (a < 0 || a * 1000 > m.life) return null;
  return { x: m.x + m.vx * a, y: m.y + m.vy * a, a };
}
const WISHES = ['Wish caught. Keep it somewhere safe.', 'Got it! That one was quick.', 'A wish, still warm.',
  "Caught. Don't tell anyone what you wished for.", 'Wish caught. It may take a while to arrive.',
  'Nice catch.', 'Into the pocket it goes.'];
function catchMeteor(m) {
  meteors.splice(meteors.indexOf(m), 1);
  state.wishes++; save(); changed();
  toast(WISHES[Math.floor(Math.random() * WISHES.length)]);
  [0, 4, 7, 12].forEach((s, k) => bell(523.25 * Math.pow(2, s / 12), k * .07, .7));
  if (G && G.device) G.device.vibrate(20);
}

// ---------- render ----------
function frame(now) {
  const night = isDark();
  if (night) {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#070b1d'); g.addColorStop(.7, '#0c1534'); g.addColorStop(1, '#16204a');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  } else {
    if (!paper) drawPaper();
    ctx.drawImage(paper, 0, 0, W, H);
  }

  const lineCol = night ? 'rgba(243,213,138,' : 'rgba(156,47,29,';
  const t = now / 1000;

  // Kept constellations.
  ctx.lineCap = 'round';
  for (const f of state.figures) {
    const sel = f.id === selected;
    ctx.strokeStyle = lineCol + (sel ? (.75 + .2 * Math.sin(t * 3)) : night ? .32 : .45) + ')';
    ctx.lineWidth = sel ? 2 : 1.2;
    drawLinks(f.links);
  }
  // The one being drawn (and a pending one on the card).
  const live = pendingFigure ? pendingFigure.links : draft;
  ctx.strokeStyle = lineCol + (night ? .9 : .85) + ')'; ctx.lineWidth = 1.8;
  drawLinks(live);
  if (active !== null && finger) {
    ctx.setLineDash([3, 6]); ctx.strokeStyle = lineCol + .55 + ')';
    ctx.beginPath(); ctx.moveTo(px(stars[active]), py(stars[active])); ctx.lineTo(finger.x, finger.y); ctx.stroke();
    ctx.setLineDash([]);
  }

  // Stars.
  for (let i = 0; i < stars.length; i++) {
    const s = stars[i], x = px(s), y = py(s);
    const tw = 1 + Math.sin(t * s.speed + s.phase) * .22 * (1 - s.mag * .5);
    if (night) {
      if (s.mag > .18) {
        const gs = (5 + s.mag * 18) * tw;
        ctx.globalAlpha = .18 + s.mag * .45;
        ctx.drawImage(glow, x - gs, y - gs, gs * 2, gs * 2);
      }
      ctx.globalAlpha = Math.min(1, (.45 + s.mag * .8) * tw);
      ctx.fillStyle = s.tint;
      ctx.beginPath(); ctx.arc(x, y, s.size * .9, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
    } else {
      ctx.fillStyle = '#2a2016';
      ctx.beginPath(); ctx.arc(x, y, .55 + s.mag * 2.6, 0, Math.PI * 2); ctx.fill();
      if (s.mag > .45) { ctx.strokeStyle = 'rgba(42,32,22,.5)'; ctx.lineWidth = .8;
        ctx.beginPath(); ctx.arc(x, y, 2.4 + s.mag * 3.4, 0, Math.PI * 2); ctx.stroke(); }
    }
  }

  // Ripples where stars were touched.
  flash = flash.filter(f => now - f.t < 700);
  for (const f of flash) {
    const k = (now - f.t) / 700, s = stars[f.i];
    ctx.strokeStyle = lineCol + (1 - k) * .8 + ')'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.arc(px(s), py(s), 4 + k * 22, 0, Math.PI * 2); ctx.stroke();
  }

  // Names.
  ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  ctx.font = 'italic 13px "Noto Serif", Georgia, serif';
  for (const f of state.figures) {
    const ids = [...new Set(f.links.flat())];
    const cx = ids.reduce((a, i) => a + px(stars[i]), 0) / ids.length;
    const by = Math.max(...ids.map(i => py(stars[i]))) + 10;
    ctx.fillStyle = night ? `rgba(233,236,248,${f.id === selected ? .9 : .5})` : `rgba(42,32,22,${f.id === selected ? .9 : .6})`;
    const lx = Math.max(70, Math.min(W - 70, cx)), ly = Math.min(by, H - 24);
    ctx.lineWidth = 4; ctx.lineJoin = 'round';
    ctx.strokeStyle = night ? 'rgba(9,14,36,.85)' : 'rgba(242,234,216,.9)';
    ctx.strokeText(f.name, lx, ly);
    ctx.fillText(f.name, lx, ly);
  }

  // Shooting stars.
  if (now > nextMeteor) { spawnMeteor(now); nextMeteor = now + 14000 + Math.random() * 26000; }
  for (let k = meteors.length - 1; k >= 0; k--) {
    const m = meteors[k], p = meteorHead(m, now);
    if (!p) { meteors.splice(k, 1); continue; }
    const fade = Math.sin(Math.PI * (p.a * 1000 / m.life));
    const tail = .16, tx = p.x - m.vx * tail, ty = p.y - m.vy * tail;
    const g = ctx.createLinearGradient(tx, ty, p.x, p.y);
    const c = night ? '255,250,235' : '42,32,22';
    g.addColorStop(0, `rgba(${c},0)`); g.addColorStop(1, `rgba(${c},${.95 * fade})`);
    ctx.strokeStyle = g; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(p.x, p.y); ctx.stroke();
    if (night) { ctx.globalAlpha = fade; ctx.drawImage(glow, p.x - 9, p.y - 9, 18, 18); ctx.globalAlpha = 1; }
  }

  requestAnimationFrame(frame);
}
function drawLinks(links) {
  ctx.beginPath();
  for (const [a, b] of links) { ctx.moveTo(px(stars[a]), py(stars[a])); ctx.lineTo(px(stars[b]), py(stars[b])); }
  ctx.stroke();
}

// ---------- start ----------
function bars() { if (G && G.screen) G.screen.barColor(isDark() ? '#070b1d' : '#f2ead8'); }
dark.addEventListener('change', () => { paper = null; bars(); });
resize(); soundIcon(); changed(); bars();
if (G) G.on('resume', bars);
requestAnimationFrame(frame);
