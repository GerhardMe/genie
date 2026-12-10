// Genie: the store's list of apps, with Install / Update / Open.
// Everything that matters for safety (downloading, checking the SHA-256 and the signing key,
// installing) and syncing happen natively in genie.store; this page shows the state and asks.
'use strict';

const $ = s => document.querySelector(s);
const el = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat().filter(k => k != null && k !== false));
  return e;
};

const G = window.genie && window.genie.store ? window.genie : null;
let S = { apps: [] };

// ------------------------------------------------------------------ state

function load() {
  S = G ? G.store.state() : { id: '', name: 'Genie', apps: [], error: 'Genie’s list appears in the installed app.' };
  render();
  if (sheetFor && $('#sheet').hidden === false) details(sheetFor, true);
}

const installed = a => a.installed >= 0;
const starred = a => (window.STARRED || []).includes(a.id);
const starFirst = (x, y) => starred(y) - starred(x);
const hasUpdate = a => installed(a) && a.installed < a.versionCode;
/** Release notes newer than what is installed (all of them for an app that isn't installed yet). */
const newNotes = a => (a.notes || []).filter(n => n.versionCode > a.installed && n.versionCode <= a.versionCode);
const fmtTime = ms => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const fmtSize = b => b >= 1e6 ? (b / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1e3)) + ' kB';

/** The heading: what matters now in large type, and when Genie last checked under it. */
function heading() {
  const n = S.apps.filter(hasUpdate).length + (S.self && S.self.installed < S.self.versionCode ? 1 : 0);
  const big = S.loading && !S.checked ? 'Checking…'
    : n ? n + (n === 1 ? ' update' : ' updates')
    : S.error && !S.checked ? 'Can’t reach the store'
    : 'All up to date';
  const small = S.loading ? 'checking now'
    : S.error ? (S.checked ? 'offline · as of ' + fmtTime(S.checked) : '')
    : S.checked ? 'checked ' + fmtTime(S.checked) : '';
  return [big, small];
}

// ------------------------------------------------------------------ actions

function install(a) {
  if (!G) return;
  const why = G.store.install(a.id);
  if (why === 'network') offline();
  else if (why === 'permission') sheet('Allow installing apps',
    [el('p', {}, `${S.name || 'Genie'} needs your permission to install apps. Turn on “Allow from this source” on the next screen, then come back.`)],
    [['Cancel'], ['Open settings', () => G.store.allowInstalls(), true]]);
}

function updateAll() {
  if (G && G.store.network()) return offline();
  for (const a of S.apps) if (hasUpdate(a) && !a.busy) install(a);
}

/** What's wrong with the connection, with a button to the setting that fixes it. */
function offline() {
  const n = G && G.store.network();
  if (!n) return;
  sheet(n.title, [el('p', {}, n.message)], n.problem === 'roaming'
    ? [['Cancel'], ['Wi-Fi', () => G.store.networkSettings('internet')], ['Roaming settings', () => G.store.networkSettings('roaming'), true]]
    : [['Cancel'], [n.problem === 'no_internet' ? 'Network settings' : 'Internet settings', () => G.store.networkSettings('internet'), true]]);
}

let sheetFor = null;
function details(id, refreshOnly) {
  const a = S.apps.find(x => x.id === id);
  if (!a) return;
  sheetFor = id;
  const facts = ['Version ' + a.versionName + (hasUpdate(a) ? ' (update available)' : ''),
    a.internet ? 'Uses the internet' : 'Works offline, no internet access',
    a.size > 0 ? fmtSize(a.size) : null].filter(Boolean);
  const main = a.busy ? [a.busy, null, false, true]
    : !installed(a) ? ['Install', () => install(a), true, false, true]   // stays open to show the progress
    : hasUpdate(a) ? ['Update', () => install(a), true, false, true]
    : ['Open', () => G && G.store.open(a.id), true];
  const actions = [['Close'], main, installed(a) ? ['Uninstall', () => G && G.store.uninstall(a.id), false, false, false, 'quiet'] : null].filter(Boolean);
  const news = installed(a) ? newNotes(a) : [];
  const body = [
    news.length ? el('div', { class: 'news' }, el('div', { class: 'sec-title' }, 'What’s new'), news.map(n => el('p', {}, n.text))) : null,
    el('p', {}, (a.description || a.summary || '').trim()),
    el('p', { class: 'facts' }, facts.join(' · ')),
    a.error ? el('p', { class: 'error' }, a.error) : null];
  sheet(a.name, body, actions, refreshOnly, a.icon + '?v=' + a.installed);
}

// ------------------------------------------------------------------ the sheet (dialogs)
// Opening it adds a history entry, so Android's Back closes it instead of leaving Genie.
// actions: 'spacer' or [label, onclick, primary, disabled, keepOpen, extra class].

function sheet(title, body, actions, refreshOnly, icon) {
  $('#s-title').textContent = title;
  const img = $('#s-icon');
  img.hidden = !icon;
  if (icon && img.getAttribute('src') !== icon) img.src = icon;
  $('#s-body').replaceChildren(...body.filter(Boolean));
  $('#s-actions').replaceChildren(...actions.map(x => x === 'spacer' ? el('span', { class: 'spacer' }) :
    el('button', { class: 'btn' + (x[2] ? ' primary' : '') + (x[5] ? ' ' + x[5] : ''), disabled: !!x[3],
      onclick: () => { if (x[1]) x[1](); if (!x[4]) closeSheet(); } }, x[0])));
  if (refreshOnly) return;
  if ($('#sheet').hidden) history.pushState({ sheet: 1 }, '');
  $('#sheet').hidden = false;
}
function closeSheet() {
  if ($('#sheet').hidden) return;
  $('#sheet').hidden = true;
  sheetFor = null;
  if (history.state && history.state.sheet) history.back();
}
addEventListener('popstate', () => { $('#sheet').hidden = true; sheetFor = null; });
$('#sheet .backdrop').onclick = closeSheet;

// ------------------------------------------------------------------ rendering
// Rows are kept and updated in place, so the progress line can glide between percentages.

const rows = new Map();

function row(a) {
  let r = rows.get(a.id);
  if (!r) {
    r = { img: el('img', { alt: '' }), name: el('div', { class: 'name' }), summary: el('div', { class: 'summary' }),
          error: el('div', { class: 'error' }), btn: el('button', { class: 'btn' }), bar: el('div', { class: 'progress' }, el('i')) };
    r.node = el('div', { class: 'app', role: 'button', tabindex: '0', onclick: e => { if (e.target !== r.btn) details(a.id); } },
      r.img, el('div', { class: 'text' }, r.name, r.summary, r.error), r.btn);
    rows.set(a.id, r);
  }
  if (r.img.getAttribute('src') !== a.icon + '?v=' + a.installed) r.img.src = a.icon + '?v=' + a.installed;
  r.name.replaceChildren(a.name, ...(starred(a) ? [el('span', { class: 'star', title: 'Recommended', 'aria-label': 'Recommended' }, '★')] : []));
  r.summary.textContent = a.summary;
  r.error.textContent = a.error || '';
  r.error.hidden = !a.error;
  const [label, primary, act] = a.busy ? [a.busy, false, null]
    : !installed(a) ? ['Install', true, () => install(a)]
    : hasUpdate(a) ? ['Update', true, () => install(a)]
    : ['Open', false, () => G && G.store.open(a.id)];
  r.btn.textContent = label;
  r.btn.className = 'btn' + (primary ? ' primary' : '') + (label === 'Update' ? ' update' : '');
  r.btn.disabled = !act;
  r.btn.onclick = act;
  const pct = a.busy && /^Downloading (\d+)%$/.exec(a.busy);
  if (a.busy) {
    if (!r.bar.isConnected) r.node.append(r.bar);
    r.bar.classList.toggle('working', !pct);
    r.bar.firstChild.style.width = pct ? pct[1] + '%' : '';
  } else r.bar.remove();
  return r.node;
}

function render() {
  $('#name').textContent = S.name || 'Genie';
  document.title = S.name || 'Genie';
  const [big, small] = heading();
  $('#headline').textContent = big;
  $('#status').textContent = small;
  if (S.loading) $('#refresh').classList.add('spin');   // stops only at the end of a full turn (below)
  const list = $('#list');
  if (!S.checked && !S.apps.length) {
    const n = G && G.store.network();
    list.replaceChildren(el('p', { class: 'note' }, S.loading ? ''
      : n ? `${n.title}. ${n.message} Genie checks again as soon as you’re back online.`
      : S.error || 'Couldn’t reach the store. Check your connection and tap ↻.'));
    return;
  }
  const out = [];
  const updates = S.apps.filter(hasUpdate);
  if (updates.length > 1) out.push(el('div', { class: 'head-act' }, el('button', { class: 'pill primary', onclick: updateAll }, 'Update all')));
  if (S.self && S.self.installed < S.self.versionCode)
    out.push(el('div', { class: 'banner' }, el('span', {}, `A new ${S.name || 'Genie'}`,
        newNotes(S.self).map(n => el('small', { class: 'note-line' }, n.text))),
      el('button', { class: 'btn primary', disabled: !!S.self.busy, onclick: () => install(S.self) }, S.self.busy || 'Update')));
  if (S.self && S.self.error) out.push(el('p', { class: 'self-error' }, S.self.error));
  // yours first (updates on top), then the rest of the store
  // starred (recommended) apps the phone doesn't have yet come first, under their own heading
  const mine = S.apps.filter(installed).sort((x, y) => hasUpdate(y) - hasUpdate(x) || starFirst(x, y));
  const picks = S.apps.filter(a => !installed(a) && starred(a));
  const more = S.apps.filter(a => !installed(a) && !starred(a));
  if (picks.length) out.push(el('div', { class: 'sec-title' }, 'Recommended'), el('div', { class: 'apps' }, picks.map(row)));
  if (mine.length) out.push(el('div', { class: 'sec-title' }, 'On this phone'), el('div', { class: 'apps' }, mine.map(row)));
  if (more.length) out.push(el('div', { class: 'sec-title' }, mine.length || picks.length ? 'More apps' : 'Apps'), el('div', { class: 'apps' }, more.map(row)));
  if (!S.apps.length) out.push(el('p', { class: 'note' }, 'No apps yet. Ask for one.'));
  for (const id of rows.keys()) if (!S.apps.some(a => a.id === id)) rows.delete(id);
  list.replaceChildren(...out);
}

// ------------------------------------------------------------------ start

// Light unless the owner chose dark (the moon in the corner); remembered on this phone.
$('#theme').onclick = () => {
  const dark = document.documentElement.classList.toggle('dark');
  try { localStorage.setItem('genie.theme', dark ? 'dark' : 'light'); } catch (e) {}
};
// The refresh arrow turns at least once, and keeps turning while Genie checks; it stops only at a full turn.
$('#refresh svg').addEventListener('animationiteration', () => { if (!S.loading) $('#refresh').classList.remove('spin'); });
$('#refresh').addEventListener('click', () => $('#refresh').classList.add('spin'));
$('#refresh').onclick = () => { if (G) { if (G.store.network()) offline(); G.store.refresh(); } };
function showPending() {
  const id = G && G.store.pending();
  if (id && S.apps.some(a => a.id === id)) details(id);
  else if (id) pendingId = id;
}
let pendingId = null;   // asked for before the list had it: shown once the list arrives
if (G) {
  G.on('store', () => { load(); if (pendingId && S.apps.some(a => a.id === pendingId)) { details(pendingId); pendingId = null; } });
  G.on('open', showPending);
  G.on('resume', load);   // an app may have been installed or removed meanwhile
}
load();
showPending();
