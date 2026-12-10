'use strict';
// One running document. `text` is the whole thing; `times[i]` is the minute (epoch / 60000)
// at which character i was typed. Only the tail written inside the chosen period is shown
// (and editable) in the textarea: text = hidden prefix + ta.value.

const KEY = 'scratchpad.v1';
const MEMO = /🎙 voice memo (\d+:\d\d) #([a-z0-9]{6})/g;
const DAY = 864e5;

const $ = (id) => document.getElementById(id);
const ta = $('ta'), mirror = $('mirror'), gutter = $('gutter'), memosEl = $('memos');
const when = $('when'), mic = $('mic'), cancelBtn = $('cancel'), earlier = $('earlier');

const nowMin = () => Math.floor(Date.now() / 60000);
let text = '', times = [], hidden = 0, period = '7d', lastShown = Date.now();

// ---------- storage ----------
function load() {
  try {
    const d = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (d && typeof d.text === 'string') {
      text = d.text;
      times = [];
      for (const [m, n] of d.runs || []) for (let i = 0; i < n; i++) times.push(m);
    }
  } catch (e) { console.warn('load', e); }
  const m = nowMin();
  if (times.length > text.length) times.length = text.length;
  while (times.length < text.length) times.push(m);
}
let saveTimer = 0;
function save() {
  clearTimeout(saveTimer); saveTimer = 0;
  const runs = [];
  for (const t of times) {
    const r = runs[runs.length - 1];
    if (r && r[0] === t) r[1]++; else runs.push([t, 1]);
  }
  try { localStorage.setItem(KEY, JSON.stringify({ text, runs })); }
  catch (e) { flash('Could not save: storage full'); }
}
const saveSoon = () => { clearTimeout(saveTimer); saveTimer = setTimeout(save, 400); };
// Notes older than a month go by themselves: a line is deleted once nothing on it was written in the
// last 30 days (the Month view). Voice memos on those lines go with them (sweepMemos).
function prune() {
  const cut = cutoff('30d');
  let keepText = '', keepTimes = [], start = 0;
  for (let i = 0; i <= text.length; i++) {
    if (i < text.length && text[i] !== '\n') continue;
    const end = Math.min(i + 1, text.length);   // the line with its newline
    let newest = -Infinity;
    for (let j = start; j < end; j++) if (times[j] > newest) newest = times[j];
    if (newest >= cut) { keepText += text.slice(start, end); keepTimes.push(...times.slice(start, end)); }
    start = end;
  }
  if (keepText.length === text.length) return false;
  text = keepText; times = keepTimes;
  undoStack.length = 0; undoBtn.hidden = true;   // undo can't bring back what has gone
  save();
  return true;
}

let dbp;
function db() {
  return dbp ||= new Promise((res, rej) => {
    const r = indexedDB.open('scratchpad', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('memos', { keyPath: 'id' });
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function idb(mode, fn) {
  const d = await db();
  return new Promise((res, rej) => {
    const tx = d.transaction('memos', mode);
    const q = fn(tx.objectStore('memos'));
    tx.oncomplete = () => res(q && q.result);
    tx.onerror = () => rej(tx.error);
  });
}

// ---------- periods ----------
function cutoff(p) {
  const d = new Date(); d.setHours(0, 0, 0, 0);
  const days = { today: 0, '3d': 2, '7d': 6, '30d': 29 }[p];
  return days === undefined ? -Infinity : Math.floor((d.getTime() - days * DAY) / 60000);
}
const ORDER = ['today', '3d', '7d', '30d', 'all'];
const LABEL = { today: 'today', '3d': '3 days', '7d': 'week', '30d': 'month', all: 'everything' };

// Hide the leading lines that were started before the period began.
function computeHidden() {
  const c = cutoff(period);
  let pos = 0;
  while (pos < text.length) {
    let end = text.indexOf('\n', pos);
    if (end < 0) end = text.length;
    const t = end > pos ? times[pos] : (end < text.length ? times[end] : Infinity);
    if (t >= c) break;
    if (end === text.length) {                 // everything is old: start a fresh line
      text += '\n'; times.push(times[times.length - 1] ?? nowMin());
      pos = text.length; break;
    }
    pos = end + 1;
  }
  hidden = pos;
  ta.value = text.slice(hidden);
  for (const b of document.querySelectorAll('#periods button')) b.setAttribute('aria-pressed', b.dataset.p === period);
  if (hidden > 0) {
    const n = text.slice(0, hidden).split('\n').length - 1;
    const next = ORDER[ORDER.indexOf(period) + 1];
    earlier.textContent = `${n} earlier line${n === 1 ? '' : 's'} · show ${LABEL[next]}`;
    earlier.dataset.p = next;
    earlier.hidden = false;
  } else earlier.hidden = true;
}
function setPeriod(p, keepScroll) {
  period = p;
  computeHidden();
  layout();
  if (!keepScroll) toEnd();
}
$('periods').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (b) setPeriod(b.dataset.p);
});
earlier.addEventListener('click', () => setPeriod(earlier.dataset.p, true));

// ---------- editing ----------
// Keep each voice-memo token alone on its own line, so its play chip can cover it.
function isolateMemos(v, caret) {
  let out = '', last = 0;
  for (const m of v.matchAll(MEMO)) {
    const a = m.index, b = a + m[0].length;
    out += v.slice(last, a);
    if (a > 0 && v[a - 1] !== '\n') { out += '\n'; if (caret > a) caret++; }
    out += m[0];
    if (b < v.length && v[b] !== '\n') { out += '\n'; if (caret > b) caret++; }
    last = b;
  }
  if (!last) return [v, caret];
  return [out + v.slice(last), caret];
}

function applyEdit(newVisible) {
  const old = text.slice(hidden);
  let p = 0;
  const max = Math.min(old.length, newVisible.length);
  while (p < max && old.charCodeAt(p) === newVisible.charCodeAt(p)) p++;
  let s = 0;
  while (s < max - p && old.charCodeAt(old.length - 1 - s) === newVisible.charCodeAt(newVisible.length - 1 - s)) s++;
  const added = newVisible.length - p - s;
  const m = nowMin();
  times.splice(hidden + p, old.length - p - s, ...new Array(added).fill(m));
  text = text.slice(0, hidden) + newVisible;
}

// ---------- undo ----------
// A snapshot of the whole document before each burst of typing (or each erase / memo), newest last.
const undoStack = [];
let lastTyped = 0;
const undoBtn = $('undo');
function snapshot(caret) {
  undoStack.push({ text, times: times.slice(), caret: caret ?? ta.selectionStart, hidden });
  if (undoStack.length > 200) undoStack.shift();
  undoBtn.hidden = false;
}
function undo() {
  const u = undoStack.pop();
  if (!u) return;
  text = u.text; times = u.times;
  computeHidden();
  const caret = Math.max(0, Math.min(ta.value.length, u.caret - (hidden - u.hidden)));
  ta.focus({ preventScroll: true });
  ta.setSelectionRange(caret, caret);
  lastTyped = 0;
  undoBtn.hidden = !undoStack.length;
  save(); layout(); showWhen();
}
undoBtn.addEventListener('pointerdown', (e) => e.preventDefault());   // keep the keyboard up
undoBtn.addEventListener('click', undo);

let prevCaret = 0;   // where the cursor was before this edit (selectionchange comes after input)
document.addEventListener('selectionchange', () => { if (document.activeElement === ta) prevCaret = ta.selectionStart; });
ta.addEventListener('input', () => {
  const now = Date.now();
  if (now - lastTyped > 1500) snapshot(prevCaret);   // `text` is still the state before this edit
  lastTyped = now;
  const [v, caret] = isolateMemos(ta.value, ta.selectionStart);
  if (v !== ta.value) { ta.value = v; ta.setSelectionRange(caret, caret); }
  applyEdit(ta.value);
  saveSoon();
  layout();
  if (ta.selectionEnd === ta.value.length) scrollBottom();
  showWhen();
});

// ---------- layout: mirror, margin times, memo chips ----------
const pad2 = (n) => String(n).padStart(2, '0');
const hm = (d) => `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
const dayKey = (d) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
function dayName(d) {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const diff = Math.round((today - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / DAY);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yest.';
  if (diff < 7) return d.toLocaleDateString(undefined, { weekday: 'short' });
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}
function longTime(min) {
  const d = new Date(min * 60000);
  const ago = nowMin() - min;
  if (ago < 1) return 'just now';
  if (ago < 60) return `${ago} min ago · ${hm(d)}`;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const date = d >= today ? 'today' : d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short',
    year: d.getFullYear() === today.getFullYear() ? undefined : 'numeric' });
  return `${date} · ${hm(d)}`;
}

let rafId = 0;
function layout() { if (!rafId) rafId = requestAnimationFrame(doLayout); }
function doLayout() {
  rafId = 0;
  const v = ta.value;
  const lines = v.split('\n');
  mirror.textContent = '';
  const frag = document.createDocumentFragment();
  for (const l of lines) {
    const d = document.createElement('div');
    d.textContent = l || '​';
    frag.appendChild(d);
  }
  mirror.appendChild(frag);
  ta.style.height = mirror.offsetHeight + 'px';

  gutter.textContent = ''; memosEl.textContent = '';
  const rows = mirror.children;
  let pos = 0, lastStamp = -Infinity, lastDay = '';
  lines.forEach((l, i) => {
    const start = hidden + pos;
    pos += l.length + 1;
    if (!l.length) return;
    const top = rows[i].offsetTop;
    const t = times[start];
    const d = new Date(t * 60000);
    const dk = dayKey(d);
    const newDay = dk !== lastDay;
    if (newDay || t - lastStamp >= 20) {
      const st = document.createElement('div');
      st.className = 'stamp' + (newDay ? ' day' : '');
      st.style.top = top + 'px';
      if (newDay) { const b = document.createElement('b'); b.textContent = dayName(d); st.appendChild(b); }
      st.appendChild(document.createTextNode(hm(d)));
      gutter.appendChild(st);
      if (newDay && lastDay) {
        const r = document.createElement('div'); r.className = 'rule'; r.style.top = (top - 1) + 'px';
        memosEl.appendChild(r);
      }
      lastStamp = t; lastDay = dk;
    }
    MEMO.lastIndex = 0;
    const m = MEMO.exec(l);
    if (m && m.index === 0) memosEl.appendChild(memoChip(m[2], m[1], top, t));
  });
}

// ---------- voice memos: playback ----------
let player = null; // {id, audio, url, chip}
function memoChip(id, dur, top, t) {
  const el = document.createElement('div');
  el.className = 'memo'; el.style.top = top + 'px'; el.dataset.id = id;
  el.innerHTML = `<button class="play"><span class="bar"></span>
    <svg viewBox="0 0 16 16"><path d="M4 2.5v11l9-5.5z"/></svg>
    <span>Voice memo · ${dur}</span></button><button class="del" aria-label="Delete memo">✕</button>`;
  if (player && player.id === id) { player.chip = el; setPlayIcon(el, !player.audio.paused); }
  el.querySelector('.play').onclick = () => togglePlay(id, el);
  const del = el.querySelector('.del');
  del.onclick = () => {
    if (!del.classList.contains('sure')) {
      del.classList.add('sure'); del.textContent = 'Delete';
      setTimeout(() => { if (del.isConnected) { del.classList.remove('sure'); del.textContent = '✕'; } }, 3000);
      return;
    }
    deleteMemo(id);
  };
  return el;
}
function setPlayIcon(chip, playing) {
  const p = chip && chip.querySelector('svg path');
  if (p) p.setAttribute('d', playing ? 'M4 2.5h3v11H4zM9 2.5h3v11H9z' : 'M4 2.5v11l9-5.5z');
}
function stopPlayer() {
  if (!player) return;
  player.audio.pause(); URL.revokeObjectURL(player.url);
  setPlayIcon(player.chip, false);
  const bar = player.chip && player.chip.querySelector('.bar'); if (bar) bar.style.width = '0';
  player = null;
}
async function togglePlay(id, chip) {
  if (player && player.id === id) {
    if (player.audio.paused) player.audio.play(); else player.audio.pause();
    return;
  }
  stopPlayer();
  const rec = await idb('readonly', (s) => s.get(id)).catch(() => null);
  if (!rec) { flash('This memo’s audio is missing'); return; }
  const url = URL.createObjectURL(rec.blob);
  const audio = new Audio(url);
  player = { id, audio, url, chip };
  audio.onplay = () => setPlayIcon(player && player.chip, true);
  audio.onpause = () => player && setPlayIcon(player.chip, false);
  audio.onended = stopPlayer;
  audio.ontimeupdate = () => {
    const bar = player && player.chip && player.chip.querySelector('.bar');
    if (bar) bar.style.width = Math.min(100, audio.currentTime / Math.max(rec.dur, 0.1) * 100) + '%';
  };
  audio.play().catch(() => { flash('Could not play this memo'); stopPlayer(); });
}
function deleteMemo(id) {
  if (player && player.id === id) stopPlayer();
  snapshot(); lastTyped = 0;
  const v = ta.value;
  MEMO.lastIndex = 0;
  for (const m of v.matchAll(MEMO)) {
    if (m[2] !== id) continue;
    let a = m.index, b = a + m[0].length;
    if (v[b] === '\n') b++; else if (a > 0 && v[a - 1] === '\n') a--;
    ta.value = v.slice(0, a) + v.slice(b);
    applyEdit(ta.value);
    break;
  }
  save(); layout();
}
// Audio no longer in the document (erased, then the app closed so undo is gone) is cleared on start.
async function sweepMemos() {
  const used = new Set(Array.from(text.matchAll(MEMO), (m) => m[2]));
  const keys = await idb('readonly', (s) => s.getAllKeys()).catch(() => []);
  const gone = (keys || []).filter((k) => !used.has(k));
  if (gone.length) idb('readwrite', (s) => { gone.forEach((k) => s.delete(k)); }).catch(() => {});
}

// ---------- voice memos: recording ----------
let rec = null; // {mr, stream, chunks, start, startMin, timer, discard}
const fmtDur = (s) => `${Math.floor(s / 60)}:${pad2(Math.floor(s % 60))}`;
async function startRec() {
  stopPlayer();
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
  catch (e) { flash('Microphone not allowed'); return; }
  const type = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4']
    .find((t) => window.MediaRecorder && MediaRecorder.isTypeSupported(t));
  let mr;
  try { mr = new MediaRecorder(stream, type ? { mimeType: type } : undefined); }
  catch (e) { stream.getTracks().forEach((t) => t.stop()); flash('Recording is not supported here'); return; }
  rec = { mr, stream, chunks: [], start: performance.now(), startMin: nowMin(), discard: false };
  mr.ondataavailable = (e) => { if (e.data && e.data.size) rec.chunks.push(e.data); };
  mr.onstop = finishRec;
  mr.start(1000);
  mic.classList.add('on'); mic.setAttribute('aria-label', 'Stop recording');
  cancelBtn.hidden = false; undoBtn.hidden = true;
  when.className = 'rec';
  const tick = () => { when.textContent = '● ' + fmtDur((performance.now() - rec.start) / 1000); };
  tick(); rec.timer = setInterval(tick, 250);
  if (window.genie) genie.screen.keepOn(true);
}
function stopRec(discard) {
  if (!rec || rec.mr.state === 'inactive') return;
  rec.discard = discard;
  rec.dur = (performance.now() - rec.start) / 1000;
  rec.mr.stop();
}
async function finishRec() {
  const r = rec; rec = null;
  clearInterval(r.timer);
  r.stream.getTracks().forEach((t) => t.stop());
  mic.classList.remove('on'); mic.setAttribute('aria-label', 'Record a voice memo');
  cancelBtn.hidden = true; undoBtn.hidden = !undoStack.length; when.className = ''; when.textContent = '';
  if (window.genie) genie.screen.keepOn(false);
  if (r.discard || !r.chunks.length || r.dur < 0.5) { if (!r.discard) flash('Too short, not kept'); return; }
  const blob = new Blob(r.chunks, { type: r.mr.mimeType || r.chunks[0].type });
  const id = Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join('');
  try { await idb('readwrite', (s) => s.put({ id, blob, dur: r.dur, at: r.startMin * 60000 })); }
  catch (e) { flash('Could not save the memo'); return; }
  insertMemo(`🎙 voice memo ${fmtDur(r.dur)} #${id}`, r.startMin);
}
function insertMemo(token, minute) {
  snapshot(); lastTyped = 0;
  let v = ta.value;
  const lead = v.length && !v.endsWith('\n') ? '\n' : '';
  ta.value = v + lead + token + '\n';
  applyEdit(ta.value);
  for (let i = text.length - token.length - 1; i < text.length - 1; i++) times[i] = minute;
  save(); layout(); toEnd();
}
mic.addEventListener('click', () => { if (rec) stopRec(false); else startRec(); });
cancelBtn.addEventListener('click', () => stopRec(true));

// ---------- the "when was this written" line ----------
let flashTimer = 0;
function flash(msg) {
  clearTimeout(flashTimer);
  when.textContent = msg;
  flashTimer = setTimeout(() => { flashTimer = 0; showWhen(); }, 3500);
}
function showWhen() {
  if (rec || flashTimer) return;
  if (document.activeElement !== ta) { when.textContent = ''; return; }
  const v = ta.value;
  let i = ta.selectionStart;
  if (i > 0 && v[i - 1] !== '\n') i--;              // the word just before the cursor
  else if (i >= v.length || v[i] === '\n') { when.textContent = ''; return; }
  const t = times[hidden + i];
  when.textContent = t >= nowMin() - 1 ? '' : 'Written ' + longTime(t);
}
document.addEventListener('selectionchange', showWhen);
ta.addEventListener('blur', () => setTimeout(showWhen, 0));

// ---------- open straight into typing ----------
function scrollBottom() { window.scrollTo(0, document.documentElement.scrollHeight); }
function toEnd() {
  ta.focus({ preventScroll: true });
  const n = ta.value.length;
  ta.setSelectionRange(n, n);
  requestAnimationFrame(() => requestAnimationFrame(scrollBottom));
  if (window.genie) genie.screen.showKeyboard();
}
// A new visit after a pause starts on its own line, so it gets its own time in the margin.
function freshLine() {
  if (text.length && !text.endsWith('\n')) {
    text += '\n'; times.push(nowMin()); save();
  }
}
// Tapping the empty space under the text puts the cursor at the end.
$('sheet').addEventListener('click', (e) => {
  if (e.target === ta || e.target.closest('.memo')) return;
  toEnd();
});

function wake() {
  if (window.applyTheme) applyTheme();
  if (rec || document.hidden || !$('settings').hidden) return;
  const away = Date.now() - lastShown;
  lastShown = Date.now();
  if (away > 5 * 60000) { prune(); freshLine(); period = '7d'; computeHidden(); layout(); toEnd(); sweepMemos(); }
  else if (window.genie && document.activeElement === ta) genie.screen.showKeyboard();
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    lastShown = Date.now();
    if (rec) stopRec(false);
    stopPlayer();
    save();
  } else wake();
});
// ---------- swipe a line to the left to erase it ----------
const field = $('field');
let sw = null;   // {x, y, line, row, el, dx, on}
function lineAt(y) {
  const rows = mirror.children;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (y >= r.offsetTop && y < r.offsetTop + r.offsetHeight) return i;
  }
  return -1;
}
field.addEventListener('touchstart', (e) => {
  sw = null;
  if (e.touches.length !== 1 || rec) return;
  const t = e.touches[0], box = field.getBoundingClientRect();
  const i = lineAt(t.clientY - box.top);
  if (i < 0 || !ta.value.split('\n')[i]) return;
  sw = { x: t.clientX, y: t.clientY, line: i, dx: 0, on: false, el: null };
}, { passive: true });
field.addEventListener('touchmove', (e) => {
  if (!sw) return;
  const t = e.touches[0], dx = t.clientX - sw.x, dy = t.clientY - sw.y;
  if (!sw.on) {
    if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { sw = null; return; }   // scrolling
    if (dx > -14 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    sw.on = true;
    const row = mirror.children[sw.line];
    const el = document.createElement('div');
    el.className = 'swipe';
    el.style.top = row.offsetTop + 'px'; el.style.height = row.offsetHeight + 'px';
    const under = document.createElement('div'); under.className = 'swipe-under'; under.textContent = 'Erase';
    const strip = document.createElement('div'); strip.className = 'swipe-line'; strip.textContent = row.textContent;
    const chip = memosEl.querySelector(`.memo[style*="top: ${row.offsetTop}px"]`);
    if (chip) { strip.textContent = ''; strip.appendChild(chip.cloneNode(true)); strip.classList.add('is-memo'); }
    el.append(under, strip);
    memosEl.appendChild(el);
    sw.el = el; sw.strip = strip; sw.under = under;
    if (navigator.vibrate) navigator.vibrate(1);
  }
  e.preventDefault();
  sw.dx = Math.min(0, dx);
  sw.strip.style.transform = `translateX(${sw.dx}px)`;
  sw.under.classList.toggle('go', -sw.dx > eraseAt());
}, { passive: false });
const eraseAt = () => Math.min(140, field.clientWidth * 0.35);
function endSwipe(e) {
  if (!sw) return;
  const s = sw; sw = null;
  if (!s.on) return;
  if (e && e.cancelable) e.preventDefault();      // no tap, so the cursor stays where it was
  if (-s.dx > eraseAt()) {
    s.strip.style.transition = 'transform .16s ease-in';
    s.strip.style.transform = `translateX(${-field.clientWidth - 40}px)`;
    setTimeout(() => { s.el.remove(); eraseLine(s.line); }, 160);
  } else {
    s.strip.style.transition = 'transform .18s ease-out';
    s.strip.style.transform = 'translateX(0)';
    setTimeout(() => s.el.remove(), 180);
  }
}
field.addEventListener('touchend', endSwipe, { passive: false });
field.addEventListener('touchcancel', () => endSwipe(null));
function eraseLine(i) {
  const v = ta.value, lines = v.split('\n');
  if (i >= lines.length) return;
  let a = 0;
  for (let k = 0; k < i; k++) a += lines[k].length + 1;
  let b = a + lines[i].length;
  if (v[b] === '\n') b++; else if (a > 0) a--;
  const caret = ta.selectionStart;
  snapshot(caret); lastTyped = 0;
  const chip = lines[i].match(/#([a-z0-9]{6})$/);
  if (chip && player && player.id === chip[1]) stopPlayer();
  ta.value = v.slice(0, a) + v.slice(b);
  applyEdit(ta.value);
  const c = caret > b ? caret - (b - a) : Math.min(caret, a);
  ta.setSelectionRange(c, c);
  save(); layout(); showWhen();
}

window.addEventListener('pagehide', save);
window.addEventListener('genie:resume', wake);
window.addEventListener('resize', layout);

window.scratchFocus = () => { layout(); toEnd(); };
load();
prune();
freshLine();
computeHidden();
doLayout();
toEnd();
sweepMemos();
