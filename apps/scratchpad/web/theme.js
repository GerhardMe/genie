'use strict';
// Light and dark themes, like Time's: each is two colours (background, text) that can be changed;
// which one shows follows the sleep schedule by default (dark from bedtime to wake-up).
(() => {
const KEY = 'scratchpad.settings';
const DEFAULTS = {
  theme: 'sleep',                         // system | light | dark | sleep
  light: { bg: '#ffffff', fg: '#5c5c5c' },
  dark: { bg: '#000000', fg: '#a8a8a8' },
  sleep: { bed: '23:00', wake: '07:00' },
};
const PRESETS = {
  light: [['#ffffff', '#5c5c5c'], ['#f4f1ea', '#5e5446'], ['#eef1ee', '#465448'], ['#eef1f5', '#46526a'], ['#fbefe9', '#7a4a38'], ['#ffffff', '#111111']],
  dark: [['#000000', '#a8a8a8'], ['#000000', '#d0d0d0'], ['#1c1c1c', '#a8a8a8'], ['#000000', '#a0583a'], ['#1b2230', '#9fadc6'], ['#9a9a9a', '#000000']],
};
let S;
try {
  const s = JSON.parse(localStorage.getItem(KEY) || '{}');
  S = Object.assign(structuredClone(DEFAULTS), s, {
    light: Object.assign({}, DEFAULTS.light, s.light), dark: Object.assign({}, DEFAULTS.dark, s.dark),
    sleep: Object.assign({}, DEFAULTS.sleep, s.sleep),
  });
} catch (e) { S = structuredClone(DEFAULTS); }
const save = () => localStorage.setItem(KEY, JSON.stringify(S));

const $ = (s) => document.querySelector(s);
const el = (tag, props = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v !== undefined && v !== null && v !== false) e.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null) e.append(k.nodeType ? k : document.createTextNode(k));
  return e;
};

const hm = (s) => s.split(':').map(Number);
const darkQuery = matchMedia('(prefers-color-scheme: dark)');
function inSleep(now = new Date()) {
  const [bh, bm] = hm(S.sleep.bed), [wh, wm] = hm(S.sleep.wake);
  const t = now.getHours() * 60 + now.getMinutes(), b = bh * 60 + bm, w = wh * 60 + wm;
  return b < w ? t >= b && t < w : t >= b || t < w;
}
let previewMode = null;   // while editing a theme's colours, show that theme
function isDark() {
  if (previewMode) return previewMode === 'dark';
  return S.theme === 'dark' || (S.theme === 'system' && darkQuery.matches) || (S.theme === 'sleep' && inSleep());
}
function applyTheme() {
  const dark = isDark(), c = S[dark ? 'dark' : 'light'];
  const r = document.documentElement;
  r.classList.toggle('dark', dark);
  r.style.colorScheme = dark ? 'dark' : 'light';
  r.style.setProperty('--bg', c.bg);
  r.style.setProperty('--fg', c.fg);
}
window.applyTheme = applyTheme;
darkQuery.addEventListener('change', applyTheme);
setInterval(applyTheme, 30e3);            // bedtime and wake-up pass while the app is open
applyTheme();

// ---------- settings sheet (same pieces as Time's) ----------
function seg(options, value, onpick) {
  const box = el('div', { class: 'seg' });
  const draw = (v) => box.replaceChildren(...options.map(([k, label]) =>
    el('button', { class: k === v ? 'on' : '', onclick: () => { onpick(k); draw(k); } }, label)));
  draw(value);
  return box;
}
const field = (label, control) => el('div', { class: 'field' }, el('span', {}, label), control);
function fold(title, summary, build, onclose) {
  const wrap = el('div', { class: 'fold' });
  const sum = el('span', { class: 'fold-sum' });
  const head = el('button', { class: 'fold-head', type: 'button' }, el('span', {}, title), sum);
  const body = el('div', { class: 'fold-body' });
  const refresh = () => { sum.textContent = wrap.classList.contains('open') ? '–' : summary(); };
  head.onclick = () => {
    const opening = !wrap.classList.contains('open');
    if (opening) build(body, refresh);
    wrap.parentElement.querySelectorAll(':scope > .fold.open').forEach((f) => { if (f !== wrap) f.querySelector('.fold-head').click(); });
    wrap.classList.toggle('open', opening);
    if (!opening && onclose) onclose();
    refresh();
  };
  refresh();
  wrap.append(head, body);
  return wrap;
}
function hsl(h, sat, l) {
  const k = (n) => (n + h / 30) % 12, a = sat * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return '#' + [f(0), f(8), f(4)].map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
}
const GRID = (() => {
  const rows = [Array.from({ length: 8 }, (_, i) => hsl(0, 0, 1 - i / 7))];   // white … black
  const hues = [0, 25, 45, 90, 150, 195, 225, 280];
  for (const [sat, l] of [[.35, .93], [.4, .82], [.45, .68], [.45, .52], [.45, .36], [.4, .22], [.3, .1]])
    rows.push(hues.map((h) => hsl(h, sat, l)));
  return rows.flat();
})();
function colourEditor() {
  let mode = isDark() ? 'dark' : 'light', part = 'bg';
  previewMode = mode; applyTheme();
  const wrap = el('div');
  const draw = () => {
    const c = S[mode];
    const set = (v) => { c[part] = v.toLowerCase(); save(); applyTheme(); draw(); };
    const hex = el('input', { type: 'text', value: c[part], maxlength: 7, spellcheck: 'false', style: 'width:110px;font-variant-numeric:tabular-nums' });
    hex.onchange = () => { const v = hex.value.trim(); if (/^#?[0-9a-f]{6}$/i.test(v)) set(v[0] === '#' ? v : '#' + v); else hex.value = c[part]; };
    wrap.replaceChildren(
      seg([['light', 'Light theme'], ['dark', 'Dark theme']], mode, (k) => { mode = k; previewMode = k; applyTheme(); draw(); }),
      el('div', { class: 'gap' }),
      seg([['bg', 'Background'], ['fg', 'Text']], part, (k) => { part = k; draw(); }),
      el('div', { class: 'grid' }, ...GRID.map((g) => el('button', {
        class: g === c[part] ? 'on' : '', style: 'background:' + g, 'aria-label': g, onclick: () => set(g),
      }))),
      field('Exact colour', hex),
      el('h3', {}, 'Or a ready pair'),
      el('div', { class: 'swatches' }, ...PRESETS[mode].map(([bg, fg]) => el('button', {
        class: c.bg + c.fg === bg + fg ? 'on' : '', style: `background:${bg};color:${fg};border-color:${fg}55`,
        'aria-label': bg + ' ' + fg, onclick: () => { c.bg = bg; c.fg = fg; save(); applyTheme(); draw(); },
      }, 'Aa'))),
    );
  };
  draw();
  return wrap;
}
const themeName = { system: 'System', light: 'Light', dark: 'Dark', sleep: 'By sleep schedule' };
function openSettings() {
  const box = $('#settings-in');
  box.replaceChildren(
    fold('Theme', () => themeName[S.theme] + ' · ' + (isDark() ? 'dark' : 'light') + ' now', (body, refresh) => body.replaceChildren(
      seg(Object.entries(themeName), S.theme, (k) => { S.theme = k; previewMode = null; save(); applyTheme(); refresh(); }),
      el('p', { class: 'note' }, 'By sleep schedule: dark from bedtime to wake-up.'))),
    fold('Colours', () => '', (body) => body.replaceChildren(colourEditor()), () => { previewMode = null; applyTheme(); }),
    fold('Sleep', () => S.sleep.bed + ' – ' + S.sleep.wake, (body) => {
      const bed = el('input', { type: 'time', value: S.sleep.bed }), wake = el('input', { type: 'time', value: S.sleep.wake });
      bed.onchange = () => { S.sleep.bed = bed.value || S.sleep.bed; save(); applyTheme(); };
      wake.onchange = () => { S.sleep.wake = wake.value || S.sleep.wake; save(); applyTheme(); };
      body.replaceChildren(field('Bedtime', bed), field('Wake up', wake));
    }),
    el('div', { class: 'btns' }, el('button', { class: 'pill main', onclick: closeSettings }, 'Done')),
    window.genie ? el('p', { class: 'note', style: 'text-align:center' }, 'Scratchpad ' + genie.app.version.name) : '',
  );
  $('#settings').hidden = false;
}
function closeSettings() {
  $('#settings').hidden = true;
  previewMode = null; applyTheme();
  if (window.scratchFocus) window.scratchFocus();
}
$('#open-settings').onclick = openSettings;
$('#settings').addEventListener('click', (e) => { if (e.target.id === 'settings') closeSettings(); });
window.addEventListener('genie:back', () => { if (!$('#settings').hidden) closeSettings(); });
})();
