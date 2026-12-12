'use strict';
// Time: clock, gradual wake-up alarms, timer, stopwatch, fidget.
// Alarms are handed to Android (genie.alarms.set) as a list of upcoming moments; when one is due the
// app is opened over the lock screen and this page does the ringing: a warm light that rises like a
// sunrise, and NRK radio / a tone / the last music app fading in.

const G = window.genie || null;
const $ = s => document.querySelector(s);
const el = (tag, props = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'html') e.innerHTML = v;
    else if (v !== undefined && v !== null && v !== false) e.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null) e.append(k.nodeType ? k : document.createTextNode(k));
  return e;
};
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const pad2 = n => String(n).padStart(2, '0');
const MIN = 60e3, HOUR = 60 * MIN, DAY = 24 * HOUR;

// ------------------------------------------------------------------ state

const DEFAULTS = {
  settings: {
    theme: 'light',             // light: your theme always · sleep: the Night theme from bedtime to wake-up (Sleep tab)
    light: { bg: '#ffffff', fg: '#5c5c5c' },   // Day
    dark: { bg: '#000000', fg: '#8e8e8e' },    // Night: black and a soft grey
    h24: true, seconds: false,
    sleep: { bed: '23:00', wake: '07:00', remind: false, before: 0 },   // the Sleep tab
    timerVolume: .7,
    widget: { pair: null, date: true, next: true, shadow: .5, lineShadow: .7, align: 'center', size: 1, vpos: 0 },   // pair: its own {bg: text, fg: shadow}, or null: the Day theme's
    analog: { pair: null, marks: 'dots', ring: false, date: false, shadow: .5, align: 'center', size: .9, vpos: .5 },   // the analog widget; pair as above
  },
  alarms: [],
  snoozes: [],                  // [{alarm, at}]
  done: [],                     // ids already rung and dismissed (so a late Android call is ignored)
  timer: { dur: 5 * MIN, end: 0, left: 0 },   // end > 0 running; left > 0 paused
  watch: { start: 0, acc: 0, laps: [] },
  spins: 0,
};
let S = load();
function load() {
  try {
    const s = JSON.parse(localStorage.getItem('time.v1') || '{}');
    const d = structuredClone(DEFAULTS);
    return Object.assign(d, s, { settings: Object.assign(d.settings, s.settings || {}, {
      sleep: Object.assign(d.settings.sleep, (s.settings || {}).sleep || {}),
      widget: Object.assign(d.settings.widget, (s.settings || {}).widget || {}),
      analog: Object.assign(d.settings.analog, (s.settings || {}).analog || {}),
      light: Object.assign(d.settings.light, (s.settings || {}).light || {}),
      dark: Object.assign(d.settings.dark, (s.settings || {}).dark || {}),
    }) });
  } catch (e) { return structuredClone(DEFAULTS); }
}
function save() { localStorage.setItem('time.v1', JSON.stringify(S)); pushWidget(); }
// One "starts early" for both became separate leads for the light and the sound.
// Day is the theme, always; Night only by choice or at night (no longer the phone's dark mode).
if (S.settings.theme === 'system') S.settings.theme = 'light';
if (S.settings.theme === 'dark') S.settings.theme = 'sleep';   // Night is only ever the night's, set in Sleep
// Night was a dimmed grey day; it is black and grey now (unless its colours were chosen by hand).
if (['#9a9a9a#000000', '#6e6e6e#000000', '#000000#7a7a7a'].includes(S.settings.dark.bg + S.settings.dark.fg)) S.settings.dark = { bg: '#000000', fg: '#8e8e8e' };
// The Sleep tab owned an alarm; now any alarm may follow the schedule's wake-up (peg).
for (const a of S.alarms) if (a.sleep) {
  delete a.sleep;
  a.peg = { offset: 0 };
  if (a.id === 'sleep') a.id = 'w' + Date.now().toString(36);
  a.days = (S.settings.sleep.days || [1, 2, 3, 4, 5]).slice();
}
delete S.settings.sleep.days;
// Older alarms: one "starts early" (ramp), then a start per track (…Lead); now a soft start per track and an offset.
for (const a of S.alarms) if (a.lightRamp == null) {
  a.lightRamp = a.lightLead ?? a.ramp ?? 0; a.soundRamp = a.soundLead ?? a.ramp ?? 0; a.offset = 0;
  delete a.ramp; delete a.lightLead; delete a.soundLead;
}
// The home-screen clocks are Time's own native code (apps/time/android: ClockWidget, AnalogWidget), reached
// as window.__timeWidget in the installed app. They draw themselves: hand them the colours, theme and format.
const TW = window.__timeWidget ? {
  set: cfg => window.__timeWidget.set(JSON.stringify(cfg)),
  /** The placed clock's size in dp, {w, h}, or null if none is on the home screen. */
  placed: kind => { try { return JSON.parse((kind === 'analog' ? window.__timeWidget.placedAnalog() : window.__timeWidget.placed()) || 'null'); } catch (e) { return null; } },
} : null;
let widgetSent = '';
function pushWidget() {
  if (!TW) return;
  const s = S.settings;
  const w = s.widget;
  const cfg = { light: s.light, dark: s.dark, theme: s.theme === 'sleep' ? 'schedule' : s.theme,
    schedule: { dark: s.sleep.bed, light: s.sleep.wake }, h24: s.h24,
    // the text in the pair's light colour (bg), the shadow in its dark one (fg); the Day theme's unless it has its own
    date: w.date, size: w.size, vpos: w.vpos || 0, lineShadow: w.lineShadow, color: (w.pair || s.light).bg, shadowColor: (w.pair || s.light).fg, shadow: w.shadow, align: w.align, open: '#alarm',
    // the widget shows the first of these still to come (it redraws itself each minute)
    next: w.next ? upcoming(14).slice(0, 40).map(u => ({ at: u.wake, text: alarmLine(u.wake) })) : [] };
  const an = s.analog, ap = an.pair || w.pair || s.light;   // the analog clock: its own colours, else the digital one's
  cfg.analog = { color: ap.bg, shadowColor: ap.fg, shadow: an.shadow, size: an.size, vpos: an.vpos, align: an.align,
    marks: an.marks, ring: an.ring, date: an.date, open: '#alarm' };
  const json = JSON.stringify(cfg);
  if (json !== widgetSent) { widgetSent = json; TW.set(cfg); }
}
// The first colours were too dim: move anyone still on them to the brighter ones.
if (S.settings.light.bg + S.settings.light.fg === '#ffffff#8a8a8a') S.settings.light = { bg: '#ffffff', fg: '#5c5c5c' };
if (['#4d4d4d#000000', '#6e6e6e#000000'].includes(S.settings.dark.bg + S.settings.dark.fg) && !localStorage.getItem('time.dark2')) {
  S.settings.dark = { bg: '#9a9a9a', fg: '#000000' };
  localStorage.setItem('time.dark2', '1');
}

// ------------------------------------------------------------------ time formatting

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const ORDER = [1, 2, 3, 4, 5, 6, 0];   // Monday first
const hm = s => s.split(':').map(Number);
function fmtTime(d, secs) {
  let h = d.getHours(), suf = '';
  if (!S.settings.h24) { suf = h < 12 ? ' am' : ' pm'; h = h % 12 || 12; }
  return (S.settings.h24 ? pad2(h) : h) + ':' + pad2(d.getMinutes()) + (secs ? ':' + pad2(d.getSeconds()) : '') + suf;
}
const fmtHM = s => { const [h, m] = hm(s); const d = new Date(); d.setHours(h, m, 0, 0); return fmtTime(d); };
function fmtDur(ms, cs) {
  ms = Math.max(0, ms);
  const t = cs ? Math.floor(ms / 10) : Math.ceil(ms / 1000);
  const total = cs ? Math.floor(t / 100) : t;
  const d = Math.floor(total / 86400), h = Math.floor(total / 3600) % 24, m = Math.floor(total / 60) % 60, s = total % 60;
  const base = d ? d + ' d ' + pad2(h) + ':' + pad2(m) + ':' + pad2(s)
    : h ? h + ':' + pad2(m) + ':' + pad2(s) : (cs ? m : pad2(m)) + ':' + pad2(s);
  return cs ? base + '.' + pad2(t % 100) : base;
}
function fmtIn(ms) {
  const m = Math.round(ms / MIN), h = Math.floor(m / 60);
  if (m < 1) return 'in less than a minute';
  return 'in ' + (h ? h + ' h ' : '') + (m % 60 ? m % 60 + ' min' : '');
}

// ------------------------------------------------------------------ theme and colours

const PRESETS = {
  light: [['#ffffff', '#5c5c5c'], ['#f4f1ea', '#5e5446'], ['#eef1ee', '#465448'], ['#eef1f5', '#46526a'], ['#fbefe9', '#7a4a38'], ['#ffffff', '#111111']],
  dark: [['#000000', '#8e8e8e'], ['#000000', '#6e6e6e'], ['#000000', '#b0b0b0'], ['#000000', '#a0583a'], ['#0d1118', '#8f9cb3'], ['#000000', '#d0d0d0']],
};
function inSleep(now = new Date()) {
  const [bh, bm] = hm(S.settings.sleep.bed), [wh, wm] = hm(S.settings.sleep.wake);
  const t = now.getHours() * 60 + now.getMinutes(), b = bh * 60 + bm, w = wh * 60 + wm;
  return b < w ? t >= b && t < w : t >= b || t < w;
}
let previewMode = null;   // while editing a theme's colours, show that theme
function isDark() {
  if (previewMode) return previewMode === 'dark';
  const t = S.settings.theme;
  return t === 'dark' || (t === 'sleep' && inSleep());
}
function applyTheme() {
  const dark = isDark(), c = S.settings[dark ? 'dark' : 'light'];
  const r = document.documentElement;
  r.classList.toggle('dark', dark);
  r.style.setProperty('--bg', c.bg);
  r.style.setProperty('--fg', c.fg);
}
// The status and navigation bars follow the page by themselves (the shell reads its edges as they fade).

// ------------------------------------------------------------------ alarms → Android

// Every alarm is a wake time; with a gradual start it begins `ramp` minutes earlier.
function occurrences(a, now, horizon) {
  const out = [], [h, m] = hm(a.time);
  for (let i = 0; i <= horizon; i++) {
    const d = new Date(now); d.setDate(d.getDate() + i); d.setHours(h, m, 0, 0);
    if (a.days.length && !a.days.includes(d.getDay())) continue;
    const wake = d.getTime();
    if (wake <= now) continue;
    out.push(wake);
    if (!a.days.length) break;
  }
  return out;
}
const alarmId = (a, wake) => 'a:' + a.id + ':' + wake;
// A wake-up, in minutes before the alarm time: the light and the sound each rise in a straight line
// over their soft start (…Ramp) to full. With both on, the offset moves them apart: positive, the
// light is full that many minutes before the sound (which is full at the alarm time); negative,
// the sound first. With one track, it is full at the alarm time.
function plan(a) {
  const both = a.light && a.sound !== 'none', o = both ? a.offset || 0 : 0;
  const lEnd = Math.max(0, o), sEnd = Math.max(0, -o);
  const fade = v => clamp(v || 0, 0, FADE_MAX);
  return { light: { from: lEnd + fade(a.lightRamp), to: lEnd }, sound: { from: sEnd + fade(a.soundRamp), to: sEnd } };
}
const HOLD = 3;   // minutes an alarm stays at full light and sound before it stops by itself
const FADE_MAX = 5;   // minutes: the longest fade of the light or the sound (set to the second)
const fadeLen = (a, kind) => { const t = plan(a)[kind]; return t.from - t.to; };
/** A length in minutes as m:ss. */
const mmss = m => { const s = Math.round(m * 60); return Math.floor(s / 60) + ':' + pad2(s % 60); };
/** How many minutes before the alarm time a wake-up begins: whichever track starts first. */
const lead = a => { const p = plan(a); return Math.max(a.light ? p.light.from : 0, a.sound !== 'none' ? p.sound.from : 0); };
function schedule(now = Date.now()) {
  const list = [];
  for (const a of S.alarms) {
    if (!a.on) continue;
    for (const wake of occurrences(a, now, 60)) {
      const id = alarmId(a, wake);
      if (S.done.includes(id)) continue;
      list.push({ id, at: Math.max(wake - lead(a) * MIN, now + 2000), label: a.label || 'Alarm ' + fmtHM(a.time) });
    }
  }
  for (const s of S.snoozes) if (s.at > now - MIN) list.push({ id: 's:' + s.alarm + ':' + s.at, at: s.at, label: 'Snoozed alarm' });
  if (S.timer.end) list.push({ id: 't:' + S.timer.end, at: S.timer.end, label: 'Timer' });
  const sl = S.settings.sleep;
  if (sl.remind) {
    const [h, m] = hm(sl.bed);
    for (let i = 0; i <= 60; i++) {
      const d = new Date(now); d.setDate(d.getDate() + i); d.setHours(h, m, 0, 0);
      const at = d.getTime() - sl.before * MIN;
      if (at > now) list.push({ id: 'b:' + at, at, kind: 'notify', label: 'Bedtime', text: bedText(d.getTime()) });
    }
  }
  return list.sort((x, y) => x.at - y.at);
}
function bedText(bed) {
  const n = nextAlarm(bed);
  return n ? 'Alarm at ' + fmtTime(new Date(n.wake)) + '. Time to wind down.' : 'Time to wind down. Wake at ' + fmtHM(S.settings.sleep.wake) + '.';
}
/** Every coming alarm (that is on and not dismissed) within `days`, soonest first: [{a, wake}]. */
function upcoming(days, from = Date.now()) {
  const out = [];
  for (const a of S.alarms) if (a.on) for (const wake of occurrences(a, from, days))
    if (!S.done.includes(alarmId(a, wake))) out.push({ a, wake });
  return out.sort((x, y) => x.wake - y.wake);
}
const alarmLine = wake => 'Alarm ' + DAYS[new Date(wake).getDay()].toLowerCase() + ' ' + fmtTime(new Date(wake));
function nextAlarm(from = Date.now()) {
  let best = null;
  for (const a of S.alarms) if (a.on) for (const wake of occurrences(a, from, 8)) {
    if (!S.done.includes(alarmId(a, wake)) && (!best || wake < best.wake)) best = { a, wake };
  }
  return best;
}
let syncedJson = '';
function sync() {
  const now = Date.now();
  S.done = S.done.filter(id => +id.split(':').pop() > now - 2 * DAY);
  S.snoozes = S.snoozes.filter(s => s.at > now - HOUR);
  save();
  if (!G) return;
  const list = schedule(now), json = JSON.stringify(list);
  if (json !== syncedJson) { G.alarms.set(list); syncedJson = json; }
}

// ------------------------------------------------------------------ navigation

let view = '';
function show(v) {
  if (view === v) return;
  view = v;
  document.querySelectorAll('.view').forEach(e => e.classList.toggle('on', e.id === 'v-' + v));
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.v === v));
  localStorage.setItem('time.view', v);
  history.replaceState(null, '', '#' + v);   // so a widget tap's #alarm is a change, and opens alarms
  render();
}
document.querySelectorAll('#tabs button').forEach(b => b.onclick = () => show(b.dataset.v));
const VIEWS = ['alarm', 'sleep', 'timer', 'watch', 'fidget'];
const fromHash = () => { const v = location.hash.slice(1); return VIEWS.includes(v) ? v : null; };
addEventListener('hashchange', () => { const v = fromHash(); if (v) { if (!$('#sheet').hidden) closeSheet(); show(v); } });

function render() {
  if (view === 'alarm') renderAlarms();
  if (view === 'sleep') renderSleep();
  if (view === 'timer') renderTimer(true);
  if (view === 'watch') renderWatch(true);
  if (view === 'fidget') renderSpins();
}

// ------------------------------------------------------------------ alarm list and editor

// Birds, waves, chimes and the tone are made here, from nothing (no files, they work offline).
const SOUNDS = [
  ['nrk', 'NRK radio'], ['birds', 'Birds'], ['waves', 'Waves'], ['chimes', 'Chimes'], ['tone', 'Soft tone'],
  ['file', 'Your song'], ['media', 'Music app'], ['url', 'Stream URL'], ['none', 'Light only'],
];
const MADE = ['birds', 'waves', 'chimes', 'tone'];
const CHANNELS = [
  ['p1', 'P1'], ['p2', 'P2'], ['p3', 'P3'], ['mp3', 'mP3'], ['p13', 'P13'], ['klassisk', 'Klassisk'],
  ['jazz', 'Jazz'], ['alltid_nyheter', 'Alltid Nyheter'], ['folkemusikk', 'Folkemusikk'],
];
const soundName = a => a.sound === 'nrk' ? 'NRK ' + (CHANNELS.find(c => c[0] === a.channel) || ['', a.channel])[1]
  : (SOUNDS.find(s => s[0] === a.sound) || ['', ''])[1];
function daysText(days) {
  if (!days.length) return 'Once';
  if (days.length === 7) return 'Every day';
  const k = [...days].sort().join('');
  if (k === '12345') return 'Weekdays';
  if (k === '06') return 'Weekends';
  return ORDER.filter(d => days.includes(d)).map(d => DAYS[d]).join(' ');
}
// The next alarm, in words: how long until it, and when. Hold it for the fidget spinner.
function renderHead() {
  const n = nextAlarm();
  $('#a-in').textContent = n ? fmtIn(n.wake - Date.now()) : S.alarms.length ? 'No alarm on' : 'No alarms yet';
  $('#a-when').textContent = n ? new Date(n.wake).toLocaleDateString(undefined, { weekday: 'long' }) + ' ' + fmtTime(new Date(n.wake))
    + (n.a.label ? ' · ' + n.a.label : '') : '';
}
{
  let hold = 0;
  const head = $('#a-head');
  head.addEventListener('pointerdown', () => { hold = setTimeout(() => { hold = 0; show('fidget'); if (G) G.device.vibrate(10); }, 600); });
  for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) head.addEventListener(ev, () => clearTimeout(hold));
  head.addEventListener('contextmenu', e => e.preventDefault());
}
function renderAlarms() {
  renderHead();
  const box = $('#alarms');
  box.replaceChildren();
  if (!S.alarms.length) box.append(el('div', { class: 'empty' }, 'No alarms'));
  const sorted = [...S.alarms].sort((x, y) => x.time.localeCompare(y.time));
  for (const a of sorted) {
    const meta = [a.label, daysText(a.days), a.peg ? 'follows sleep' : ''].filter(Boolean).join(' · ');
    const info = el('button', { class: 'info', style: 'text-align:left', onclick: () => { if (!held) editAlarm(a); } },
      el('div', { class: 't' }, fmtHM(a.time)), el('div', { class: 'meta' }, meta));
    // a long press renames it, right there in the list
    let held = false, hold = 0, x0 = 0, y0 = 0;
    const cancel = () => clearTimeout(hold);
    info.addEventListener('pointerdown', e => {
      held = false; x0 = e.clientX; y0 = e.clientY;
      hold = setTimeout(() => { held = true; if (G) G.device.vibrate(10); rename(a, info); }, 550);
    });
    info.addEventListener('pointermove', e => { if (Math.abs(e.clientX - x0) + Math.abs(e.clientY - y0) > 10) cancel(); });
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) info.addEventListener(ev, cancel);
    info.addEventListener('contextmenu', e => e.preventDefault());
    box.append(el('div', { class: 'alarm' + (a.on ? '' : ' off') }, info,
      switchEl(a.on, e => {
        const b = e.currentTarget; a.on = !a.on; b.classList.toggle('on', a.on);
        setTimeout(() => { sync(); renderAlarms(); if (a.on) toast(a); }, 220);   // let it slide first
      })));
  }
  renderAccess();
}
// Rename an alarm in the list: its line under the time becomes a text field. Enter or leaving it
// saves; empty removes the label.
function rename(a, info) {
  const input = el('input', { type: 'text', class: 'rename', placeholder: 'Label', value: a.label || '', enterkeyhint: 'done' });
  const box = el('div', { class: 'info' }, el('div', { class: 't' }, fmtHM(a.time)), input);
  let done = false;
  const finish = () => { if (done) return; done = true; a.label = input.value.trim(); sync(); renderAlarms(); };
  input.onkeydown = e => { if (e.key === 'Enter') input.blur(); if (e.key === 'Escape') { input.value = a.label || ''; input.blur(); } };
  input.onblur = finish;
  info.replaceWith(box);
  input.focus(); input.select();
  if (G) G.screen.showKeyboard();
}
function toast(a) {
  const n = occurrences(a, Date.now(), 8)[0];
  if (n) flash('Alarm ' + fmtIn(n - Date.now()));
}
let flashTimer;
function flash(text) {
  let f = $('#flash');
  if (!f) { f = el('div', { id: 'flash', style: 'position:fixed;left:50%;bottom:90px;transform:translateX(-50%);background:var(--fg);color:var(--bg);padding:10px 18px;border-radius:20px;font-size:15px;z-index:30;transition:opacity .4s;pointer-events:none;white-space:nowrap' }); document.body.append(f); }
  f.textContent = text; f.style.opacity = 1;
  clearTimeout(flashTimer); flashTimer = setTimeout(() => f.style.opacity = 0, 2200);
}
// Alarms and timers ring through a full-screen notification, which Android only shows with these allowed.
// Shown under the alarms and under the timer (a timer alone needs them just as much).
function renderAccess() {
  const boxes = [$('#access'), $('#t-access')];
  for (const b of boxes) b.replaceChildren();
  if (!G || !S.alarms.some(a => a.on) && !S.settings.sleep.remind && !S.timer.end) return;
  const acc = G.alarms.access();
  const why = { notifications: 'Allow notifications, or alarms and timers cannot ring', fullScreen: 'Allow full-screen alarms, so they open over the lock screen', exact: 'Allow alarms and reminders' };
  for (const b of boxes)
    for (const k of Object.keys(why)) if (acc[k] === false) b.append(el('button', { onclick: () => G.alarms.fix(k) }, why[k] + ' →'));
  if (S.alarms.some(a => a.on && (a.sound === 'nrk' || a.sound === 'url')) && !netOk()) boxes[0].append(netButton().firstChild);
}
// Starting a timer: ask for notifications right away (Android shows its prompt once), then show what else is missing.
function timerAccess() {
  if (G && G.alarms.access().notifications === false) G.alarms.fix('notifications');
  renderAccess();
}
$('#add-alarm').onclick = () => {
  const last = S.alarms[S.alarms.length - 1];
  editAlarm(null, last ? { ...last, id: undefined, label: '' } : null);
};

function newAlarm(base) {
  return Object.assign({ id: Date.now().toString(36), time: S.settings.sleep.wake, days: [1, 2, 3, 4, 5], on: true, label: '',
    lightRamp: 5, soundRamp: 3, offset: 0, sound: netOk() ? 'nrk' : 'birds', channel: 'p1', url: '', file: '', light: true, volume: .6, snooze: 9 },
    base || {}, { id: Date.now().toString(36), on: true });
}

// Sheets (editor, settings, pages inside them) slide up from the bottom. Pull one down by its handle,
// or from its top when it is scrolled up, to close it; Android's Back closes it too.
function sheet(build) {
  const s = $('#sheet'), inner = $('#sheet-in');
  inner.replaceChildren(el('div', { class: 'grab', 'aria-hidden': 'true' }));
  build(inner);
  inner.style.transform = '';
  if (s.hidden) history.pushState({ sheet: 1 }, '', location.hash);
  s.hidden = false;
  inner.scrollTop = 0;
}
// then: what to do after closing (e.g. switch tab), run once the history step back is done.
let afterBack = null;
function closeSheet(then) {
  if ($('#sheet').hidden) { if (typeof then === 'function') then(); return; }
  $('#sheet').hidden = true; stopPreview(); stopListening(); previewMode = null; applyTheme(); render();
  if (history.state && history.state.sheet) { afterBack = typeof then === 'function' ? then : null; history.back(); }
  else if (typeof then === 'function') then();
}
addEventListener('popstate', () => {
  if (!$('#sheet').hidden) closeSheet();
  else if (afterBack) { const f = afterBack; afterBack = null; f(); }
});
{
  const inner = $('#sheet-in');
  let y0 = null, dy = 0, t0 = 0;
  inner.addEventListener('touchstart', e => {
    const onHandle = e.target.classList.contains('grab') || e.touches[0].clientY - inner.getBoundingClientRect().top < 40;
    if (inner.scrollTop > 0 && !onHandle) { y0 = null; return; }
    if (e.target.closest('input[type=range], .gr-plot')) { y0 = null; return; }   // sliders and graphs drag sideways
    y0 = e.touches[0].clientY; dy = 0; t0 = Date.now();
  }, { passive: true });
  inner.addEventListener('touchmove', e => {
    if (y0 == null) return;
    dy = e.touches[0].clientY - y0;
    if (dy > 0 && inner.scrollTop <= 0) {
      e.preventDefault();
      inner.style.transition = 'none';
      inner.style.transform = `translateY(${dy}px)`;
    } else if (dy < 0) { y0 = null; inner.style.transform = ''; }
  }, { passive: false });
  inner.addEventListener('touchend', () => {
    if (y0 == null) return;
    y0 = null;
    inner.style.transition = 'transform .2s ease-out';
    const fast = dy > 60 && Date.now() - t0 < 250;
    if (dy > inner.offsetHeight * .25 || fast) { inner.style.transform = `translateY(${inner.offsetHeight}px)`; setTimeout(closeSheet, 180); }
    else inner.style.transform = '';
  });
}
$('#sheet').addEventListener('click', e => { if (e.target.id === 'sheet') closeSheet(); });

function seg(options, value, onpick) {
  const box = el('div', { class: 'seg' });
  const draw = v => box.replaceChildren(...options.map(([k, label]) =>
    el('button', { class: k === v ? 'on' : '', onclick: () => { onpick(k); draw(k); } }, label)));
  draw(value);
  return box;
}
function field(label, control, hint) {
  return el('div', { class: 'field' }, el('span', {}, label, hint ? el('small', {}, hint) : null), control);
}
// On/off: a thin line with a ball, solid at the right when on, hollow at the left when off.
function switchEl(on, onclick) {
  return el('button', { class: 'switch' + (on ? ' on' : ''), type: 'button', role: 'switch', 'aria-checked': String(on), onclick }, el('i'));
}
function toggleBtn(on, set) {
  const b = switchEl(on, e => { e.preventDefault(); on = !on; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); set(on); });
  return b;
}

// A number picker: − value +, hold to repeat. show(v) gives the value's text (and a line under it).
function stepper(label, value, min, max, step, show, onchange) {
  const val = el('div', { class: 'st-val' }), sub = el('div', { class: 'st-sub' });
  const draw = () => { const [t, u] = [].concat(show(value)); val.textContent = t; sub.textContent = u || ''; };
  const by = d => { const v = clamp(value + d, min, max); if (v !== value) { value = v; draw(); onchange(v); } };
  const btn = (txt, d, name) => {
    const b = el('button', { type: 'button', 'aria-label': name }, txt);
    let t1 = 0, t2 = 0;
    const end = () => { clearTimeout(t1); clearInterval(t2); };
    b.addEventListener('pointerdown', () => { by(d); t1 = setTimeout(() => { t2 = setInterval(() => by(d), 90); }, 420); });
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(ev, end);
    return b;
  };
  draw();
  return el('div', { class: 'stepper' }, el('div', { class: 'st-label' }, label),
    el('div', { class: 'st-row' }, btn('−', -step, 'Less'), el('div', { class: 'st-mid' }, val, sub), btn('+', step, 'More')));
}
const VOLUMES = [[.3, 'Quiet'], [.5, 'Soft'], [.7, 'Loud'], [1, 'Full']];
const nearest = v => VOLUMES.reduce((a, b) => Math.abs(b[0] - v) < Math.abs(a[0] - v) ? b : a)[0];

// A line that opens to show more (one quiet line instead of a wall of options).
function fold(title, summary, build, open = false, onclose = null) {
  const wrap = el('div', { class: 'fold' + (open ? ' open' : '') });
  const sum = el('span', { class: 'fold-sum' });
  const head = el('button', { class: 'fold-head', type: 'button' }, el('span', {}, title), sum);
  const body = el('div', { class: 'fold-body' });
  const refresh = () => { sum.textContent = wrap.classList.contains('open') ? '–' : summary(); };
  head.onclick = () => {
    const opening = !wrap.classList.contains('open');
    if (opening && (!body.childElementCount || wrap.rebuild)) build(body, refresh);
    wrap.parentElement.querySelectorAll(':scope > .fold.open').forEach(f => { if (f !== wrap) f.querySelector('.fold-head').click(); });
    wrap.classList.toggle('open', opening);
    if (!opening && onclose) onclose();
    refresh();
  };
  if (open) build(body, refresh);
  refresh();
  wrap.append(head, body);
  wrap.refresh = refresh;
  if (onclose) wrap.rebuild = true;   // e.g. colours: start again from the theme on screen
  return wrap;
}

// Time works without the network; only radio needs it. GrapheneOS lets the owner refuse Network
// for an app, so ask here, when radio is picked, rather than up front.
const netOk = () => !G || G.app.networkAllowed();
const netButton = () => el('div', { class: 'warn' }, el('button', { onclick: () => G.app.openSettings() },
  'Radio needs network access. Allow it in Time’s settings →'));

function wakeSummary(a) {
  const parts = [];
  const p = plan(a);
  if (a.light) parts.push(p.light.from ? 'light from ' + p.light.from + ' min before' : 'light');
  if (a.sound !== 'none') parts.push(soundName(a) + (p.sound.from ? ' from ' + p.sound.from + ' min before' : ''));
  return parts.join(' · ');
}

// A slider with its label and value on one line above it.
function slider(label, min, max, step, value, show, onchange) {
  const out = el('span', { class: 'rv' }, show(value));
  const r = el('input', { type: 'range', min, max, step, value });
  r.oninput = () => { out.textContent = show(+r.value); onchange(+r.value); };
  return el('label', { class: 'range' }, el('span', { class: 'rl' }, label, out), r);
}
const minsBefore = m => m ? m + ' min before' : 'at the wake-up time';

let listening = null;   // the melody being listened to
function stopListening() { if (listening) { listening(); listening = null; } }
function listen(a) {
  stopListening();
  if (a.sound === 'none' || a.sound === 'media') return;
  listening = startSound(a, () => 1);
  setLevel(a.volume);
  setTimeout(() => { if (listening) setLevel(a.volume); }, 300);
}

// Melodies, grouped as on the melody page. A radio channel is a melody of its own.
const MELODIES = [
  ['On the phone, no internet needed', [['birds', 'Birds'], ['waves', 'Waves'], ['chimes', 'Chimes'], ['tone', 'Soft tone']]],
  ['NRK radio', CHANNELS.map(([k, name]) => ['nrk:' + k, 'NRK ' + name])],
  ['Your music', [['file', 'Your song'], ['media', 'Music app'], ['url', 'Stream URL']]],
];
const melodyKey = a => a.sound === 'nrk' ? 'nrk:' + a.channel : a.sound;
const melodyName = a => a.sound === 'file' && a.fileName ? a.fileName.replace(/\.[^.]+$/, '')
  : (MELODIES.flatMap(g => g[1]).find(m => m[0] === melodyKey(a)) || ['', soundName(a)])[1];

// The alarm editor: when (the time, set or following the sleep schedule's wake-up, and the days),
// then one line each for the light, the sound, the fade-in and the snooze. The melody (with its
// volume) and the fade-in (graphs, offset, Try) have pages of their own. Labels are not here:
// a long press on an alarm in the list renames it.
// `draft` carries unsaved changes between the editor and its pages.
function editAlarm(orig, base, draft, page) {
  const a = draft || (orig ? structuredClone(orig) : newAlarm(base));
  if (a.sound !== 'none') a.melody = a.sound;
  if (page === 'timing') return fadePage(orig, base, a);
  sheet(box => {
    // the time: typed, or the sleep schedule's wake-up plus an offset
    const time = el('input', { type: 'time', class: 'time-in', value: a.time });
    time.oninput = time.onchange = () => { if (time.value) a.time = time.value; };
    const pegShow = el('div', { class: 'time-in peg-time' });
    const timeBox = el('div', { class: 'time-box' }), pegBox = el('div', { class: 'peg-line' });
    const showPeg = () => { a.time = pegTime(a.peg.offset || 0); pegShow.textContent = fmtHM(a.time); };
    const drawWhen = () => {
      if (a.peg) showPeg(); else time.value = a.time;
      timeBox.replaceChildren(a.peg ? pegShow : time);
      pegBox.replaceChildren(...(a.peg ? [
        el('span', {}, 'Wake-up ' + fmtHM(S.settings.sleep.wake)),
        mini(a.peg.offset || 0, -60, 60, 5, o => !o ? 'on time' : Math.abs(o) + ' min ' + (o < 0 ? 'before' : 'after'),
          v => { a.peg.offset = v; showPeg(); }),
      ] : []));
    };
    const follow = el('div', { class: 'opt follow' }, el('span', { class: 'opt-main' }, 'Follow sleep schedule'),
      toggleBtn(!!a.peg, v => { a.peg = v ? { offset: 0 } : null; drawWhen(); }));
    drawWhen();

    const days = el('div', { class: 'days' });
    const drawDays = () => days.replaceChildren(...ORDER.map(d => el('button', { class: a.days.includes(d) ? 'on' : '', onclick: () => {
      a.days = a.days.includes(d) ? a.days.filter(x => x !== d) : [...a.days, d]; drawDays();
    } }, DAYS[d][0])));
    drawDays();

    // the wake-up, one line each
    const soundVal = el('span', { class: 'row-val' }), fadeVal = el('span', { class: 'row-val' });
    const draw = () => {
      soundVal.textContent = (a.sound === 'none' ? 'off' : melodyName(a)) + ' ›';
      fadeVal.textContent = fadeText(a) + ' ›';
    };
    // snooze: a switch, and while on, its length (kept while off, for next time)
    const snoozeBox = el('span');
    if (a.snooze) a.snoozeLen = a.snooze;
    const drawSnooze = () => snoozeBox.replaceChildren(a.snooze ? mini(a.snooze, 1, 30, 1, v => v + ' min', v => a.snooze = a.snoozeLen = v) : '');
    const opt = (label, val, onclick, control) => el('div', { class: 'opt' },
      onclick ? el('button', { class: 'opt-main', type: 'button', onclick }, el('span', {}, label), val || '')
              : el('span', { class: 'opt-main' }, label, val || ''),
      control || '');
    const lines = el('div', { class: 'opts' },
      opt('Light', null, null, toggleBtn(a.light, v => { a.light = v; draw(); })),
      opt('Sound', soundVal, () => { stopListening(); melodyPage(orig, base, a); },
        toggleBtn(a.sound !== 'none', v => { a.sound = v ? a.melody || 'birds' : 'none'; draw(); })),
      opt('Fade in', fadeVal, () => { stopListening(); editAlarm(orig, base, a, 'timing'); }),
      opt('Snooze', snoozeBox, null, toggleBtn(a.snooze > 0, v => { a.snooze = v ? a.snoozeLen || 9 : 0; drawSnooze(); })));
    draw();
    drawSnooze();

    box.append(timeBox, follow, pegBox, days, lines,
      el('div', { class: 'btns' },
        orig ? el('button', { class: 'pill', onclick: () => { S.alarms = S.alarms.filter(x => x.id !== orig.id); sync(); closeSheet(); } }, 'Delete') : null,
        el('button', { class: 'pill', onclick: closeSheet }, 'Cancel'),
        el('button', { class: 'pill main', onclick: () => {
          stopListening();
          delete a.melody;
          if (a.peg) a.time = pegTime(a.peg.offset || 0);
          a.on = true;
          if (orig) Object.assign(orig, a); else S.alarms.push(a);
          sync(); closeSheet(); toast(a);
        } }, 'Save')));
  });
}

// A small inline number picker for a line: − value +, hold to repeat.
function mini(value, min, max, step, show, onchange) {
  const val = el('span', { class: 'mini-val' });
  const draw = () => val.textContent = show(value);
  const by = d => { const v = clamp(value + d, min, max); if (v !== value) { value = v; draw(); onchange(v); } };
  const btn = (txt, d, name) => {
    const b = el('button', { type: 'button', 'aria-label': name }, txt);
    let t1 = 0, t2 = 0;
    const end = () => { clearTimeout(t1); clearInterval(t2); };
    b.addEventListener('pointerdown', () => { by(d); t1 = setTimeout(() => { t2 = setInterval(() => by(d), 110); }, 420); });
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(ev, end);
    return b;
  };
  draw();
  return el('span', { class: 'mini' }, btn('−', -step, 'Less'), val, btn('+', step, 'More'));
}

/** The fade-in in a few words: one length when light and sound fade alike, else each. */
function fadeText(a) {
  const len = m => !m ? 'straight on' : m % 1 ? mmss(m) : m + ' min';
  const l = a.light ? fadeLen(a, 'light') : null, s = a.sound !== 'none' ? fadeLen(a, 'sound') : null;
  if (l === null && s === null) return 'nothing on';
  if (l === null || s === null || l === s) return len(l ?? s) + (a.light && a.sound !== 'none' && a.offset ? ', offset' : '');
  return 'light ' + mmss(l) + ', sound ' + mmss(s);
}

// The fade-in page: the wake-up as two straight-line graphs on one
// time axis, light over sound: each rises from its start node to full and stays full; the alarm time
// is the right edge. Drag a start node (or tap the plot) to set that track's fade. With both on,
// the offset moves which is full first. Try plays the whole wake-up in real time.
function fadePage(orig, base, a) {
  // the clock time some minutes before the alarm
  const at = mins => { const [wh, wm] = hm(a.time), d = new Date(); d.setHours(wh, wm, 0, 0); d.setTime(d - Math.round(mins * 60) * 1000); return fmtTime(d, d.getSeconds()); };
  let axisSpan = FADE_MAX;   // minutes shown, left edge to the alarm time; only changes with the offset, never mid-drag
  const x = mins => (1 - mins / axisSpan) * 100;
  const isOn = kind => kind === 'light' ? a.light : a.sound !== 'none';
  function graph(kind, name) {
    const val = el('span', { class: 'gr-val' }), plot = el('div', { class: 'gr-plot' });
    const row = el('div', { class: 'gr ' + kind }, el('div', { class: 'gr-head' }, el('span', { class: 'gr-name' }, name), val), plot);
    const update = () => {
      const on = isOn(kind), t = plan(a)[kind], ramp = t.from - t.to;
      row.classList.toggle('off', !on);
      val.textContent = on ? (ramp ? mmss(ramp) + ' fade · from ' + at(t.from) : 'straight on at ' + at(t.to)) : 'off';
      plot.innerHTML = `<svg viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true">
        <line x1="0" y1="36" x2="100" y2="36" class="base"/>${on ? `
        <polygon points="${x(t.from)},36 ${x(t.to)},4 100,4 100,36" class="area"/>
        <polyline points="0,36 ${x(t.from)},36 ${x(t.to)},4 100,4" class="line"/>` : ''}</svg>`
        + (on ? `<span class="node" style="left:${x(t.from)}%"></span><span class="node full" style="left:${x(t.to)}%"></span>` : '');
    };
    // drag (or tap) anywhere on the plot: the start node follows, in whole seconds, up to FADE_MAX
    const set = e => {
      if (!isOn(kind)) return;
      const b = plot.getBoundingClientRect(), f = clamp((e.clientX - b.left) / b.width, 0, 1);
      const v = clamp(Math.round(((1 - f) * axisSpan - plan(a)[kind].to) * 60), 0, FADE_MAX * 60) / 60;
      if (kind === 'light') a.lightRamp = v; else a.soundRamp = v;
      drawGraphs();
    };
    plot.addEventListener('pointerdown', e => { if (!isOn(kind)) return; plot.setPointerCapture(e.pointerId); set(e); plot.onpointermove = set; });
    plot.addEventListener('pointerup', () => plot.onpointermove = null);
    plot.addEventListener('pointercancel', () => plot.onpointermove = null);
    return { row, update };
  }
  const graphs = [graph('light', 'Light'), graph('sound', 'Sound')];
  const axis = el('div', { class: 'gr-axis' });
  const offsetBox = el('div');
  if (a.light && a.sound !== 'none') offsetBox.append(stepper('Offset', a.offset || 0, -30, 30, 1,
    o => [!o ? '0 min' : (o > 0 ? '+' : '−') + Math.abs(o) + ' min', !o ? 'together' : o > 0 ? 'light first' : 'sound first'], v => {
      a.offset = v;
      axisSpan = FADE_MAX + Math.abs(v);
      drawGraphs();
    }));
  const tryBtn = el('button', { class: 'pill try', onclick: () => preview(a) });
  function drawGraphs() {
    graphs.forEach(g => g.update());
    const m = lead(a);
    const sec = Math.round(m * 60 % 60), len = (m < 60 ? Math.floor(m) + ' min' : fmtLen(Math.floor(m))) + (sec ? ' ' + sec + ' s' : '');
    tryBtn.textContent = m ? 'Try the whole wake-up · ' + len : 'Try the alarm';
    axis.replaceChildren(el('span', {}, at(axisSpan)), el('span', { class: 'gr-alarm' }, at(0)));
  }
  axisSpan = FADE_MAX + Math.abs(a.light && a.sound !== 'none' ? a.offset || 0 : 0);
  drawGraphs();
  sheet(box => {
    const back = () => editAlarm(orig, base, a);
    box.append(
      el('button', { class: 'back', onclick: back }, '‹ Fade in'),
      el('p', { class: 'hint' }, 'Drag a graph to set how long the light or the sound fades in, up to 5 minutes.'
        + (offsetBox.childElementCount ? ' The offset sets which is full first.' : '')),
      el('div', { class: 'wake' }, ...graphs.map(g => g.row), axis),
      el('div', { class: 'steppers one' }, offsetBox),
      tryBtn,
      el('div', { class: 'btns' }, el('button', { class: 'pill main', onclick: back }, 'Done')));
  });
}

// The melody page: every sound in one list, grouped. Tapping one picks it and plays it.
function melodyPage(orig, base, a) {
  sheet(box => {
    const list = el('div');
    const pick = key => {
      const [snd, ch] = key.split(':');
      a.sound = a.melody = snd;
      if (ch) a.channel = ch;
      draw();
      if (snd === 'file' && !a.fileName) return chooseSong();
      listen(a);
    };
    const songInput = el('input', { type: 'file', accept: 'audio/*', hidden: true });
    const chooseSong = () => songInput.click();
    songInput.onchange = async () => {
      const f = songInput.files[0];
      if (!f) return;
      await songs.put(a.id, f);
      a.fileName = f.name; a.sound = a.melody = 'file';
      draw(); listen(a);
    };
    function draw() {
      const cur = melodyKey(a);
      list.replaceChildren(...MELODIES.map(([group, items]) => el('div', { class: 'mel-group' },
        el('div', { class: 'sec-title' }, group),
        ...items.map(([k, name]) => {
          const on = k === cur;
          const row = el('button', { class: 'mel' + (on ? ' on' : ''), onclick: () => pick(k) },
            el('span', { class: 'mel-dot' }), el('span', { class: 'mel-name' }, k === 'file' && a.fileName ? 'Your song · ' + a.fileName : name));
          const extra = [];
          if (on && k === 'file') extra.push(el('button', { class: 'link', onclick: chooseSong }, a.fileName ? 'Choose another song…' : 'Choose a song…'));
          if (on && k === 'media') extra.push(el('p', { class: 'note' }, 'Plays whatever app played music last, e.g. Spotify, and turns it up slowly.'));
          if (on && k === 'url') {
            const u = el('input', { type: 'url', placeholder: 'https://… (mp3, aac or m3u8)', value: a.url, style: 'width:100%;margin:6px 0' });
            u.onchange = () => { a.url = u.value.trim(); listen(a); };
            extra.push(u);
          }
          if (on && (k.startsWith('nrk') || k === 'url') && !netOk()) extra.push(netButton());
          return [row, ...extra];
        }).flat())));
    }
    draw();
    box.append(
      el('button', { class: 'back', onclick: () => { stopListening(); editAlarm(orig, base, a); } }, '‹ Melody'),
      el('p', { class: 'note', style: 'margin-top:0' }, 'Tap to choose and hear it. The radio needs internet; without it the alarm plays birds.'),
      slider('Volume', 10, 100, 5, Math.round(a.volume * 100), v => v + '%', v => { a.volume = v / 100; if (listening) setLevel(a.volume); }),
      list, songInput,
      el('div', { class: 'btns' }, el('button', { class: 'pill main', onclick: () => { stopListening(); editAlarm(orig, base, a); } }, 'Done')));
  });
}

// ------------------------------------------------------------------ sleep
// The Sleep tab is the schedule itself: bedtime and wake-up, the bedtime reminder, and Night at
// night. Alarms may follow its wake-up (peg: {offset}), which moves them when it moves.

/** An alarm that follows the sleep schedule: the wake-up time plus its offset (minutes, ±). */
function pegTime(offset) {
  const t = (minutesOf(S.settings.sleep.wake) + offset + 1440) % 1440;
  return pad2(Math.floor(t / 60)) + ':' + pad2(t % 60);
}
function syncPegs() { for (const a of S.alarms) if (a.peg) a.time = pegTime(a.peg.offset || 0); }
const pegText = o => !o ? 'at the sleep schedule’s wake-up' : Math.abs(o) + ' min ' + (o < 0 ? 'before' : 'after') + ' the wake-up';
const minutesOf = s => { const [h, m] = hm(s); return h * 60 + m; };
const sleepLength = (bed, wake) => ((minutesOf(wake) - minutesOf(bed)) % 1440 + 1440) % 1440 || 1440;
const fmtLen = m => Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + m % 60 + ' min' : '');

// The sleep dial: 24 hours round, midnight at the top, marked only by dots and a small star. The
// night (bedtime to wake-up) is the dark part, with stars and a crescent; two fine hands from the
// middle mark bedtime (ending in a crescent) and wake-up (ending in a sun). Drag a hand round, in
// 5-minute steps. onmove(bed, wake) while dragging, ondone() after.
const STARS = [[.62, .05], [.38, .11], [.78, .17], [.5, .24], [.7, .31], [.3, .36], [.83, .42], [.45, .47], [.66, .55],
  [.35, .6], [.8, .66], [.52, .71], [.27, .78], [.72, .82], [.42, .88], [.6, .94], [.85, .9], [.33, .99]];
function sleepDial(bed, wake, onmove, ondone) {
  const N = 'http://www.w3.org/2000/svg', R = 112, C = 150, mk = (t, a) => { const e = document.createElementNS(N, t); for (const k in a) e.setAttribute(k, a[k]); return e; };
  const svg = mk('svg', { viewBox: '0 0 300 300', class: 'dial', role: 'img', 'aria-label': 'Sleep schedule' });
  const pos = (m, r) => { const t = m / 1440 * 2 * Math.PI; return [C + r * Math.sin(t), C - r * Math.cos(t)]; };
  const span = (a, b) => ((b - a) % 1440 + 1440) % 1440;
  // A crescent as one shape (a circle with another bitten out of it), so it fades with the theme as one.
  const crescent = (g, x, y, r, cls) => {
    const ox = r * .45, oy = -r * .32, r2 = r * .86, d = Math.hypot(ox, oy);
    const k = (r * r - r2 * r2 + d * d) / (2 * d), h = Math.sqrt(r * r - k * k);
    const bx = x + k * ox / d, by = y + k * oy / d, px = -oy / d * h, py = ox / d * h;
    const p1 = `${bx + px},${by + py}`, p2 = `${bx - px},${by - py}`;
    g.append(mk('path', { class: cls, d: `M${p1} A${r},${r} 0 1,1 ${p2} A${r2},${r2} 0 0,0 ${p1} Z` }));
  };
  function draw() {
    const b = minutesOf(bed), w = minutesOf(wake), night = span(b, w) || 1440;
    svg.replaceChildren();
    svg.append(mk('circle', { cx: C, cy: C, r: R, class: 'day' }));
    const [x1, y1] = pos(b, R), [x2, y2] = pos(w, R);
    svg.append(mk('path', { class: 'night', d: `M${C},${C} L${x1},${y1} A${R},${R} 0 ${night > 720 ? 1 : 0} 1 ${x2},${y2} Z` }));
    for (const [r, f] of STARS) {   // stars wherever the night is
      const m = (f * 1440 + 37) % 1440;
      if (span(b, m) < night) { const [x, y] = pos(m, r * R); svg.append(mk('circle', { cx: x, cy: y, r: f > .5 ? 1.4 : .9, class: 'star' })); }
    }
    svg.append(mk('circle', { cx: C, cy: C, r: R, class: 'rim' }));
    const [mx, my] = pos(b + night / 2, R * .5);   // the moon, in the middle of the night
    crescent(svg, mx, my, 10, 'moon');
    for (let h = 0; h < 24; h++) {   // the hours: dots, larger at the quarters; a small star at midnight
      const [x, y] = pos(h * 60, R + 11);
      if (h === 0) svg.append(mk('path', { class: 'mark-star', d: `M${x},${y - 5} L${x + 1.3},${y - 1.3} L${x + 5},${y} L${x + 1.3},${y + 1.3} L${x},${y + 5} L${x - 1.3},${y + 1.3} L${x - 5},${y} L${x - 1.3},${y - 1.3} Z` }));
      else svg.append(mk('circle', { cx: x, cy: y, r: h % 6 ? .9 : 1.7, class: 'mark' }));
    }
    // the two hands: bedtime ends in a crescent, wake-up in a sun, just past the rim
    const hand = (m, cls) => {
      const [tx, ty] = pos(m, R + 27), g = mk('g', { class: 'hand ' + cls });
      // a fine straight line to the rim, and past it a small pointed tip
      const t = m / 1440 * 2 * Math.PI, ux = Math.sin(t), uy = -Math.cos(t), nx = -uy, ny = ux;
      const at = (r, side) => `${C + ux * r + nx * side},${C + uy * r + ny * side}`;
      const [ex, ey] = pos(m, R);
      g.append(mk('line', { x1: C, y1: C, x2: ex, y2: ey }),
        mk('polygon', { class: 'tip-blade', points: [at(R - 1, 0), at(R + 4, 2.4), at(R + 13, 0), at(R + 4, -2.4)].join(' ') }),
        mk('circle', { cx: tx, cy: ty, r: 20, class: 'hit' }));
      if (cls === 'bed') crescent(g, tx, ty, 6.5, 'tip');
      else {
        g.append(mk('circle', { cx: tx, cy: ty, r: 3.6, class: 'tip' }));
        for (let i = 0; i < 8; i++) { const t = i * Math.PI / 4; g.append(mk('line', { x1: tx + 5.6 * Math.cos(t), y1: ty + 5.6 * Math.sin(t), x2: tx + 8 * Math.cos(t), y2: ty + 8 * Math.sin(t), class: 'ray' })); }
      }
      return g;
    };
    svg.append(hand(b, 'bed'), hand(w, 'wake'));
  }
  draw();
  let which = null;
  const at = e => { const r = svg.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * 300 - C, y = (e.clientY - r.top) / r.height * 300 - C;
    return Math.round((((Math.atan2(x, -y) / (2 * Math.PI)) * 1440 + 1440) % 1440) / 5) * 5 % 1440; };
  const near = (m, t) => Math.min(span(m, t), span(t, m));
  svg.addEventListener('pointerdown', e => {
    const m = at(e);
    which = near(m, minutesOf(bed)) <= near(m, minutesOf(wake)) ? 'bed' : 'wake';
    svg.setPointerCapture(e.pointerId); move(e);
  });
  const move = e => {
    if (!which) return;
    const m = at(e), v = pad2(Math.floor(m / 60)) + ':' + pad2(m % 60);
    if (which === 'bed' && v !== bed && v !== wake) bed = v; else if (which === 'wake' && v !== wake && v !== bed) wake = v; else return;
    draw(); onmove(bed, wake);
  };
  svg.addEventListener('pointermove', move);
  const up = () => { if (which) { which = null; ondone(); } };
  svg.addEventListener('pointerup', up); svg.addEventListener('pointercancel', up);
  return svg;
}

function renderSleep() {
  const sl = S.settings.sleep, box = $('#sleep');
  const now = new Date(), bedToday = new Date(now); bedToday.setHours(...hm(sl.bed), 0, 0);
  let untilBed = bedToday - now; if (untilBed < -6 * HOUR) untilBed += DAY;
  const n = nextAlarm();
  $('#s-in').textContent = untilBed > 0 ? 'Bedtime ' + fmtIn(untilBed) : 'Bedtime';
  $('#s-when').textContent = fmtLen(sleepLength(sl.bed, sl.wake)) + ' of sleep'
    + (n && untilBed <= 0 ? ' · if you sleep now, ' + fmtLen(Math.round((n.wake - now) / MIN)) + ' until the alarm' : '');

  const change = () => { syncPegs(); sync(); applyTheme(); renderSleep(); };
  const bed = el('div', { class: 'bt-time' }, fmtHM(sl.bed)), wake = el('div', { class: 'bt-time' }, fmtHM(sl.wake));
  const dial = sleepDial(sl.bed, sl.wake, (b, w) => {   // while dragging: the times and the hours follow
    sl.bed = b; sl.wake = w; bed.textContent = fmtHM(b); wake.textContent = fmtHM(w);
    $('#s-when').textContent = fmtLen(sleepLength(b, w)) + ' of sleep';
  }, change);
  box.replaceChildren(
    el('div', { class: 'dial-wrap' },
      el('div', { class: 'bt bt-bed' }, el('span', {}, 'Bedtime'), bed),
      el('div', { class: 'bt bt-wake' }, el('span', {}, 'Wake up'), wake),
      dial),
    el('div', { class: 'sec-title' }, 'Evening'),
    field('Bedtime reminder', toggleBtn(sl.remind, v => {
      sl.remind = v; sl.before = 0; change();
      if (v && G && G.alarms.access().notifications === false) G.alarms.fix('notifications');
    }), 'A quiet notification at bedtime'),
    field('Night theme at night', toggleBtn(S.settings.theme === 'sleep', v => { S.settings.theme = v ? 'sleep' : 'light'; previewMode = null; save(); applyTheme(); renderSleep(); }),
      'From bedtime to wake-up'),
  );
  renderAccess();
}

// ------------------------------------------------------------------ sound

let audio = null, ctx = null, toneTimer = 0, toneGain = null;
function nrkMp3(ch) {
  return 'https://lyd.nrk.no/nrk_radio_' + (ch === 'p1' ? 'p1_ostlandssendingen' : ch) + '_mp3_h';
}
async function nrkStreams(ch) {
  const out = [];
  try {
    const ctl = new AbortController(); setTimeout(() => ctl.abort(), 7000);
    const r = await fetch('https://psapi.nrk.no/playback/manifest/channel/' + ch, { signal: ctl.signal });
    const j = await r.json();
    const assets = (j.playable && j.playable.assets) || [];
    for (const x of assets) if (x && x.url) out.push(x.url);
    if (!out.length) {
      const m = JSON.stringify(j).replace(/\\\//g, '/').match(/https?:[^"]+?\.(m3u8|mp3|aac)[^"]*/);
      if (m) out.push(m[0]);
    }
  } catch (e) {}
  out.push(nrkMp3(ch));
  return out;
}
// Plays the first stream that works; falls back to the tone. Returns a stop function.
function playStream(urls, level) {
  let i = 0, stopped = false, a;
  const next = () => {
    if (stopped) return;
    if (a) { a.removeAttribute('src'); a.load(); }
    if (i >= urls.length) { audio = null; startSynth('birds'); setLevel(level()); return; }   // no network: birds
    a = audio = new Audio();
    a.volume = clamp(level(), 0, 1);
    let ok = false;
    a.onplaying = () => { ok = true; };
    a.onerror = () => { i++; next(); };
    a.onended = () => { if (!stopped) next(); };
    a.src = urls[i];
    a.play().catch(() => { if (!ok) { i++; next(); } });
    setTimeout(() => { if (!ok && !stopped && a === audio) { i++; next(); } }, 15000);
  };
  next();
  return () => { stopped = true; if (a) { a.pause(); a.removeAttribute('src'); a.load(); } audio = null; };
}
// Generated sounds. All of them play into one gain (toneGain) whose level the wake-up raises slowly.
let synthTimers = [];
function audioOut() {
  ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
  ctx.resume();
  toneGain = ctx.createGain();
  toneGain.gain.value = 0;
  toneGain.connect(ctx.destination);
  return toneGain;
}
const rnd = (a, b) => a + Math.random() * (b - a);
const later = (fn, ms) => synthTimers.push(setTimeout(fn, ms));
function every(fn, ms) { fn(); synthTimers.push(setInterval(fn, ms)); }
function voice(out, type, f, at, peak, attack, decay, pan = 0) {
  const o = ctx.createOscillator(), g = ctx.createGain(), sp = ctx.createStereoPanner();
  o.type = type; o.frequency.value = f; sp.pan.value = pan;
  g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(peak, at + attack);
  g.gain.exponentialRampToValueAtTime(.0001, at + attack + decay);
  o.connect(g); g.connect(sp); sp.connect(out); o.start(at); o.stop(at + attack + decay + .05);
  return o;
}
function startSynth(kind) {
  stopTone();
  const out = audioOut();
  if (kind === 'tone') {   // a soft two-note chime, repeated
    const notes = [523.25, 659.25, 783.99, 659.25];
    let n = 0;
    every(() => {
      const t = ctx.currentTime;
      voice(out, 'sine', notes[n % 4], t, .5, .02, 1.6);
      voice(out, 'sine', notes[(n + 2) % 4] * (n % 2 ? 1 : 1.5), t + .32, .5, .02, 1.6);
      n++;
    }, 2200);
  } else if (kind === 'chimes') {   // wind chimes: bell partials on a pentatonic scale, at random
    const scale = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66];
    const bell = () => {
      const t = ctx.currentTime, f = scale[Math.floor(Math.random() * scale.length)], pan = rnd(-.6, .6);
      [[1, .35, 4.5], [2.76, .12, 2.2], [5.4, .06, 1.2], [8.93, .03, .7]].forEach(([k, g, d]) => voice(out, 'sine', f * k, t, g, .005, d, pan));
      later(bell, rnd(350, 2200));
    };
    bell();
  } else if (kind === 'waves') {   // surf: brown noise through a filter that opens and closes with each wave
    const len = ctx.sampleRate * 4, buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      let last = 0;
      for (let i = 0; i < len; i++) { last = (last + .02 * (Math.random() * 2 - 1)) / 1.02; d[i] = last * 3.5; }
    }
    const src = ctx.createBufferSource(), lp = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = buf; src.loop = true; lp.type = 'lowpass'; lp.frequency.value = 400; g.gain.value = .15;
    src.connect(lp); lp.connect(g); g.connect(out); src.start();
    const wave = () => {
      const t = ctx.currentTime, rise = rnd(2.5, 4), fall = rnd(4, 6.5), top = rnd(.6, 1);
      g.gain.cancelScheduledValues(t); g.gain.setTargetAtTime(top, t, rise / 3); g.gain.setTargetAtTime(.12, t + rise, fall / 3);
      lp.frequency.cancelScheduledValues(t); lp.frequency.setTargetAtTime(rnd(1400, 2400), t, rise / 3); lp.frequency.setTargetAtTime(380, t + rise, fall / 3);
      later(wave, (rise + fall) * 1000 * rnd(.85, 1.05));
    };
    wave();
    synthTimers.push({ stop: () => { try { src.stop(); } catch (e) {} } });
  } else if (kind === 'birds') {   // a few birds, each with its own song, some near and some further off
    const birds = [
      { f: 3600, song: 'chirps' }, { f: 4300, song: 'trill' }, { f: 2900, song: 'whistle' }, { f: 5000, song: 'chirps' },
    ].map(b => ({ ...b, pan: rnd(-.8, .8), near: rnd(.4, 1) }));
    const sing = b => {
      const t = ctx.currentTime + .02, peak = .22 * b.near;
      const sweep = (at, f0, f1, dur, g) => {
        const o = ctx.createOscillator(), e = ctx.createGain(), sp = ctx.createStereoPanner();
        o.type = 'sine'; sp.pan.value = b.pan;
        o.frequency.setValueAtTime(f0, at); o.frequency.exponentialRampToValueAtTime(f1, at + dur);
        e.gain.setValueAtTime(0, at); e.gain.linearRampToValueAtTime(g, at + dur * .2); e.gain.exponentialRampToValueAtTime(.0001, at + dur);
        o.connect(e); e.connect(sp); sp.connect(out); o.start(at); o.stop(at + dur + .02);
      };
      if (b.song === 'chirps') {
        const n = Math.floor(rnd(2, 6));
        for (let i = 0; i < n; i++) sweep(t + i * rnd(.11, .16), b.f * rnd(.8, .9), b.f * rnd(1.15, 1.35), rnd(.06, .09), peak);
      } else if (b.song === 'trill') {
        const n = Math.floor(rnd(8, 16)), step = rnd(.045, .06);
        for (let i = 0; i < n; i++) sweep(t + i * step, b.f * 1.1, b.f * .92, step * .9, peak * (.6 + .4 * Math.sin(i / n * Math.PI)));
      } else {   // two clear notes, the second lower ("fee-bee")
        sweep(t, b.f * 1.18, b.f * 1.15, .38, peak * .9);
        sweep(t + .45, b.f, b.f * .97, .42, peak * .9);
      }
      later(() => sing(b), rnd(1200, 5500));
    };
    birds.forEach((b, i) => later(() => sing(b), i * 700 + rnd(0, 900)));
  }
}
function startTone() { startSynth('tone'); }
function stopTone() {
  for (const t of synthTimers) { if (t && t.stop) t.stop(); else { clearTimeout(t); clearInterval(t); } }
  synthTimers = [];
  if (toneGain) { try { toneGain.disconnect(); } catch (e) {} toneGain = null; }
}

// Your own song: an audio file from the phone, kept inside Time (IndexedDB), so it plays offline.
const songs = {
  db: null,
  open() {
    return this.db || (this.db = new Promise((ok, no) => {
      const r = indexedDB.open('time-songs', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('songs');
      r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
    }));
  },
  async put(id, file) {
    const db = await this.open();
    return new Promise((ok, no) => { const tx = db.transaction('songs', 'readwrite'); tx.objectStore('songs').put(file, id); tx.oncomplete = ok; tx.onerror = () => no(tx.error); });
  },
  async get(id) {
    const db = await this.open();
    return new Promise(ok => { const r = db.transaction('songs').objectStore('songs').get(id); r.onsuccess = () => ok(r.result || null); r.onerror = () => ok(null); });
  },
};

/** Starts an alarm's sound (radio, generated, a song…); level() gives its loudness 0..1. Returns a stop function. */
function startSound(a, level) {
  const snd = a.sound;
  let stop = () => {}, stopped = false;
  if (MADE.includes(snd)) startSynth(snd);
  else if (snd === 'nrk') nrkStreams(a.channel || 'p1').then(urls => { if (!stopped) stop = playStream(urls, level); });
  else if (snd === 'url' && a.url) stop = playStream([a.url], level);
  else if (snd === 'file') songs.get(a.id).then(f => {
    if (stopped) return;
    if (!f) { startSynth('birds'); return; }
    const url = URL.createObjectURL(f);
    const el = audio = new Audio(url);
    el.loop = true; el.volume = clamp(level(), 0, 1);
    el.play().catch(() => { audio = null; startSynth('birds'); });
    stop = () => { el.pause(); URL.revokeObjectURL(url); if (audio === el) audio = null; };
  });
  else if (snd === 'url') startTone();
  return () => { stopped = true; stop(); stopTone(); };
}

function setLevel(v) {
  v = clamp(v, 0, 1);
  if (audio) audio.volume = v;
  if (toneGain) toneGain.gain.setTargetAtTime(v, ctx.currentTime, .3);
}

// ------------------------------------------------------------------ ringing

const K_LOW = 1000, K_HIGH = 6500;   // from a deep red ember to daylight
function kelvinRGB(k) {   // Tanner Helland's fit of the black-body curve (as the Toolbox lamp)
  const t = k / 100;
  const r = t <= 66 ? 255 : 329.7 * Math.pow(t - 60, -.1332);
  const g = t <= 66 ? 99.47 * Math.log(t) - 161.12 : 288.12 * Math.pow(t - 60, -.0755);
  const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.52 * Math.log(t - 10) - 305.04;
  return [r, g, b].map(v => clamp(v, 0, 255));
}
// p 0..1: from a dim deep red ember to full white (with the screen at full brightness).
function sunrise(p) {
  const c = kelvinRGB(K_LOW + (K_HIGH - K_LOW) * Math.pow(p, 2));   // warm reds and oranges most of the way
  const m = .08 + .92 * Math.pow(p, .7), w = Math.pow(p, 6);         // and over the last stretch, to pure white
  return 'rgb(' + c.map(v => Math.round(v * m + (255 - v * m) * w)).join(',') + ')';
}

let R = null;   // the alarm ringing now
function parseRing(info) {
  const [kind, x, y] = info.id.split(':');
  if (kind === 'a') {
    const a = S.alarms.find(q => q.id === x);
    return a ? { id: info.id, kind, a, wake: +y } : null;
  }
  if (kind === 's') {   // snoozed: straight back, a short fade-in
    const a = S.alarms.find(q => q.id === x);
    return a ? { id: info.id, kind, a: { ...a, lightRamp: 0, soundRamp: 0, offset: 0 }, wake: +y } : null;
  }
  if (kind === 't') return { id: info.id, kind, a: { label: 'Timer', light: false, sound: 'tone', volume: S.settings.timerVolume, snooze: 0, lightRamp: 0, soundRamp: 0, offset: 0 }, wake: +x };
  if (kind === 'p') return info.preview;
  return null;
}

// A wake-up has two parts with their own start: the light (a sunrise) and the sound. Each rises from
// its start to full at the wake time (at least 30 seconds, e.g. for an alarm set a minute ahead).
// Before the light starts, and with no light, the screen stays black.
function ring(info) {
  if (R && R.id === info.id) return;
  if (S.done.includes(info.id)) { if (G) G.alarms.done(); return; }
  const r = parseRing(info);
  if (!r) { if (G) G.alarms.done(); return; }
  if (R) stopRing(false);
  endRing();
  R = r;
  if (!r.preview) closeSheet();
  const now = r.began = Date.now(), a = r.a;
  const scale = MIN, pl = plan(a);
  const span = (t, on) => {
    if (!on) return { start: r.wake, end: r.wake };
    let start = r.wake - t.from * scale, end = r.wake - t.to * scale;
    // straight on, or a fade that began before the alarm could ring (set a minute ahead): at least 30 s to full.
    // A short fade set to the second, starting on time, runs as set.
    const late = end - start < 1000 || start < now - 2000;
    if (late && end - Math.max(start, now) < 30e3 && r.kind !== 't') { start = Math.max(start, now); end = Math.max(end, start + 30e3); }
    return { start, end };
  };
  r.light = span(pl.light, a.light);
  r.sound = span(pl.sound, a.sound !== 'none');
  if (r.kind === 't') r.sound = { start: now, end: now };
  r.end = Math.max(r.light.end, r.sound.end, r.wake);
  $('#ring').hidden = false;
  noZoom(true);
  $('#r-label').textContent = a.label || (r.kind === 't' ? 'Timer' : r.kind === 's' ? 'Snoozed alarm' : 'Alarm');
  $('#r-snooze').hidden = !a.snooze;
  $('#r-scrub').hidden = !r.preview;
  if (G) {
    r.volBefore = G.media.volume();
    G.screen.keepOn(true);
    G.screen.fullscreen(true);
  }
  // Loudness 0..1 of the chosen volume: slow at first (most of the rise comes late).
  r.level = () => Math.pow(along(r.sound), 1.6);
  r.timer = setInterval(stepRing, 250);
  stepRing();
}
// While it rings the page can't be zoomed, and a zoom from before is undone (a fixed scale does both).
function noZoom(on) {
  const m = document.querySelector('meta[name=viewport]');
  if (!m) return;
  if (!m.dataset.free) m.dataset.free = m.content;
  m.content = on ? m.dataset.free + ', minimum-scale=1, maximum-scale=1, user-scalable=no' : m.dataset.free;
}
// The ringing's clock: the real time, or in a Try, wherever the time slider has moved it to.
const ringNow = () => Date.now() + (R && R.shift || 0);
const along = span => { const now = ringNow(); return span.end <= span.start ? (now >= span.start ? 1 : 0) : clamp((now - span.start) / (span.end - span.start), 0, 1); };
function progress() { return R ? along(R.light) : 0; }
function stepRing() {
  const r = R;
  if (!r) return;
  const now = ringNow(), a = r.a;
  if (r.preview) drawScrub(now);
  if (G && Date.now() - (r.keptAt || 0) > 5000) { r.keptAt = Date.now(); G.screen.keepOn(true); }   // the screen stays on all through
  $('#r-time').textContent = fmtTime(new Date(now));
  const ringEl = $('#ring');
  if (a.light && now >= r.light.start) {
    const p = along(r.light);
    ringEl.style.background = sunrise(p);
    ringEl.style.color = p > .45 ? 'rgba(60,30,10,.55)' : 'rgba(255,190,140,.45)';
    ringEl.style.setProperty('--ctl', p > .45 ? 'rgba(50,25,5,.85)' : 'rgba(255,215,180,.85)');
    if (G) G.screen.brightness(Math.max(.03, Math.pow(p, 1.5)));   // visibly on, from a faint ember
  } else if (r.kind === 't' || (!a.light && now >= r.wake)) {   // a timer, or past the wake time without a light: the app's colours
    ringEl.style.background = 'var(--bg)';
    ringEl.style.color = 'var(--fg)';
    ringEl.style.setProperty('--ctl', 'var(--fg)');
  } else {   // night: black, the time faint
    ringEl.style.background = '#000';
    ringEl.style.color = 'rgba(255,255,255,.28)';
    ringEl.style.setProperty('--ctl', 'rgba(255,255,255,.7)');   // the time faint, stop and snooze plain to see
    if (G) G.screen.brightness(.03);
  }
  if (r.kind !== 't' && now < r.wake) $('#r-label').textContent = (a.label || 'Wake up') + ' · ' + fmtTime(new Date(r.wake));
  else if (r.kind !== 't') $('#r-label').textContent = a.label || 'Good morning';
  // The sound starts at its own time (a few seconds early, so a stream can buffer).
  if (!r.stop && a.sound !== 'none' && now >= r.sound.start - 4000) {
    if (a.sound === 'media' && G) { G.media.setVolume(.05); G.media.key('play'); r.media = true; r.stop = () => {}; }
    else r.stop = startSound(a, r.level);
  }
  const v = r.level();
  if (r.media) {   // another app plays: only the phone's media volume can be turned up
    const want = Math.max(.05, a.volume * v);
    if (Math.abs((r.lastVol || 0) - want) > .02) { G.media.setVolume(want); r.lastVol = want; }
  } else if (r.stop) {
    // The phone's media volume carries the chosen loudness in coarse steps; the page's own volume
    // makes the very start fine-grained.
    setLevel(Math.sqrt(v));
    if (G) {
      const want = Math.max(.07, a.volume * Math.min(1, along(r.sound) * 1.5));
      if (Math.abs((r.lastVol || 0) - want) > .03) { G.media.setVolume(want); r.lastVol = want; }
    }
  }
  if (r.kind === 't' && G && (now - r.began) % 2000 < 250) G.device.vibrate(400);
  if (r.kind !== 't' && now > r.wake && a.sound === 'none' && G && (now - r.wake) % 4000 < 250) G.device.vibrate(300);
  const limit = r.end + (r.kind === 't' ? 10 : HOLD) * MIN;   // an alarm (and a Try) stays at full for 3 minutes, then stops
  if (now > limit) stop(false);
}
// Stopping has two steps, so nothing jumps. The sound goes off at once; the phone's volume, the screen's
// brightness and the page come back a moment later: once the lock screen has covered the app, or, with
// the phone unlocked, after a short fade. (Sound still in the pipe would play at the phone's own volume,
// and the page at the phone's own brightness would flash before the lock screen.)
let ending = null;   // a stopped ring whose screen and volume are still to be put back
function stopRing(restore = true) {
  const r = R;
  if (!r) return;
  clearInterval(r.timer);
  if (audio) audio.volume = 0;
  if (r.stop) r.stop();
  stopTone();
  if (r.media && G) G.media.key('pause');
  R = null;
  noZoom(false);
  applyTheme();
  const el = $('#ring'), e = ending = { t: 0 };
  e.done = () => {
    clearTimeout(e.t);
    ending = null;
    if (G && r.volBefore != null) G.media.setVolume(r.volBefore);
    if (G && restore) { G.screen.keepOn(false); G.screen.brightness(-1); G.screen.fullscreen(false); }
    el.hidden = true;
    el.classList.remove('out');
  };
  if (!restore || document.hidden) return e.done();   // another alarm takes over, or nothing is on screen
  const fade = () => {
    if (G) G.screen.brightness(-1);
    el.classList.add('out');
    e.t = setTimeout(e.done, 300);
  };
  if (r.preview) fade(); else e.t = setTimeout(fade, 300);   // an alarm: time for the lock screen to come back
}
const endRing = () => { if (ending) ending.done(); };
function stop(snooze) {
  const r = R;
  if (!r) return;
  if (!r.preview) {
    S.done.push(r.id);
    if (r.kind === 'a' && !r.a.days.length) { const a = S.alarms.find(q => q.id === r.a.id); if (a) a.on = false; }
    if (r.kind === 's') S.snoozes = S.snoozes.filter(s => 's:' + s.alarm + ':' + s.at !== r.id);
    if (r.kind === 't') { S.timer.end = 0; S.timer.left = 0; }
    if (snooze && r.a.snooze) S.snoozes.push({ alarm: r.a.id, at: Date.now() + r.a.snooze * MIN });
  }
  stopRing();
  if (G && !r.preview) G.alarms.done();
  sync();
  render();
  if (snooze && r.a.snooze && !r.preview) flash('Snoozed ' + r.a.snooze + ' min');
}
$('#r-stop').onclick = () => stop(false);
$('#r-snooze').onclick = () => stop(true);

// "Try": the whole wake-up in real time, as it will be: the screen's brightness, the
// sunrise, the sound and the phone's volume all rise on their own schedule; all put back afterwards.
function preview(a) {
  const now = Date.now();
  const wake = now + lead(a) * MIN;   // the alarm time is as far off as the wake-up is long
  ring({ id: 'p:' + now, preview: { id: 'p:' + now, kind: 'p', preview: true, a: { ...a, label: 'Preview' }, wake } });
}
function stopPreview() { if (R && R.preview) stopRing(); }
// Try's time slider: from the start of the wake-up to its end, 3 minutes after it is fully on; drag to jump anywhere in it.
const scrub = $('#r-scrub'), scrubIn = scrub.querySelector('input'), scrubAt = scrub.querySelector('.at');
let scrubbing = false;
function drawScrub(now) {
  const r = R, total = Math.max(1, Math.round((r.end + HOLD * MIN - r.began) / 1000)), t = clamp(Math.round((now - r.began) / 1000), 0, total);
  scrubIn.max = total;
  if (!scrubbing) scrubIn.value = t;
  scrubAt.textContent = mmss(t / 60) + ' / ' + mmss(total / 60);
}
scrubIn.addEventListener('pointerdown', () => scrubbing = true);
for (const ev of ['pointerup', 'pointercancel', 'change']) scrubIn.addEventListener(ev, () => scrubbing = false);
scrubIn.addEventListener('input', () => {
  if (!R || !R.preview) return;
  R.shift = R.began + scrubIn.value * 1000 - Date.now();
  stepRing();
});

// Catch alarms that are due while the page is open (Android may show only a heads-up then).
function checkDue() {
  const ringing = G && G.alarms.ringing();
  if (ringing) { ring(ringing); return; }
  const now = Date.now();
  for (const e of lastSchedule) {
    if (e.kind === 'notify') continue;
    if (e.at <= now && e.at > now - 2 * MIN && !S.done.includes(e.id)) { ring(e); return; }
  }
}
let lastSchedule = [];
function refreshSchedule() { lastSchedule = schedule(Date.now() - 2 * MIN); }

// ------------------------------------------------------------------ timer

let typed = '';   // (kept for other apps' SET_TIMER requests)

// A wheel of numbers that spins round and round (after 59 comes 00) and snaps to one; the middle
// row is the value. It is the numbers many times over; when it comes to rest it moves, unseen, back
// to the same number near the middle, so it never runs out.
function wheel(count, value, label, onchange) {
  const H = 72;   // one row: .wh-item's height
  const reps = Math.max(5, Math.ceil(600 / count)) | 1, mid = (reps >> 1) * count;
  const box = el('div', { class: 'wheel', tabindex: '0', 'aria-label': label });
  const list = el('div', { class: 'wh-list' }, ...Array.from({ length: count * reps }, (_, i) => el('div', { class: 'wh-item' }, pad2(i % count))));
  box.append(list);
  let t = 0, lit = null;
  const mark = () => {
    const i = clamp(Math.round(box.scrollTop / H), 0, count * reps - 1);
    if (lit !== list.children[i]) { if (lit) lit.classList.remove('on'); lit = list.children[i]; lit.classList.add('on'); }
    return i;
  };
  box.addEventListener('scroll', () => {
    mark();
    clearTimeout(t);
    t = setTimeout(() => {   // at rest: the value, and back to the middle copy
      const v = mark() % count;
      box.scrollTop = (mid + v) * H; mark();
      if (v !== value) { value = v; onchange(v); }
    }, 120);
  });
  requestAnimationFrame(() => { box.scrollTop = (mid + value) * H; mark(); requestAnimationFrame(() => box.classList.add('ready')); });
  return box;
}
function renderTimer(full) {
  if (full) renderAccess();
  const T = S.timer, now = Date.now();
  const running = T.end > 0, paused = !running && T.left > 0, idle = !running && !paused;
  $('#v-timer .face').hidden = idle;
  if (!idle) $('#t-show').textContent = fmtDur(running ? T.end - now : paused ? T.left : T.dur);
  $('#t-sub').textContent = running ? 'ends ' + fmtTime(new Date(T.end)) : paused ? 'paused' : '';
  if (!full) return;
  $('#t-setup').hidden = !idle;
  if (idle) {
    const sec = Math.round(T.dur / 1000), parts = [Math.floor(sec / 3600) % 24, Math.floor(sec / 60) % 60, sec % 60];
    const set = (i, v) => { parts[i] = v; T.dur = (parts[0] * 3600 + parts[1] * 60 + parts[2]) * 1000; save(); };
    const col = (n, i, unit) => el('div', { class: 'wh-col' }, wheel(n, parts[i], unit, v => set(i, v)), el('div', { class: 'wh-unit' }, unit));
    $('#t-pad').replaceChildren(el('div', { class: 'wheels' },
      col(24, 0, 'hours'), el('div', { class: 'wh-colon' }, ':'), col(60, 1, 'minutes'), el('div', { class: 'wh-colon' }, ':'), col(60, 2, 'seconds')));
  }
  const ctl = $('#t-ctl');
  ctl.replaceChildren();
  if (idle) ctl.append(el('button', { class: 'main', onclick: () => {
    if (T.dur <= 0) return;
    T.end = Date.now() + T.dur; sync(); refreshSchedule(); renderTimer(true); timerAccess();
  } }, 'Start'));
  if (running) ctl.append(
    el('button', { onclick: () => { T.left = T.end - Date.now(); T.end = 0; sync(); renderTimer(true); } }, 'Pause'),
    el('button', { onclick: () => { T.end += MIN; sync(); refreshSchedule(); renderTimer(true); } }, '+1 min'));
  if (paused) ctl.append(
    el('button', { class: 'main', onclick: () => { T.end = Date.now() + T.left; T.left = 0; sync(); refreshSchedule(); renderTimer(true); timerAccess(); } }, 'Resume'));
  if (!idle) ctl.append(el('button', { onclick: () => { T.end = 0; T.left = 0; sync(); renderTimer(true); } }, 'Reset'));
}
function timerTick() {
  if (S.timer.end && S.timer.end <= Date.now() && !R) ring({ id: 't:' + S.timer.end, at: S.timer.end });
}

// ------------------------------------------------------------------ stopwatch

function watchMs() { const W = S.watch; return W.acc + (W.start ? Date.now() - W.start : 0); }
function renderWatch(full) {
  const W = S.watch;
  $('#w-show').textContent = fmtDur(watchMs(), true);
  if (!full) return;
  const ctl = $('#w-ctl');
  ctl.replaceChildren(
    W.start ? el('button', { onclick: () => { W.laps.unshift(watchMs()); save(); renderWatch(true); } }, 'Lap')
      : el('button', { disabled: !W.acc, onclick: () => { W.acc = 0; W.laps = []; save(); renderWatch(true); } }, 'Reset'),
    W.start ? el('button', { class: 'main', onclick: () => { W.acc = watchMs(); W.start = 0; save(); renderWatch(true); } }, 'Stop')
      : el('button', { class: 'main', onclick: () => { W.start = Date.now(); save(); renderWatch(true); } }, W.acc ? 'Resume' : 'Start'));
  $('#w-laps').replaceChildren(...W.laps.map((t, i) => {
    const prev = W.laps[i + 1] || 0;
    return el('li', {}, el('span', {}, 'Lap ' + (W.laps.length - i) + '  +' + fmtDur(t - prev, true)), el('span', {}, fmtDur(t, true)));
  }));
}

// ------------------------------------------------------------------ fidget

const spinner = $('#spinner');
let ang = 0, vel = 0, dragging = false, lastA = 0, lastT = 0, notch = 0, spinRaf = 0;
function pointerAngle(e) {
  const r = spinner.getBoundingClientRect();
  return Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2));
}
function renderSpins() { $('#spin-count').textContent = S.spins ? Math.floor(S.spins) + ' turns' : 'spin it'; }
function turnBy(d) {
  ang += d;
  S.spins += Math.abs(d) / (2 * Math.PI);
  const n = Math.floor(ang / (Math.PI / 6));
  if (n !== notch) { notch = n; if (G && Math.abs(vel) < .02) G.device.vibrate(5); }
  spinner.style.transform = 'rotate(' + ang + 'rad)';
}
spinner.addEventListener('pointerdown', e => {
  if (e.target.id === 'spin-core') return;
  dragging = true; spinner.setPointerCapture(e.pointerId);
  lastA = pointerAngle(e); lastT = performance.now(); vel = 0;
});
spinner.addEventListener('pointermove', e => {
  if (!dragging) return;
  const a = pointerAngle(e), t = performance.now();
  let d = a - lastA;
  if (d > Math.PI) d -= 2 * Math.PI;
  if (d < -Math.PI) d += 2 * Math.PI;
  turnBy(d);
  vel = vel * .5 + (d / Math.max(1, t - lastT)) * .5;
  lastA = a; lastT = t;
});
const release = () => {
  if (!dragging) return;
  dragging = false;
  let prev = performance.now();
  cancelAnimationFrame(spinRaf);
  const go = t => {
    const dt = Math.min(50, t - prev); prev = t;
    if (dragging || Math.abs(vel) < .00005) { save(); renderSpins(); return; }
    turnBy(vel * dt);
    vel *= Math.pow(.9985, dt);
    if (view === 'fidget') renderSpins();
    spinRaf = requestAnimationFrame(go);
  };
  spinRaf = requestAnimationFrame(go);
};
spinner.addEventListener('pointerup', release);
spinner.addEventListener('pointercancel', release);
$('#spin-core').onclick = () => { $('#spin-core').classList.toggle('on'); if (G) G.device.vibrate(12); };

// ------------------------------------------------------------------ settings

// Colours: pick which theme and which of its two colours, then tap any colour in the grid
// (or type a hex code). The page shows the theme being edited while you do it.
function hsl(h, sat, l) {
  const k = n => (n + h / 30) % 12, a = sat * Math.min(l, 1 - l);
  const f = n => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return '#' + [f(0), f(8), f(4)].map(v => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
}
const GRID = (() => {
  const rows = [Array.from({ length: 8 }, (_, i) => hsl(0, 0, 1 - i / 7))];   // white … black
  const hues = [0, 25, 45, 90, 150, 195, 225, 280];
  for (const [sat, l] of [[.35, .93], [.4, .82], [.45, .68], [.45, .52], [.45, .36], [.4, .22], [.3, .1]])
    rows.push(hues.map(h => hsl(h, sat, l)));
  return rows.flat();
})();
// Two colours, {bg, fg}: pick which (parts gives their names), then tap a colour in the grid, type one,
// or take a ready pair. onchange() after every change.
function pairPicker(c, parts, presets, onchange) {
  let part = parts[0][0];
  const wrap = el('div');
  const draw = () => {
    const hex = el('input', { type: 'text', value: c[part], maxlength: 7, spellcheck: 'false', style: 'width:110px;font-variant-numeric:tabular-nums' });
    const set = v => { c[part] = v.toLowerCase(); onchange(); draw(); };
    hex.onchange = () => { const v = hex.value.trim(); if (/^#?[0-9a-f]{6}$/i.test(v)) set(v[0] === '#' ? v : '#' + v); else hex.value = c[part]; };
    wrap.replaceChildren(
      seg(parts, part, k => { part = k; draw(); }),
      el('div', { class: 'grid' }, ...GRID.map(g => el('button', {
        class: g === c[part] ? 'on' : '', style: 'background:' + g, 'aria-label': g, onclick: () => set(g),
      }))),
      el('div', { class: 'field' }, el('span', {}, 'Exact colour'), hex),
      el('h3', {}, 'Or a ready pair'),
      el('div', { class: 'swatches' }, ...presets.map(([bg, fg]) => el('button', {
        class: c.bg + c.fg === bg + fg ? 'on' : '', style: `background:${bg};color:${fg};border-color:${fg}55`,
        'aria-label': bg + ' ' + fg, onclick: () => { c.bg = bg; c.fg = fg; onchange(); draw(); },
      }, '9'))),
    );
  };
  draw();
  return wrap;
}
// Colours, a page of its own: Day and Night (the theme; the page shows the one being edited) and the
// widget's (like the Day theme the other way round, or its own). back: the page it came from.
function openColours(tab, back) {
  sheet(inner => {
    const box = el('div');
    const draw = () => {
      const widget = tab === 'widget' || tab === 'analog';
      previewMode = widget ? null : tab; applyTheme();
      const parts = [seg([['light', 'Day'], ['dark', 'Night'], ['widget', 'Clock'], ['analog', 'Analog']], tab, k => { tab = k; draw(); }), el('div', { class: 'gap' })];
      if (!widget) parts.push(pairPicker(S.settings[tab], [['bg', 'Background'], ['fg', 'Text']], PRESETS[tab], () => { save(); applyTheme(); }));
      else {
        const w = S.settings[tab], preview = widgetPreview(tab);
        // starts as the Day colours the other way round (the analog clock: as the digital one)
        if (!w.pair) w.pair = { ...(tab === 'analog' && S.settings.widget.pair || S.settings.light) };
        parts.push(preview,
          pairPicker(w.pair, [['bg', tab === 'analog' ? 'Hands' : 'Text'], ['fg', 'Shadow']], PRESETS.light, () => { save(); preview.redraw(); }),
          el('p', { class: 'note' }, (tab === 'analog' ? 'The hands and marks' : 'The time') + ' in the first colour, the shadow in the second. The widget stays the same at night.'));
      }
      box.replaceChildren(...parts);
    };
    inner.append(el('button', { class: 'back', onclick: () => { previewMode = null; applyTheme(); back(); } }, '‹ Colours'), box);
    draw();
  });
}
// The home-screen clock, on its own screen: a live preview over a wallpaper of your choice, which lines it
// shows, its colour, a drop shadow (so it stays readable over any wallpaper) and where it sits.
// Tapping the clock on the home screen opens the alarms.
const BACKDROPS = [['photo', 'linear-gradient(160deg, #c48b5e, #3e5f80)'], ['light', '#ece8e1'], ['dark', '#16191d']];
// A preview of the widget over a wallpaper of your choice, in the shape of the widget on the home
// screen (its outline dashed) and drawn the way the widget draws itself (ClockWidget.render): the same
// font, the time and its lines fitted to the box, the same shadows. redraw() after a change.
function widgetPreview(kind = 'widget', bare) {
  const w = S.settings[kind], preview = el('div');
  let backdrop = localStorage.getItem('time.wp') || 'photo';
  // the placed widget's size, or its usual size when none is placed yet (3 × 2 cells, or 2 × 2 for the analog)
  const placed = (TW && TW.placed(kind)) || (kind === 'analog' ? { w: 180, h: 180 } : { w: 290, h: 180 });
  function drawPreview() {
    const cv = el('canvas', { class: 'wp-canvas' });
    preview.replaceChildren(
      bare ? '' : el('div', { class: 'wp-bg' }, ...BACKDROPS.map(([k, bg]) => el('button', { class: k === backdrop ? 'on' : '', style: 'background:' + bg,
        'aria-label': k + ' wallpaper', onclick: () => { backdrop = k; localStorage.setItem('time.wp', k); drawPreview(); } }))),
      el('div', { class: 'wp ' + backdrop }, cv));
    requestAnimationFrame(() => document.fonts.load('300 40px Newsreader').then(() => document.fonts.load('italic 400 20px Newsreader')).then(() => {
      const avail = Math.max(120, cv.parentElement.clientWidth - 36);
      (kind === 'analog' ? paintAnalog : paintWidget)(cv, w, placed.w, placed.h, Math.min(1, avail / placed.w, bare ? 130 / placed.h : 1));
    }));
  }
  drawPreview();
  preview.redraw = drawPreview;
  return preview;
}
function paintWidget(cv, w, dpW, dpH, k) {
  const dpr = devicePixelRatio || 1, W = dpW * k, H = dpH * k;
  cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); cv.style.width = W + 'px'; cv.style.height = H + 'px';
  const c = cv.getContext('2d');
  c.scale(dpr, dpr);
  const pair = w.pair || S.settings.light, fg = pair.bg, sh = parseInt(pair.fg.slice(1), 16);
  const rgba = a => `rgba(${sh >> 16},${sh >> 8 & 255},${sh & 255},${a})`;
  const pad = Math.min(12, Math.min(dpW, dpH) * .06) * k, innerW = W - 2 * pad, innerH = H - 2 * pad;
  const now = new Date(), time = fmtTime(now).replace(/ [ap]m$/, '');
  const tf = z => `300 ${z}px Newsreader`, df = z => `italic 400 ${z}px Newsreader`;
  c.font = tf(100);
  const timeW = c.measureText(S.settings.h24 ? '00:00' : '10:00').width / 100, capH = c.measureText('0').actualBoundingBoxAscent / 100;
  const opts = { weekday: 'long', day: 'numeric', month: 'long' }, lines = [];
  if (w.date) lines.push({ text: now.toLocaleDateString(undefined, opts), widest: new Date(2026, 8, 30).toLocaleDateString(undefined, opts), rel: .19, gap: .42, alpha: 1 });
  const n = w.next && upcoming(14)[0];
  if (n) lines.push({ text: alarmLine(n.wake), widest: alarmLine(n.wake), rel: .14, gap: .07, alpha: 200 / 255 });
  c.font = df(100);
  for (const l of lines) {
    l.width = Math.max(c.measureText(l.text).width, c.measureText(l.widest).width) / 100;
    const mm = c.measureText('Hg'); l.asc = mm.fontBoundingBoxAscent / 100; l.desc = mm.fontBoundingBoxDescent / 100;
  }
  let timeSize;
  for (;;) {   // the biggest time that fits with its lines; a line too small to read is left out
    let hh = capH; for (const l of lines) hh += l.gap + l.rel * (l.asc + l.desc);
    const t = Math.min(innerW * .97 / timeW, innerH / hh);
    let ok = true;
    for (const l of lines) { l.size = Math.min(t * l.rel, innerW * .97 / l.width); if (l.size < 10 * k) ok = false; }
    if (ok || !lines.length) { timeSize = t; break; }
    lines.pop();
  }
  const size = w.size || 1; timeSize *= size; lines.forEach(l => l.size *= size);
  c.textAlign = w.align === 'left' ? 'left' : w.align === 'right' ? 'right' : 'center';
  const x = w.align === 'left' ? pad : w.align === 'right' ? W - pad : W / 2;
  const digitsH = capH * timeSize;
  let block = digitsH; lines.forEach(l => { block += l.gap * timeSize + (l.asc + l.desc) * l.size; });
  let y = pad + (innerH - block) * (w.vpos || 0) + digitsH;
  const shadow = (on, color, blur, dy) => { c.shadowColor = on ? color : 'transparent'; c.shadowBlur = on ? blur * 2 : 0; c.shadowOffsetY = on ? dy : 0; };
  c.fillStyle = fg; c.font = tf(timeSize);
  shadow(w.shadow > 0, rgba(.25 + .6 * w.shadow), timeSize * (.02 + .06 * w.shadow), timeSize * .012);
  c.fillText(time, x, y);
  const ls = w.lineShadow ?? w.shadow;
  for (const l of lines) {
    const top = y + l.gap * timeSize;
    c.font = df(l.size); c.globalAlpha = l.alpha;
    shadow(ls > 0, rgba(Math.min(1, .35 + .65 * ls)), Math.max(2 * k, l.size * (.2 + .8 * ls)), l.size * .06);
    c.fillText(l.text, x, top + l.asc * l.size);
    if (ls > .6) c.fillText(l.text, x, top + l.asc * l.size);   // twice: a denser shadow, as the widget
    y = top + (l.asc + l.desc) * l.size;
  }
  c.globalAlpha = 1;
}
// The analog clock as AnalogWidget.java draws it (keep them in step): in the sleep dial's style, a round
// face marked by small dots or 12 3 6 9, two fine hands with pointed tips, the date small above six.
function paintAnalog(cv, a, dpW, dpH, k) {
  const dpr = devicePixelRatio || 1, W = dpW * k, H = dpH * k;
  cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); cv.style.width = W + 'px'; cv.style.height = H + 'px';
  const c = cv.getContext('2d');
  c.scale(dpr, dpr);
  const pair = a.pair || S.settings.widget.pair || S.settings.light, fg = pair.bg, sh = parseInt(pair.fg.slice(1), 16);
  const pad = Math.min(12, Math.min(dpW, dpH) * .06) * k, innerW = W - 2 * pad, innerH = H - 2 * pad;
  const side = Math.min(innerW, innerH) * (a.size || 1), R = side / 2;
  const cx = a.align === 'left' ? pad + R : a.align === 'right' ? W - pad - R : W / 2;
  const cy = pad + (innerH - side) * (a.vpos ?? .5) + R;
  const shadow = (blur = R * (.02 + .07 * a.shadow)) => {
    c.shadowColor = a.shadow > 0 ? `rgba(${sh >> 16},${sh >> 8 & 255},${sh & 255},${.25 + .6 * a.shadow})` : 'transparent';
    c.shadowBlur = a.shadow > 0 ? blur * 2 : 0; c.shadowOffsetY = a.shadow > 0 ? R * .015 : 0;
  };
  shadow();
  c.fillStyle = c.strokeStyle = fg;
  // As the sleep dial: a hairline rim, the hours as small dots outside it (a little larger at the quarters,
  // a four-pointed star at twelve), and two fine hands from the middle, each ending in a pointed blade.
  const RIM = .72, MARK = .88;
  if (a.ring) {
    c.globalAlpha = 170 / 255; c.lineWidth = Math.max(1, R * .012);
    c.beginPath(); c.arc(cx, cy, R * RIM, 0, 2 * Math.PI); c.stroke(); c.globalAlpha = 1;
  }
  const dot = (x, y, r) => { c.beginPath(); c.arc(x, y, r, 0, 2 * Math.PI); c.fill(); };
  const star = (x, y, r) => {
    const q = r * .26; c.beginPath();
    [[0, -r], [q, -q], [r, 0], [q, q], [0, r], [-q, q], [-r, 0], [-q, -q]].forEach(([dx, dy], i) => c[i ? 'lineTo' : 'moveTo'](x + dx, y + dy));
    c.closePath(); c.fill();
  };
  const numerals = a.marks === 'numerals';
  if (a.marks !== 'none') for (let h = 0; h < 12; h++) {
    const sx = Math.sin(Math.PI * 2 * h / 12), sy = -Math.cos(Math.PI * 2 * h / 12), x = cx + sx * R * MARK, y = cy + sy * R * MARK;
    if (numerals && h % 3 === 0) {
      const t = String(h || 12);
      c.font = `300 ${R * .22}px Newsreader`; c.textAlign = 'center';
      const m = c.measureText(t);
      c.fillText(t, x, y + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
    } else if (h === 0) star(x, y, R * .07);
    else dot(x, y, R * (h % 3 ? .016 : .03));
  }
  const now = new Date();
  if (a.date) {
    shadow(Math.max(2, R * (.03 + .08 * a.shadow)));
    c.globalAlpha = 210 / 255; c.font = `italic 400 ${R * .13}px Newsreader`; c.textAlign = 'center';
    c.fillText(now.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' }), cx, cy + R * .4);
    c.globalAlpha = 1; shadow();
  }
  // a hand: a fine line to len, then a slim pointed blade on past it
  const hand = (turn, len, width) => {
    const ux = Math.sin(turn * 2 * Math.PI), uy = -Math.cos(turn * 2 * Math.PI), at = (r, side) => [cx + ux * r - uy * side, cy + uy * r + ux * side];
    c.lineWidth = width; c.lineCap = 'round';
    c.beginPath(); c.moveTo(cx, cy); c.lineTo(...at(len, 0)); c.stroke();
    c.beginPath(); c.moveTo(...at(len - R * .01, 0)); c.lineTo(...at(len + R * .04, R * .028)); c.lineTo(...at(len + R * .13, 0)); c.lineTo(...at(len + R * .04, -R * .028));
    c.closePath(); c.fill();
  };
  const m = now.getMinutes();
  hand((now.getHours() % 12 + m / 60) / 12, R * .42, Math.max(1.2, R * .02));
  hand(m / 60, R * RIM, Math.max(1, R * .014));
  dot(cx, cy, Math.max(1.5, R * .025));
}

// The widgets: a page listing both clocks, each with a small live preview, opening its own page.
function openWidgets() {
  sheet(inner => {
    const card = (kind, name, summary, open) => el('button', { class: 'wcard', onclick: open },
      widgetPreview(kind, true), el('span', { class: 'wcard-name' }, el('span', {}, name), el('span', { class: 'fold-sum' }, summary)));
    inner.append(
      el('button', { class: 'back', onclick: openSettings }, '‹ Widgets'),
      card('widget', 'Clock', 'the time in words and numbers →', openWidget),
      card('analog', 'Analog clock', 'hands and dots →', openAnalog),
      el('p', { class: 'note' }, 'To add one, hold the home screen and choose Widgets, then Time. Tapping either opens your alarms.'),
      el('div', { class: 'btns' }, el('button', { class: 'pill main', onclick: openSettings }, 'Done')));
  });
}
function openAnalog() {
  const a = S.settings.analog;
  const preview = widgetPreview('analog'), box = el('div');
  const redraw = () => { save(); preview.redraw(); };
  function draw() {
    preview.redraw();
    box.replaceChildren(
      el('h3', {}, 'Marks'),
      seg([['dots', 'Dots'], ['numerals', '12 3 6 9'], ['none', 'None']], a.marks, k => { a.marks = k; redraw(); }),
      field('Ring', toggleBtn(a.ring, v => { a.ring = v; redraw(); })),
      field('Date', toggleBtn(a.date, v => { a.date = v; redraw(); })),
      slider('Size', 40, 100, 5, Math.round((a.size || 1) * 100), v => v === 100 ? 'fills the widget' : v + '%', v => { a.size = v / 100; redraw(); }),
      slider('Up / down', 0, 100, 5, Math.round((a.vpos ?? .5) * 100), v => !v ? 'at the top' : v === 100 ? 'at the bottom' : v === 50 ? 'in the middle' : v + '% down',
        v => { a.vpos = v / 100; redraw(); }),
      slider('Shadow', 0, 100, 5, Math.round(a.shadow * 100), v => v ? v + '%' : 'none', v => { a.shadow = v / 100; redraw(); }),
      el('h3', {}, 'Position'),
      seg([['left', 'Left'], ['center', 'Centre'], ['right', 'Right']], a.align, k => { a.align = k; redraw(); }),
      el('button', { class: 'settings-row small', onclick: () => openColours('analog', openAnalog) },
        el('span', {}, 'Colours'), el('span', { class: 'fold-sum' }, 'hands and shadow →')),
      el('div', { class: 'btns' }, el('button', { class: 'pill main', onclick: openWidgets }, 'Done')),
    );
  }
  sheet(inner => { inner.append(el('button', { class: 'back', onclick: openWidgets }, '‹ Analog clock'), preview, box); draw(); });
}
function openWidget() {
  const w = S.settings.widget;
  const change = () => { save(); draw(); };
  const preview = widgetPreview(), box = el('div');
  function draw() {
    preview.redraw();
    box.replaceChildren(
      field('Date', toggleBtn(w.date, v => { w.date = v; change(); })),
      field('Next alarm', toggleBtn(w.next, v => { w.next = v; change(); }), w.next && !upcoming(14).length ? 'Shows when an alarm is on' : null),
      slider('Size', 40, 100, 5, Math.round((w.size || 1) * 100), v => v === 100 ? 'fills the widget' : v + '%', v => { w.size = v / 100; save(); preview.redraw(); }),
      slider('Up / down', 0, 100, 5, Math.round((w.vpos || 0) * 100), v => !v ? 'at the top' : v === 100 ? 'at the bottom' : v === 50 ? 'in the middle' : v + '% down',
        v => { w.vpos = v / 100; save(); preview.redraw(); }),
      slider('Shadow behind the time', 0, 100, 5, Math.round(w.shadow * 100), v => v ? v + '%' : 'none', v => { w.shadow = v / 100; save(); preview.redraw(); }),
      slider('Shadow behind the date and alarm', 0, 100, 5, Math.round((w.lineShadow ?? w.shadow) * 100), v => v ? v + '%' : 'none',
        v => { w.lineShadow = v / 100; save(); preview.redraw(); }),
      el('h3', {}, 'Position'),
      seg([['left', 'Left'], ['center', 'Centre'], ['right', 'Right']], w.align, k => { w.align = k; change(); }),
      el('button', { class: 'settings-row small', onclick: () => openColours('widget', openWidget) },
        el('span', {}, 'Colours'), el('span', { class: 'fold-sum' }, 'text and shadow →')),
      el('div', { class: 'btns' }, el('button', { class: 'pill main', onclick: openWidgets }, 'Done')),
    );
  }
  sheet(inner => { inner.append(el('button', { class: 'back', onclick: openWidgets }, '‹ Clock'), preview, box); draw(); });
}
function openSettings() {
  const s = S.settings;
  sheet(box => {
    box.append(
      el('button', { class: 'settings-row', onclick: () => openColours('light', openSettings) }, el('span', {}, 'Colours'),
        el('span', { class: 'fold-sum' }, 'day, night, widgets →')),
      fold('Clock', () => (s.h24 ? '24-hour' : '12-hour'), body => body.append(
        field('24-hour', toggleBtn(s.h24, v => { s.h24 = v; save(); })),
        slider('Timer volume', 10, 100, 5, Math.round(s.timerVolume * 100), v => v + '%', v => { s.timerVolume = v / 100; save(); }))),
      el('button', { class: 'settings-row', onclick: openWidgets }, el('span', {}, 'Widgets'),
        el('span', { class: 'fold-sum' }, 'clock, analog →')),
      el('div', { class: 'btns' }, el('button', { class: 'pill main', onclick: closeSheet }, 'Done')),
      G ? el('p', { class: 'note', style: 'text-align:center' }, 'Time ' + G.app.version.name) : '',
    );
  });
}
$('#open-settings').onclick = openSettings;

// ------------------------------------------------------------------ other apps asking (set alarm / timer)

function handleIntent() {
  const it = G && G.alarms.request();
  if (!it) return;
  if (it.action === 'SET_ALARM' && it.hour != null) {
    const days = (it.days || []).map(d => d - 1);   // Calendar.SUNDAY = 1
    const a = newAlarm({ time: pad2(it.hour) + ':' + pad2(it.minutes || 0), days, label: it.message || '' });
    if (it.skipUi) { S.alarms.push(a); sync(); show('alarm'); renderAlarms(); toast(a); }
    else { show('alarm'); editAlarm(null, a); }
  } else if (it.action === 'SET_TIMER' && it.length > 0) {
    S.timer.dur = it.length * 1000; S.timer.left = 0; typed = '';
    S.timer.end = Date.now() + S.timer.dur; sync(); refreshSchedule(); show('timer'); renderTimer(true); timerAccess();
  } else if (it.action === 'SET_TIMER' || it.action === 'SHOW_TIMERS') show('timer');
  else if (it.action === 'SHOW_ALARMS' || it.action === 'SET_ALARM') show('alarm');
}


// ------------------------------------------------------------------ loop

if (G) { G.on('alarm', checkDue); G.on('intent', handleIntent); }
function calm() { endRing(); if (G && !R) { G.screen.brightness(-1); G.screen.keepOn(false); G.screen.fullscreen(false); } }
if (G) G.on('resume', () => { calm(); sync(); refreshSchedule(); applyTheme(); render(); checkDue(); handleIntent(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) endRing(); else { applyTheme(); render(); checkDue(); } });

let lastMinute = -1;
function frame() {
  const now = new Date();
  if (now.getMinutes() !== lastMinute) {
    lastMinute = now.getMinutes();
    applyTheme(); sync(); refreshSchedule();
    if (view === 'alarm') renderAlarms();
    if (view === 'sleep') renderSleep();
  }
  if (view === 'timer') renderTimer(false);
  if (view === 'watch' && S.watch.start) renderWatch(false);
  timerTick();
  if (++ticks % 5 === 0) checkDue();
}
let ticks = 0;

syncPegs();
applyTheme();
calm();
show(fromHash() || (VIEWS.includes(localStorage.getItem('time.view')) ? localStorage.getItem('time.view') : 'alarm'));
sync(); refreshSchedule();
handleIntent();
checkDue();
setInterval(frame, 200);
// Stopwatch hundredths: animation frames while it is on screen and running.
(function fast() { if (view === 'watch' && S.watch.start) renderWatch(false); requestAnimationFrame(fast); })();
pushWidget();
