// A phone as a game controller: join with a name, then drive with big touch buttons (or by tilting).
'use strict';

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const code = (location.hash.match(/join=([A-Za-z]{4})/) || [])[1];
const cid = localStorage.getItem('party-cid') || (() => { const v = 'p' + Math.random().toString(36).slice(2, 10); localStorage.setItem('party-cid', v); return v; })();
let net = null, me = null, view = 'join';

function show(v) { view = v; document.body.dataset.pad = v; }
show('join');
$('name').value = localStorage.getItem('party-name') || '';
$('room').textContent = code || '????';
$('joinForm').onsubmit = e => {
  e.preventDefault();
  const name = $('name').value.trim() || 'Player';
  localStorage.setItem('party-name', name);
  connect(name);
};

function connect(name) {
  show('connecting');
  $('connMsg').textContent = 'Connecting to room ' + code + '…';
  let opened = false;
  const giveUp = setTimeout(() => { if (!opened) { $('connMsg').textContent = 'Can’t find room ' + code + '. Is the game screen still open? Check the code and try again.'; show('error'); } }, 15000);
  net = Net.join(code, {
    onOpen: () => { opened = true; clearTimeout(giveUp); net.send({ t: 'hello', cid, name }); },
    onData: m => message(m),
    onClose: () => { $('connMsg').textContent = 'Lost the connection to the game.'; show('error'); },
    onError: e => { if (!opened) { clearTimeout(giveUp); $('connMsg').textContent = e && e.type === 'peer-unavailable' ? 'No game with code ' + code + '. Check the code on the screen.' : 'Couldn’t connect (' + (e && e.type || 'network') + '). Try again.'; show('error'); } },
  });
}
$('retry').onclick = () => connect(localStorage.getItem('party-name') || 'Player');

function message(m) {
  if (m.t === 'you') { me = m; document.documentElement.style.setProperty('--me', m.color); $('meName').textContent = m.name; wake(); }
  else if (m.t === 'full') { $('connMsg').textContent = 'This game is full (8 players).'; show('error'); }
  else if (m.t === 'lobby') {
    show('lobby');
    $('lobbyList').innerHTML = m.players.map(p => `<li style="--c:${p.color}"><span class="dot"></span>${esc(p.name)}${p.bot ? ' <i>bot</i>' : ''}</li>`).join('');
  }
  else if (m.t === 'race') { show('race'); $('hud').textContent = 'Get ready…'; }
  else if (m.t === 'hud') {
    if (view === 'results') return;
    if (view !== 'race') show('race');
    $('hud').textContent = m.state === 'countdown' ? 'Get ready…' : m.state === 'done' ? `Finished ${ord(m.pos)}!` : `Lap ${m.lap}/${m.laps} · ${ord(m.pos)} of ${m.n}`;
  }
  else if (m.t === 'buzz') navigator.vibrate && navigator.vibrate(m.ms);
  else if (m.t === 'results') {
    show('results');
    $('place').textContent = m.you >= 0 ? ord(m.you + 1) : '';
    $('placeSub').textContent = m.you === 0 ? 'You won!' : m.you > 0 ? 'place' : '';
  }
}
const ord = n => n + ([, 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] || 'th');

$('start').onclick = () => net.send({ t: 'start' });
$('addBot').onclick = () => net.send({ t: 'bot', add: true });
$('delBot').onclick = () => net.send({ t: 'bot', add: false });
$('again').onclick = () => net.send({ t: 'again' });

// ---------------------------------------------------------------- driving
const held = { left: new Set(), right: new Set(), gas: new Set(), brake: new Set() };
let tilt = false, tiltSteer = 0, sent = '';
for (const k of Object.keys(held)) {
  const el = $(k);
  el.addEventListener('pointerdown', e => { e.preventDefault(); el.setPointerCapture(e.pointerId); held[k].add(e.pointerId); el.classList.add('on'); push(); if (navigator.vibrate) navigator.vibrate(8); });
  const up = e => { held[k].delete(e.pointerId); if (!held[k].size) el.classList.remove('on'); push(); };
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('lostpointercapture', up);
}
function state() {
  const s = tilt ? tiltSteer : (held.right.size ? 1 : 0) - (held.left.size ? 1 : 0);
  return { t: 'input', s: Math.round(s * 20) / 20, g: held.gas.size ? 1 : 0, b: held.brake.size ? 1 : 0 };
}
function push(force) {
  if (!net || view !== 'race') return;
  const st = state(), key = JSON.stringify(st);
  if (key !== sent || force) { sent = key; net.send(st); }
}
setInterval(() => push(true), 300);   // a heartbeat, in case a message went missing

// tilt steering: hold the phone sideways like a wheel
$('tilt').onclick = async () => {
  if (!tilt && typeof DeviceOrientationEvent !== 'undefined' && DeviceOrientationEvent.requestPermission) {
    try { if (await DeviceOrientationEvent.requestPermission() !== 'granted') return; } catch (e) { return; }
  }
  tilt = !tilt;
  document.body.classList.toggle('tilting', tilt);
  $('tilt').textContent = tilt ? 'Tilt: on' : 'Tilt: off';
};
addEventListener('deviceorientation', e => {
  if (!tilt || e.beta == null) return;
  const ang = (screen.orientation && screen.orientation.angle) || window.orientation || 0;
  const raw = ang === 90 ? e.beta : ang === 270 || ang === -90 ? -e.beta : e.gamma;
  tiltSteer = Math.max(-1, Math.min(1, raw / 30));
  push();
});

// keep the screen on while playing
let lock = null;
async function wake() { try { if (!lock && navigator.wakeLock) { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => lock = null); } } catch (e) {} }
document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });
