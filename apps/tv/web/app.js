'use strict';
// The remote. window.__tv is the app's native part (apps/tv/android): the way to the lab, and the browser that lies
// over #hole. What is on the TV is asked from the lab every two seconds while the app is open.
const $ = id => document.getElementById(id);
const tv = window.__tv;

/* ---------- the lab ---------- */
const waiting = new Map();
let calls = 0;
window.__tvReply = (id, code, body) => {
  const done = waiting.get(id);
  waiting.delete(id);
  if (done) { let data = {}; try { data = JSON.parse(body); } catch { /* not JSON: shown as an error below */ } vpnCheck(code, data); done({ code, data }); }
};
function native(name, ...args) {
  if (!tv) return Promise.resolve({ code: 0, data: { error: 'This only works in the installed app' } });
  return new Promise(done => { const id = ++calls; waiting.set(id, done); tv[name](id, ...args); });
}
async function lab(path, body = {}, quiet) {
  const r = await native('call', path, JSON.stringify(body));
  if (r.code === 200) { if ('volume' in r.data) show(r.data); return true; }
  if (r.code === 401) { tv.forget(); start(); }
  if ((!quiet && $('vpn').hidden) || r.code === 401) toast(r.data.error || 'Something went wrong');
  return false;
}
const command = (name, value) => lab('/command', { name, value });
const buzz = () => window.genie && genie.device.vibrate(8);

let toastTimer;
function toast(text) {
  $('toast').textContent = text;
  $('toast').classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('on'), 2600);
}

/* ---------- a VPN in the way ---------- */
let later = false;   // "Not now": until the app is opened again
function vpnShow(on) {
  if ($('vpn').hidden === !on) return;
  $('vpn').hidden = !on;
  if (on && document.activeElement) document.activeElement.blur();
  place();
}
function vpnCheck(code, data) {   // on every answer: only a VPN that really is in the way counts
  if (code > 0) vpnShow(false);
  else if (data.vpn && !later) vpnShow(true);
}
$('vpn-open').onclick = () => tv.vpnSettings();
$('vpn-later').onclick = () => { later = true; vpnShow(false); };
$('vpn-retry').onclick = async () => {
  if (!tv.vpn()) vpnShow(false);
  if ($('app').hidden) return askCode();
  if (!await lab('/status', {}, true) && !$('vpn').hidden) toast('Still in the way');
};
addEventListener('genie:resume', () => { later = false; if (tv && !tv.vpn()) vpnShow(false); });

/* ---------- pairing ---------- */
const host = () => $('host').value.trim().replace(/^https?:\/\//, '').replace(/[:/].*$/, '');
async function askCode() {
  const r = await native('pairStart', host());
  if (r.code !== 200) return $('vpn').hidden && toast(r.data.error || 'Something went wrong');
  $('pair-host').hidden = true;
  $('pair-code').hidden = false;
  $('code').value = '';
  $('code').focus();
}
$('pair-host').onsubmit = e => { e.preventDefault(); askCode(); };
$('pair-again').onclick = askCode;
$('pair-code').onsubmit = async e => {
  e.preventDefault();
  const r = await native('pairFinish', host(), $('code').value.replace(/\D/g, ''));
  if (r.code !== 200) return toast(r.data.error || 'Something went wrong');
  start();
  toast('Paired');
};
let sure = 0;
$('forget').onclick = () => {
  if (Date.now() - sure > 3000) { sure = Date.now(); return toast('Tap again to unpair'); }
  tv.forget();
  start();
};

function start() {
  const s = tv ? JSON.parse(tv.state()) : {};
  $('pair').hidden = !!s.paired;
  $('app').hidden = !s.paired;
  $('pair-host').hidden = false;
  $('pair-code').hidden = true;
  if (s.host) $('host').value = s.host;
  landed = false;
  if (s.paired) { draw(); refresh(); } else if (tv) tv.browserHide();
}

/* ---------- what is on the TV ---------- */
let state = null, at = 0, holding = null;
const clock = s => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s % 60).padStart(2, '0'); };
const fill = (el, share) => { el.parentElement.style.setProperty('--p', share * 100 + '%'); };
const text = (id, t) => { if ($(id).textContent !== t) $(id).textContent = t; };

const NAMES = { firefox: 'Firefox', spotify: 'Spotify', chromium: 'Chromium' };
function show(s) {
  state = s;
  at = Date.now();
  const p = s.playing;
  let title = p ? p.title || s.page || 'Untitled' : s.page || '';
  if (opening) {   // it takes the TV some seconds to get there
    if (at > opening.until || (title && title !== opening.instead)) opening = null;
    else title = 'Opening…';
  }
  text('now-app', p && !opening ? NAMES[p.app] || p.app : s.page && !opening ? 'Web page' : 'On the TV');
  text('now-title', title || 'Nothing is on');
  text('now-artist', p && !opening ? p.artist : '');
  const n = $('now-title').textContent.length;
  $('now-title').className = n > 64 ? 'longer' : n > 34 ? 'long' : '';
  $('mini-title').lastElementChild.textContent = title;
  for (const u of document.querySelectorAll('.pp')) u.setAttribute('href', p && p.status === 'Playing' ? '#i-pause' : '#i-play');
  document.body.classList.toggle('playing', !!p && p.status === 'Playing');
  document.body.classList.toggle('music', !!p && p.app === 'spotify');
  if (s.volume != null && holding !== 'vol') { $('vol').value = s.volume; paintVolume(); }
  $('vol-icon').setAttribute('href', s.muted ? '#i-muted' : '#i-sound');
  text('mute-t', s.muted ? 'Sound on' : 'Mute');
  paintTime();
  if (!landed) { landed = true; if (!browsing && !touching) { trail.length = 0; view = isOn() ? 'now' : 'find'; } }
  else if (view === 'now' && !isOn() && !touching) { trail.length = 0; view = 'find'; }   // it was closed
  draw();
}
function paintVolume() {
  const v = Number($('vol').value);
  fill($('vol'), v / 100);
  text('vol-n', String(v));
  $('slab').classList.toggle('high', v > 88);   // what is written on it, is on the blue or not
  $('slab').classList.toggle('mid', v > 54);
  $('slab').classList.toggle('low', v < 12);
}
function paintTime() {
  const p = state && state.playing;
  $('time').hidden = !(p && p.length > 0);   // Firefox does not always know
  if ($('time').hidden || holding === 'pos') return;
  const now = Math.min(p.length, p.position + (p.status === 'Playing' ? (Date.now() - at) / 1000 : 0));
  $('pos').value = now / p.length * 1000;
  fill($('pos'), now / p.length);
  text('t-now', clock(now));
  text('t-all', clock(p.length));
}
let asking = false;
async function refresh() {
  if (asking || $('app').hidden || document.hidden) return;
  asking = true;
  const ok = await lab('/status', {}, true);
  document.body.classList.toggle('lost', !ok);
  if (!ok && !$('app').hidden) {
    state = null;
    document.body.classList.remove('playing');
    text('now-app', 'On the TV');
    text('now-title', 'No contact with the TV');
    $('now-title').className = '';
    text('now-artist', 'Is the phone on the home Wi-Fi?');
    $('mini-title').lastElementChild.textContent = 'No contact. Is the phone on the home Wi-Fi?';
    $('time').hidden = true;
    draw();
  }
  asking = false;
}
setInterval(refresh, 2000);
setInterval(paintTime, 500);
addEventListener('genie:resume', () => { landed = false; refresh(); });

for (const b of document.querySelectorAll('[data-cmd]')) b.onclick = () => {
  buzz();
  command(b.dataset.cmd, b.dataset.value && Number(b.dataset.value));
};
let volTimer = 0;
$('vol').oninput = () => {
  holding = 'vol';
  paintVolume();
  if (!volTimer) volTimer = setTimeout(() => { volTimer = 0; command('volume', Number($('vol').value)); }, 120);
};
$('vol').onchange = () => { clearTimeout(volTimer); volTimer = 0; command('volume', Number($('vol').value)).then(() => { holding = null; }); };
// The strip is pushed up and down from where it is, so a touch never makes it suddenly loud; a tap is a step
let push = null;
$('slab').onpointerdown = e => {
  $('slab').setPointerCapture(e.pointerId);
  push = { y: e.clientY, from: Number($('vol').value), moved: false };
};
$('slab').onpointermove = e => {
  if (!push) return;
  const up = push.y - e.clientY;
  if (!push.moved && Math.abs(up) < 6) return;
  push.moved = true;
  $('vol').value = push.from + up / $('slab').clientHeight * 100;
  $('vol').oninput();
};
$('slab').onpointerup = $('slab').onpointercancel = e => {
  if (!push) return;
  const r = $('slab').getBoundingClientRect(), tap = !push.moved && e.type === 'pointerup';
  if (tap) { buzz(); holding = 'vol'; $('vol').value = push.from + (e.clientY < r.top + r.height / 2 ? 5 : -5); paintVolume(); }
  if (tap || push.moved) $('vol').onchange();
  push = null;
};
$('pos').oninput = () => { holding = 'pos'; fill($('pos'), $('pos').value / 1000); text('t-now', clock(state.playing.length * $('pos').value / 1000)); };
$('pos').onchange = () => command('position', Math.round(state.playing.length * $('pos').value / 1000)).then(() => { holding = null; });

/* ---------- the two screens ---------- */
// "find" is for putting something on, "now" for what is on. The app opens on the one that fits, and Back goes the way you came.
let view = 'find', touching = false, landed = false, opening = null;
const trail = [];
const isOn = () => !!opening || !!state && !!(state.playing || state.page);

function go(to, touch = false) {
  if (to === view && touch === touching) return;
  const last = trail[trail.length - 1];
  if (last && last[0] === to && last[1] === touch) trail.pop();   // the way back, by a button
  else trail.push([view, touching]);
  [view, touching] = [to, touch];
  draw();
}
function draw() {
  if ($('app').hidden) return;
  const p = state && state.playing, bare = !!state && !p && !!state.page && !opening;   // a page is steered by hand
  const hand = touching || bare;
  $('find').hidden = view !== 'find';
  $('now').hidden = view !== 'now';
  $('player').hidden = hand;
  $('touch').hidden = !hand;
  document.body.classList.toggle('touching', hand);
  document.body.classList.toggle('browsing', browsing);
  $('flip').style.visibility = bare || (touching && !p) ? 'hidden' : '';
  $('flip').lastElementChild.textContent = hand ? 'Buttons' : 'Touchpad';
  $('flip').querySelector('use').setAttribute('href', hand ? '#i-remote' : '#i-pad');
  $('mini').hidden = !isOn() && !document.body.classList.contains('lost');
  $('mini').firstElementChild.hidden = !p;
  text('else', isOn() ? 'Put on something else' : 'Put something on');
  place();
  // one step in the phone's history, as long as Back has somewhere to go in here
  const deep = !!(history.state && history.state.deep), want = trail.length > 0 || (view === 'find' && browsing);
  if (want && !deep) history.pushState({ deep: true }, '');
  if (!want && deep && !leaving) { leaving = true; history.back(); }
}
let leaving = false;
addEventListener('popstate', () => {
  if (leaving) { leaving = false; return; }
  if (view === 'find' && browsing) { if (!tv.browserBack()) home(); }
  else if (trail.length) [view, touching] = trail.pop();
  draw();
});
for (const b of document.querySelectorAll('[data-do]')) b.onclick = () => {
  buzz();
  ({ find: () => go('find'), now: () => go('now'), pad: () => go('now', true), flip: () => { touching = !touching; draw(); } })[b.dataset.do]();
};

/* ---------- touchpad ---------- */
const queue = [];
let busy = 0;
function send(event) {
  const last = queue[queue.length - 1];
  if (last && last[0] === event[0] && (event[0] === 'move' || event[0] === 'scroll')) { last[1] += event[1]; last[2] += event[2]; }
  else queue.push(event);
  flush();
}
async function flush() {   // two on the way at most: what comes meanwhile goes together in the next
  if (busy >= 2 || !queue.length) return;
  busy++;
  const events = queue.splice(0, 100).map(e => e.map(v => typeof v === 'number' ? Math.round(v * 100) / 100 : v));
  const r = await native('input', JSON.stringify({ events }));
  busy--;
  if (r.code !== 200) { queue.length = 0; if ($('vpn').hidden) toast(r.data.error || 'Something went wrong'); if (r.code === 401) { tv.forget(); start(); } }
  flush();
}
const fingers = new Map();
let most = 0, moved = 0, began = 0;
const pad = $('pad');
function under(e, dot) {
  const r = pad.getBoundingClientRect();
  dot.style.transform = 'translate(' + (e.clientX - r.left) + 'px,' + (e.clientY - r.top) + 'px)';
}
pad.onpointerdown = e => {
  pad.setPointerCapture(e.pointerId);
  if (!fingers.size) { most = moved = 0; began = Date.now(); }
  const dot = document.createElement('b');   // a piece of paper under each finger
  pad.append(dot);
  fingers.set(e.pointerId, [e.clientX, e.clientY, dot]);
  under(e, dot);
  most = Math.max(most, fingers.size);
  pad.classList.add('on', 'used');
};
pad.onpointermove = e => {
  const f = fingers.get(e.pointerId);
  if (!f) return;
  const dx = e.clientX - f[0], dy = e.clientY - f[1];
  f[0] = e.clientX; f[1] = e.clientY;
  under(e, f[2]);
  const way = Math.hypot(dx, dy);
  moved += way;
  if (moved < 6) return;   // still a tap
  if (most === 1) { const speed = 1.2 + Math.min(2.5, way / 8); send(['move', dx * speed, dy * speed]); }   // faster is further
  else if (most === 2) send(['scroll', -dy * 0.35, -dx * 0.35]);   // each finger gives half: the page follows them
};
pad.onpointerup = pad.onpointercancel = e => {
  const f = fingers.get(e.pointerId);
  if (f) f[2].remove();
  if (!fingers.delete(e.pointerId) || fingers.size) return;
  pad.classList.remove('on');
  if (e.type === 'pointerup' && moved < 6 && Date.now() - began < 350 && most <= 2) { buzz(); send(['click', most === 2 ? 'right' : 'left']); }
};

/* ---------- keyboard ---------- */
for (const b of document.querySelectorAll('[data-key]')) {
  b.onpointerdown = e => e.preventDefault();   // the phone's keyboard stays up
  b.onclick = () => {
    buzz();
    if (b.dataset.key === 'BackSpace' && $('text').value) { $('text').value = [...$('text').value].slice(0, -1).join(''); return typed(); }
    if (b.dataset.key === 'Return') clearText();
    send(['key', b.dataset.key, b.dataset.mod ? [b.dataset.mod] : []]);
  };
}
// The field holds what was typed since the last Enter. What changes in it (suggestions change whole words) is made on the TV.
let before = [];
function typed() {
  const now = [...$('text').value];
  let same = 0;
  while (same < now.length && same < before.length && now[same] === before[same]) same++;
  for (let i = same; i < before.length; i++) send(['key', 'BackSpace', []]);
  if (same < now.length) send(['text', now.slice(same).join('')]);
  before = now;
}
function clearText() { $('text').value = ''; before = []; }
$('text').oninput = typed;
$('text').onkeydown = e => {
  if (e.key === 'Enter') { e.preventDefault(); clearText(); send(['key', 'Return', []]); }
  else if (e.key === 'Backspace' && !$('text').value) send(['key', 'BackSpace', []]);
};

/* ---------- putting something on ---------- */
async function putOn(url) {
  const instead = state && state.playing ? state.playing.title : state && state.page || '';
  if (!await lab('/open', { url })) return;
  opening = { until: Date.now() + 9000, instead };
  if (state) show(state);
  go('now');
}
function address(t) {   // the address that was typed, or '' if these are words to search for
  t = t.trim();
  if (/^https?:\/\/\S+$/i.test(t)) return t.replace(/^http:/i, 'https:');
  return /^[^\s/]+\.[a-z]{2,}([/?#:]\S*)?$/i.test(t) ? 'https://' + t : '';
}
const words = () => browsing ? '' : $('addr').value.trim();
const searchFor = {
  youtube: q => 'https://m.youtube.com/' + (q && 'results?search_query=' + encodeURIComponent(q)),
  web: q => 'https://duckduckgo.com/' + (q && '?q=' + encodeURIComponent(q)),
};
// What the pieces offer follows what is typed
function offer() {
  const q = words(), url = address(q), find = q && 'Search for “' + q + '”', say = (id, t) => { $(id).lastElementChild.textContent = t; };
  $('direct').hidden = !url;
  $('yt').hidden = $('spotify-app').hidden = !!url;
  if (url) $('direct').firstElementChild.textContent = new URL(url).hostname.replace(/^www\./, '');
  const here = where === 'here';
  say('yt', find || (here ? 'Pick a video and it plays on the TV' : 'Pick a video in Firefox, then tap the TV button in its toolbar'));
  say('spotify-app', find || 'Pick music on the phone, and the TV\'s computer as device');
  say('web', url ? 'Look at it on the phone first' : find || 'Any page can go on the TV');
}
$('addr').oninput = offer;
$('direct').onclick = () => { buzz(); $('addr').blur(); putOn(address(words())); };
$('yt').onclick = () => open(searchFor.youtube(words()));
$('web').onclick = () => open(address(words()) || searchFor.web(words()));
$('spotify-app').onclick = async () => {
  const q = words();
  command('spotify');   // Spotify on the TV has to be open to be a device on the phone
  const r = await native('spotifyApp', q);
  if (r.code !== 200) toast(r.data.error);
};
$('go').onsubmit = e => {
  e.preventDefault();
  const t = $('addr').value.trim();
  if (!t) return;
  $('addr').blur();
  if (browsing) openHere(address(t) || searchFor.web(t));
  else if (address(t)) putOn(address(t));
  else open(searchFor.youtube(t));
};

/* ---------- looking around: in the owner's own Firefox (logins, extensions, a TV button), or in here ---------- */
let where = localStorage.getItem('browse-in') === 'here' ? 'here' : 'firefox';
function browseIn(w) {
  where = w;
  localStorage.setItem('browse-in', w);
  for (const b of document.querySelectorAll('[data-in]')) { b.classList.toggle('on', b.dataset.in === w); b.setAttribute('aria-pressed', b.dataset.in === w); }
  text('in-note', w === 'here' ? 'One tap plays a video, but your logins and extensions are not there.' : 'With your logins and extensions.');
  offer();
}
for (const b of document.querySelectorAll('[data-in]')) b.onclick = () => browseIn(b.dataset.in);

let browsing = false, page = '';
function place() {
  if (!tv) return;
  if (view !== 'find' || !browsing || $('app').hidden || !$('vpn').hidden) return tv.browserHide();
  const r = $('hole').getBoundingClientRect();
  tv.browserShow(r.top, innerHeight - r.bottom);
}
addEventListener('resize', place);
function home() { browsing = false; page = ''; $('addr').value = ''; $('load').className = ''; offer(); draw(); }
async function open(url) {
  if (!tv) return toast('This only works in the installed app');
  $('addr').blur();
  if (where === 'here') return openHere(url);
  if ((await native('firefox', url)).code === 200) return;
  toast('No Firefox on this phone');
  openHere(url);
}
function openHere(url) {
  browsing = true;
  page = url;
  tv.browserOpen(url);
  $('addr').value = url;
  draw();
}
$('addr').onfocus = () => $('addr').select();
$('b-back').onclick = () => { if (!tv.browserBack()) home(); };
$('b-close').onclick = home;
$('b-tv').onclick = () => { buzz(); putOn(page); };
window.__tvEvent = (name, json) => {
  const d = JSON.parse(json);
  if (name === 'video') { buzz(); putOn(d.url); }
  if (name === 'page' && browsing) {
    page = d.url || page;
    if (document.activeElement !== $('addr')) $('addr').value = page.replace(/^https:\/\/(www\.|m\.)?/, '').replace(/\/$/, '');
    $('load').className = d.loading ? 'on' : '';
  }
};

browseIn(where);
start();
