// The big screen: shows the room code and QR, keeps the player list, and runs the game.
'use strict';

const COLORS = ['#ef4444', '#3b82f6', '#22c55e', '#eab308', '#a855f7', '#f97316', '#06b6d4', '#ec4899'];
const BOT_NAMES = ['Bolt', 'Zippy', 'Nitro', 'Rusty', 'Turbo', 'Dash'];
const MAX = 8;

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const newCode = () => Array.from({ length: 4 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ'[Math.floor(Math.random() * 24)]).join('');

let code = newCode();
const players = new Map();      // cid -> { cid, name, color, conn, input, bot }
const conns = new Map();        // conn.id -> cid
let game = null, screen = 'lobby', lastResults = null;

// ---------------------------------------------------------------- the room
// Inside the Genie app the page lives on a private address, so phones join through the website.
const PUBLIC = 'https://gerhardme.github.io/genie/play/';
function joinUrl() {
  const base = location.hostname === 'appassets.androidplatform.net' ? PUBLIC : location.href.split('#')[0];
  return base + '#join=' + code;
}
function showRoom() {
  $('code').textContent = code;
  const url = joinUrl();
  $('url').textContent = url.replace(/^https?:\/\//, '').replace(/\?local$/, '');
  const qr = qrcode(0, 'M'); qr.addData(url); qr.make();
  $('qr').innerHTML = qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
}
Net.host(code, {
  newCode: () => { code = newCode(); showRoom(); return code; },
  onReady: c => { code = c; showRoom(); $('status').textContent = 'Scan to join'; },
  onError: e => { $('status').textContent = 'Connection problem: ' + (e.type || e.message || e) + '. Reload to try again.'; },
  onJoin: c => {},
  onData: (c, m) => message(c, m),
  onLeave: c => {
    const cid = conns.get(c.id); conns.delete(c.id);
    const p = cid && players.get(cid);
    if (!p || p.conn !== c) return;
    p.conn = null; p.input = { s: 0, g: 0, b: 0 };
    if (screen === 'lobby') players.delete(cid);
    renderLobby();
  },
});
showRoom();

function message(c, m) {
  if (!m || typeof m !== 'object') return;
  if (m.t === 'hello') {
    let p = players.get(m.cid);
    if (!p) {
      if (humans().length >= MAX) { c.send({ t: 'full' }); return; }
      if (players.size >= MAX) removeBot();
      p = { cid: String(m.cid).slice(0, 40), name: cleanName(m.name), color: freeColor(), input: { s: 0, g: 0, b: 0 } };
      players.set(p.cid, p);
      if (game) game.join(p);
    } else p.name = cleanName(m.name) || p.name;
    p.conn = c; conns.set(c.id, p.cid);
    c.send({ t: 'you', name: p.name, color: p.color });
    sendScreen(p);
    renderLobby();
    return;
  }
  const p = players.get(conns.get(c.id));
  if (!p) return;
  if (m.t === 'input') { p.input = { s: clamp(+m.s || 0, -1, 1), g: m.g ? 1 : 0, b: m.b ? 1 : 0 }; if (game) game.input(p.cid, p.input); }
  else if (m.t === 'start' && screen === 'lobby' && players.size) startRace();
  else if (m.t === 'again' && screen === 'results') toLobby();
  else if (m.t === 'bot' && screen === 'lobby') { m.add ? addBot() : removeBot(); }
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const humans = () => [...players.values()].filter(p => !p.bot);
function cleanName(n) { return String(n || '').replace(/[^\p{L}\p{N} _.'-]/gu, '').trim().slice(0, 12) || 'Player'; }
function freeColor() { const used = new Set([...players.values()].map(p => p.color)); return COLORS.find(c => !used.has(c)) || COLORS[players.size % COLORS.length]; }
function addBot() {
  if (players.size >= MAX) return;
  const used = new Set([...players.values()].map(p => p.name));
  const name = BOT_NAMES.find(n => !used.has(n)) || 'Bot';
  const cid = 'bot-' + Math.random().toString(36).slice(2, 8);
  players.set(cid, { cid, name, color: freeColor(), bot: true, input: { s: 0, g: 0, b: 0 } });
  renderLobby();
}
function removeBot() {
  const b = [...players.values()].reverse().find(p => p.bot);
  if (b) { players.delete(b.cid); renderLobby(); }
}
function broadcast(m) { for (const p of players.values()) if (p.conn) p.conn.send(m); }

// ---------------------------------------------------------------- lobby
function renderLobby() {
  const list = [...players.values()];
  $('players').innerHTML = list.length ? list.map(p =>
    `<li style="--c:${p.color}"><span class="car"></span><b>${esc(p.name)}</b>${p.bot ? '<i>bot</i>' : p.conn || p.kb || p.local ? '' : '<i>away</i>'}</li>`).join('')
    : '<li class="none">Nobody yet. Scan the code with a phone.</li>';
  $('hint').textContent = list.length ? 'Anyone can press Start on their phone.' : '';
  if (screen === 'lobby') broadcast({ t: 'lobby', players: list.map(p => ({ name: p.name, color: p.color, bot: !!p.bot })) });
}
function sendScreen(p) {
  if (!p.conn) return;
  if (screen === 'lobby') renderLobby();
  else if (screen === 'race') p.conn.send({ t: 'race' });
  else if (screen === 'results') p.conn.send({ t: 'results', rows: lastResults, you: lastResults.findIndex(r => r.cid === p.cid) });
}
function show(which) {
  screen = which;
  document.body.dataset.screen = which;
}
show('lobby'); renderLobby();
$('hostBot').onclick = addBot;
// keep the screen (and so the cast) awake
if (window.genie && genie.keepScreenOn) { genie.keepScreenOn(true); $('fs').hidden = true; }
else {
  let lock = null;
  const wake = async () => { try { if (!lock && navigator.wakeLock) { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => lock = null); } } catch (e) {} };
  wake(); document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });
}
$('fs').onclick = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {});

// ---------------------------------------------------------------- race
function startRace() {
  show('race');
  broadcast({ t: 'race' });
  game = Racer.create($('game'), [...players.values()], {
    hud: (cid, d) => { const p = players.get(cid); if (screen === 'race' && p && p.conn) p.conn.send({ t: 'hud', ...d }); },
    buzz: (cid, ms) => { const p = players.get(cid); if (p && p.conn) p.conn.send({ t: 'buzz', ms }); },
    done: rows => results(rows),
  });
}
function results(rows) {
  lastResults = rows;
  show('results');
  $('podium').innerHTML = rows.map((r, i) =>
    `<li style="--c:${r.color}"><span class="place">${i + 1}</span><span class="car"></span><b>${esc(r.name)}</b><span class="time">${r.time != null ? (r.time / 1000).toFixed(2) + ' s' : 'did not finish'}</span></li>`).join('');
  for (const p of players.values()) sendScreen(p);
}
function toLobby() {
  if (game) { game.stop(); game = null; }
  for (const [cid, p] of players) if (!p.bot && !p.conn && !p.kb && !p.local) players.delete(cid);
  show('lobby'); renderLobby();
}
// keyboard on the host, for testing or a laptop player: arrows to drive, Enter to start
const kb = { s: 0, g: 0, b: 0 }, keys = new Set();
addEventListener('keydown', e => {
  if (e.key === 'Enter' && screen === 'lobby' && players.size) startRace();
  else if (e.key === 'Enter' && screen === 'results') toLobby();
  keys.add(e.key); keyInput();
});
addEventListener('keyup', e => { keys.delete(e.key); keyInput(); });
function keyInput() {
  if (![...keys].some(k => k.startsWith('Arrow'))) return;
  let p = players.get('keyboard');
  if (!p && screen === 'lobby' && players.size < MAX) {
    p = { cid: 'keyboard', name: 'Keyboard', color: freeColor(), input: kb, conn: null, kb: true };
    players.set('keyboard', p); renderLobby();
  }
  kb.s = (keys.has('ArrowRight') ? 1 : 0) - (keys.has('ArrowLeft') ? 1 : 0);
  kb.g = keys.has('ArrowUp') ? 1 : 0; kb.b = keys.has('ArrowDown') ? 1 : 0;
  if (game && p) game.input('keyboard', { ...kb });
}

// ---------------------------------------------------------------- playing on the screen itself
// For the phone that runs (and mirrors) the game: see-through touch buttons over the race.
const mine = { s: 0, g: 0, b: 0 };
function setMe(on) {
  if (on && !players.has('local')) {
    if (players.size >= MAX) removeBot();
    if (players.size >= MAX) return;
    const name = (localStorage.getItem('party-name') || 'Me').slice(0, 12);
    players.set('local', { cid: 'local', name, color: freeColor(), input: mine, conn: null, local: true });
  } else if (!on) players.delete('local');
  localStorage.setItem('party-me', on ? '1' : '');
  document.body.classList.toggle('meplays', players.has('local'));
  $('meBtn').textContent = players.has('local') ? 'I’m playing ✓' : 'I’m playing too';
  renderLobby();
}
$('meBtn').onclick = () => screen === 'lobby' && setMe(!players.has('local'));
if (localStorage.getItem('party-me') || (window.genie && localStorage.getItem('party-me') === null)) setMe(true);
const touchHeld = { tLeft: new Set(), tRight: new Set(), tGas: new Set(), tBrake: new Set() };
for (const k of Object.keys(touchHeld)) {
  const el = $(k);
  el.addEventListener('pointerdown', e => { e.preventDefault(); el.setPointerCapture(e.pointerId); touchHeld[k].add(e.pointerId); el.classList.add('on'); touchInput(); if (navigator.vibrate) navigator.vibrate(8); });
  const up = e => { touchHeld[k].delete(e.pointerId); if (!touchHeld[k].size) el.classList.remove('on'); touchInput(); };
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('lostpointercapture', up);
  el.addEventListener('contextmenu', e => e.preventDefault());
}
function touchInput() {
  mine.s = (touchHeld.tRight.size ? 1 : 0) - (touchHeld.tLeft.size ? 1 : 0);
  mine.g = touchHeld.tGas.size ? 1 : 0; mine.b = touchHeld.tBrake.size ? 1 : 0;
  if (game && players.has('local')) game.input('local', { ...mine });
}
$('go').onclick = () => { if (screen === 'lobby' && players.size) startRace(); };
document.querySelector('.results').onclick = () => { if (screen === 'results') toLobby(); };
