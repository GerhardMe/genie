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
  if (s.paired) { tab('remote'); refresh(); } else if (tv) tv.browserHide();
}

/* ---------- what is on the TV ---------- */
let state = null, at = 0, holding = null;
const clock = s => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s % 60).padStart(2, '0'); };
const fill = (el, share) => { el.style.setProperty('--p', share * 100 + '%'); };
const text = (id, t) => { if ($(id).textContent !== t) $(id).textContent = t; };

function show(s) {
  state = s;
  at = Date.now();
  const p = s.playing, playing = !!p && p.status === 'Playing';
  text('now-app', p ? { firefox: 'Firefox', spotify: 'Spotify', chromium: 'Chromium' }[p.app] || p.app : 'TV');
  text('now-title', p ? p.title || s.page || 'Untitled' : s.page || 'Nothing is playing');
  text('now-artist', p ? p.artist : '');
  text('mini-title', p ? p.title || s.page || 'Untitled' : s.page || 'Nothing is playing');
  for (const u of document.querySelectorAll('.pp')) u.setAttribute('href', playing ? '#i-pause' : '#i-play');
  if (s.volume != null && holding !== 'vol') { $('vol').value = s.volume; paintVolume(); }
  $('vol-icon').setAttribute('href', s.muted ? '#i-muted' : '#i-sound');
  paintTime();
}
function paintVolume() { fill($('vol'), $('vol').value / 100); text('vol-n', $('vol').value); }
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
  if (!ok && !$('app').hidden) { state = null; text('now-app', 'TV'); text('now-title', 'No contact with the TV'); text('now-artist', "Is the phone on the home Wi-Fi?"); text('mini-title', 'No contact with the TV'); $('time').hidden = true; }
  asking = false;
}
setInterval(refresh, 2000);
setInterval(paintTime, 500);
addEventListener('genie:resume', refresh);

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
$('pos').oninput = () => { holding = 'pos'; fill($('pos'), $('pos').value / 1000); text('t-now', clock(state.playing.length * $('pos').value / 1000)); };
$('pos').onchange = () => command('position', Math.round(state.playing.length * $('pos').value / 1000)).then(() => { holding = null; });

/* ---------- tabs ---------- */
let current = 'remote';
function tab(name) {
  current = name;
  for (const t of ['remote', 'pad', 'browse']) $('t-' + t).hidden = t !== name;
  for (const b of document.querySelectorAll('[data-tab]')) b.classList.toggle('on', b.dataset.tab === name);
  $('mini').hidden = name === 'remote';
  if (name !== 'remote' && !(history.state && history.state.deep)) history.pushState({ deep: true }, '');
  place();
}
for (const b of document.querySelectorAll('[data-tab]')) b.onclick = () => {
  if (b.dataset.tab === 'remote' && history.state && history.state.deep) history.back();
  else if (b.dataset.tab === 'browse' && current === 'browse') home();
  else tab(b.dataset.tab);
};
$('mini-title').onclick = () => { if (history.state && history.state.deep) history.back(); else tab('remote'); };
// Android's Back: first back in the browser, then to the remote, then out of the app
let toRemote = false;
document.querySelector('[data-tab=remote]').addEventListener('click', () => { toRemote = true; }, true);
$('mini-title').addEventListener('click', () => { toRemote = true; }, true);
addEventListener('popstate', () => {
  const inside = !toRemote && current === 'browse' && browsing;
  toRemote = false;
  if (inside) { history.pushState({ deep: true }, ''); if (!tv.browserBack()) home(); } else tab('remote');
});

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
pad.onpointerdown = e => {
  pad.setPointerCapture(e.pointerId);
  if (!fingers.size) { most = moved = 0; began = Date.now(); }
  fingers.set(e.pointerId, [e.clientX, e.clientY]);
  most = Math.max(most, fingers.size);
  pad.classList.add('on', 'used');
};
pad.onpointermove = e => {
  const f = fingers.get(e.pointerId);
  if (!f) return;
  const dx = e.clientX - f[0], dy = e.clientY - f[1];
  f[0] = e.clientX; f[1] = e.clientY;
  const way = Math.hypot(dx, dy);
  moved += way;
  if (moved < 6) return;   // still a tap
  if (most === 1) { const speed = 1.2 + Math.min(2.5, way / 8); send(['move', dx * speed, dy * speed]); }   // faster is further
  else if (most === 2) send(['scroll', -dy * 0.35, -dx * 0.35]);   // each finger gives half: the page follows them
};
pad.onpointerup = pad.onpointercancel = e => {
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

/* ---------- browser ---------- */
let browsing = false, page = '';
function place() {
  if (!tv) return;
  if (current !== 'browse' || !browsing || $('app').hidden || !$('vpn').hidden) return tv.browserHide();
  const r = $('hole').getBoundingClientRect();
  tv.browserShow(r.top, innerHeight - r.bottom);
}
addEventListener('resize', place);
// Two ways to browse: the owner's own Firefox (logins, extensions, a TV button), or here (a tapped video goes to the TV)
let where = localStorage.getItem('browse-in') === 'here' ? 'here' : 'firefox';
function browseIn(w) {
  where = w;
  localStorage.setItem('browse-in', w);
  const here = w === 'here';
  for (const b of document.querySelectorAll('[data-in]')) { b.classList.toggle('on', b.dataset.in === w); b.setAttribute('aria-pressed', b.dataset.in === w); }
  text('in-note', here ? 'One tap to play, but without your logins and extensions.' : 'With your logins and extensions. Its toolbar has a TV button: Open on TV.');
  text('yt-note', here ? 'Tap a video and it plays on the TV' : 'Open a video, then tap the TV button');
  text('web-note', here ? 'Find any page, then tap Open on TV' : 'Find any page, then tap the TV button');
}
for (const b of document.querySelectorAll('[data-in]')) b.onclick = () => browseIn(b.dataset.in);
browseIn(where);
async function open(url) {
  if (!tv) return toast('This only works in the installed app');
  $('addr').blur();
  if (where === 'here' || browsing) return openHere(url);
  if ((await native('firefox', url)).code === 200) return;
  toast('No Firefox on this phone');
  openHere(url);
}
function home() { browsing = false; page = ''; $('b-back').hidden = true; $('addr').value = ''; $('load').className = ''; place(); }
function openHere(url) {
  browsing = true;
  $('b-back').hidden = false;
  page = url;
  tv.browserOpen(url);
  $('addr').value = url;
  place();
}
function address(t) {
  t = t.trim();
  if (/^https?:\/\/\S+$/i.test(t)) return t.replace(/^http:/i, 'https:');
  if (/^[^\s/]+\.[a-z]{2,}([/?#:]\S*)?$/i.test(t)) return 'https://' + t;
  return 'https://duckduckgo.com/?q=' + encodeURIComponent(t);
}
$('go').onsubmit = e => { e.preventDefault(); if ($('addr').value.trim()) open(address($('addr').value)); };
$('addr').onfocus = () => $('addr').select();
$('b-back').onclick = () => { if (browsing && !tv.browserBack()) home(); };
$('b-tv').onclick = async () => {
  buzz();
  const url = browsing ? page : $('addr').value.trim() && address($('addr').value);
  if (!url) return toast('Open a page first');
  if (await lab('/open', { url })) toast('Opening on the TV');
};
for (const b of document.querySelectorAll('.site[data-url]')) b.onclick = () => open(b.dataset.url);
$('spotify-app').onclick = async () => {
  const r = await native('spotifyApp');
  if (r.code !== 200) toast(r.data.error);
};
window.__tvEvent = async (name, json) => {
  const d = JSON.parse(json);
  if (name === 'video') { buzz(); if (await lab('/open', { url: d.url })) toast('Opening on the TV'); }
  if (name === 'page' && browsing) {
    page = d.url || page;
    if (document.activeElement !== $('addr')) $('addr').value = page.replace(/^https:\/\/(www\.|m\.)?/, '').replace(/\/$/, '');
    $('load').className = d.loading ? 'on' : '';
  }
};

start();
