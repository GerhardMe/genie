import { DAYS, PLACES, TIPS } from './data.js';

const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const byId = Object.fromEntries(PLACES.map(p => [p.id, p]));
const KIND = { event: 'Event', see: 'Sight', bath: 'Bath', eat: 'Eat', drink: 'Drink', date: 'For two' };
const kcolor = k => `var(--k-${k})`;
const HEART = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.4 4.3 4.3 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z"/></svg>';

// ---------- saved ----------
let saved = [];
try { saved = JSON.parse(localStorage.getItem('bp.saved') || '[]').filter(id => byId[id]); } catch (e) {}
const isSaved = id => saved.includes(id);
function toggleSave(id) {
  saved = isSaved(id) ? saved.filter(x => x !== id) : [...saved, id];
  localStorage.setItem('bp.saved', JSON.stringify(saved));
  renderAll();
}

// ---------- cards ----------
function card(p, showTime = true) {
  const t = showTime && p.time ? `<div class="time">${esc(p.time)}</div>` : '';
  return `<div class="card" role="button" tabindex="0" data-open="${p.id}">
    <span class="dot" style="background:${kcolor(p.kind)}"></span>
    <div class="body">${t}<h3>${esc(p.title)}</h3><div class="where">${esc(p.place)}</div></div>
    <button class="heart ${isSaved(p.id) ? 'on' : ''}" data-save="${p.id}" aria-label="Save">${HEART}</button></div>`;
}
const timeKey = t => { const m = /(\d{1,2}):(\d{2})/.exec(t || ''); return m ? +m[1] * 60 + +m[2] : (/evening|dark|after/.test(t || '') ? 17 * 60 : 12 * 60); };

// ---------- weekend ----------
const today = new Date(); const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
let day = (DAYS.find(d => d.date === iso) || DAYS[0]).key;
try { day = localStorage.getItem('bp.day.' + iso) || day; } catch (e) {}
function renderWeekend() {
  $('#days').innerHTML = DAYS.map(d => `<button data-day="${d.key}" class="${d.key === day ? 'on' : ''}">${d.label}${d.date === iso ? ' · today' : ''}</button>`).join('');
  const d = DAYS.find(x => x.key === day);
  $('#plan').innerHTML = `<b>The idea</b>${esc(d.plan)}` + (d.route ? `<ol class="route">${d.route.map(id => byId[id]).map(p => `<li><button data-open="${p.id}"><span class="dot" style="background:${kcolor(p.kind)}"></span>${esc(p.title)}${p.time && p.day !== 'all' ? ` <small>${esc(p.time)}</small>` : ''}</button></li>`).join('')}</ol>` : '');
  const only = PLACES.filter(p => p.day === day).sort((a, b) => timeKey(a.time) - timeKey(b.time));
  const every = PLACES.filter(p => p.day === 'all');
  $('#dayList').innerHTML = `<h2 class="sec">Only on ${esc(d.label)}</h2><div class="list">${only.map(p => card(p)).join('')}</div>
    <h2 class="sec">Every day this weekend</h2><div class="list">${every.map(p => card(p)).join('')}</div>`;
}

// ---------- explore ----------
const KINDS = [['all', 'All'], ['see', 'Sights'], ['bath', 'Baths'], ['eat', 'Eat'], ['drink', 'Drink'], ['date', 'For two']];
let kind = 'all';
function renderExplore() {
  $('#kinds').innerHTML = KINDS.map(([k, l]) => `<button data-kind="${k}" class="${k === kind ? 'on' : ''}">${l}</button>`).join('');
  const list = PLACES.filter(p => p.kind !== 'event' && (kind === 'all' || p.kind === kind));
  $('#exploreList').innerHTML = list.map(p => card(p, false)).join('');
}

// ---------- tips / saved ----------
function renderTips() { $('#tipList').innerHTML = TIPS.map(t => `<div class="tip"><h3>${esc(t.h)}</h3><p>${esc(t.t)}</p></div>`).join(''); }
function renderSaved() {
  const c = $('#count'); c.hidden = !saved.length; c.textContent = saved.length;
  if (!saved.length) { $('#savedList').innerHTML = '<div class="empty">Nothing yet. Tap ♥ on anything in the guide and it lands here, sorted by day.</div>'; return; }
  const ps = saved.map(id => byId[id]);
  let html = '';
  for (const d of DAYS) {
    const items = ps.filter(p => p.day === d.key).sort((a, b) => timeKey(a.time) - timeKey(b.time));
    if (items.length) html += `<h2 class="sec">${esc(d.label)}</h2><div class="list">${items.map(p => card(p)).join('')}</div>`;
  }
  const rest = ps.filter(p => !p.day || p.day === 'all');
  if (rest.length) html += `<h2 class="sec">Any time</h2><div class="list">${rest.map(p => card(p)).join('')}</div>`;
  $('#savedList').innerHTML = html;
}

function renderAll() { renderWeekend(); renderExplore(); renderTips(); renderSaved(); if (sheetId && byId[sheetId]) openPlace(sheetId, true); drawPins(); }

// ---------- sheet ----------
let sheetId = null;
const geoUrl = p => `geo:${p.at[0]},${p.at[1]}?q=${p.at[0]},${p.at[1]}(${encodeURIComponent(p.title)})`;
const gmapsUrl = at => `https://www.google.com/maps/dir/?api=1&destination=${at[0]},${at[1]}&travelmode=transit`;
function openSheet(html) { $('#sheet').innerHTML = `<div class="grab"></div><button class="x" data-close aria-label="Close">×</button>${html}`; $('#sheet').classList.add('on'); $('#scrim').classList.add('on'); }
function closeSheet() { sheetId = null; $('#sheet').classList.remove('on'); $('#scrim').classList.remove('on'); }
function openPlace(id, refresh) {
  const p = byId[id]; sheetId = id;
  const dayTxt = p.day === 'all' ? 'Fri–Sun' : p.day ? DAYS.find(d => d.key === p.day).label : '';
  const when = p.kind === 'event' ? `<div class="when">${esc([dayTxt, p.time].filter(Boolean).join(' · '))}</div>` : '';
  const html = `<div class="kind" style="color:${kcolor(p.kind)}">${KIND[p.kind]}</div><h2>${esc(p.title)}</h2>
    <div class="where">${esc(p.place)}</div>${when}<p>${esc(p.text)}</p>
    <div class="acts">
      <button class="${isSaved(id) ? 'saved' : ''}" data-save="${id}">${isSaved(id) ? '♥ Saved' : '♡ Save'}</button>
      ${view !== 'map' ? `<button class="primary" data-showmap="${id}">Show on map</button>` : ''}
      <a href="${geoUrl(p)}">Open in maps app</a>
      <a href="${gmapsUrl(p.at)}" target="_blank" rel="noopener">Directions</a>
      ${p.url ? `<a href="${esc(p.url)}" target="_blank" rel="noopener">More info</a>` : ''}
    </div>`;
  if (refresh) { if ($('#sheet').classList.contains('on')) $('#sheet').innerHTML = `<div class="grab"></div><button class="x" data-close aria-label="Close">×</button>${html}`; }
  else openSheet(html);
}
// ---------- map (Leaflet + OpenStreetMap tiles) ----------
const ATTR = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
const dark = matchMedia('(prefers-color-scheme: dark)');
const BASES = {
  transit: { label: 'Transit', url: 'https://tileserver.memomaps.de/tilegen/{z}/{x}/{y}.png', max: 18,
    attr: ATTR + ', transit map <a href="https://memomaps.de/">memomaps.de</a> (CC BY-SA)' },
  map: { label: 'Map', url: () => `https://{s}.basemaps.cartocdn.com/rastertiles/${dark.matches ? 'dark_all' : 'voyager'}/{z}/{x}/{y}{r}.png`, max: 20,
    attr: ATTR + ', © <a href="https://carto.com/attributions">CARTO</a>' },
  osm: { label: 'OSM', url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', max: 19, attr: ATTR },
};
let base = localStorage.getItem('bp.base') || 'transit';
if (!BASES[base]) base = 'transit';
let showPlaces = true;
let map = null, tiles = null, pinLayer = null, tileErrors = 0, tileOk = 0;

function pinIcon(p) {
  const s = isSaved(p.id);
  const label = p.title.length > 30 ? p.title.slice(0, 28) + '…' : p.title;
  return L.divIcon({ className: 'pin', iconSize: [28, 36], iconAnchor: [14, 34],
    html: `<svg viewBox="-14 -36 28 38" width="28" height="38"><path d="M0 0 C-3 -7 -12 -12 -12 -21 A12 12 0 1 1 12 -21 C12 -12 3 -7 0 0Z" fill="${kcolor(p.kind)}" stroke="#fff" stroke-width="2"/>${s
      ? '<path d="M0 -15.5s-6-3.6-6-8a3.3 3.3 0 0 1 6-2 3.3 3.3 0 0 1 6 2c0 4.4-6 8-6 8z" fill="#fff"/>'
      : '<circle cy="-21" r="4.5" fill="#fff"/>'}</svg><span class="plbl">${esc(label)}</span>` });
}
function setBase() {
  if (!map) return;
  if (tiles) map.removeLayer(tiles);
  const b = BASES[base];
  tiles = L.tileLayer(typeof b.url === 'function' ? b.url() : b.url, { maxZoom: 20, maxNativeZoom: b.max, attribution: b.attr, subdomains: 'abcd', detectRetina: false, crossOrigin: false });
  tiles.on('tileerror', () => { tileErrors++; netNote(); });
  tiles.on('tileload', () => { tileOk++; netNote(); });
  tiles.addTo(map);
  $('#mapdiv').classList.toggle('dim', dark.matches && base !== 'map');
}
function netNote() {
  const off = (window.genie && genie.app && genie.app.networkAllowed && !genie.app.networkAllowed()) || (!tileOk && tileErrors > 3);
  $('#netnote').hidden = !off;
}
function drawPins() {
  if (!map) return;
  pinLayer.clearLayers();
  for (const p of PLACES) {
    if (!showPlaces && !isSaved(p.id)) continue;
    L.marker(p.at, { icon: pinIcon(p), title: p.title, riseOnHover: true }).on('click', () => openPlace(p.id)).addTo(pinLayer);
  }
}
function initMap() {
  if (map) { map.invalidateSize(); return; }
  map = L.map('mapdiv', { zoomControl: false, attributionControl: true, center: [47.5005, 19.0540], zoom: 14, minZoom: 11, maxZoom: 20, tap: false });
  map.attributionControl.setPrefix(false);
  pinLayer = L.layerGroup().addTo(map);
  const lbl = () => $('#mapdiv').classList.toggle('labels', map.getZoom() >= 16);
  map.on('zoomend', lbl); lbl();
  setBase(); drawPins(); netNote();
  dark.addEventListener('change', setBase);
}
function focus(at) { initMap(); map.setView(at, Math.max(map.getZoom(), 17), { animate: false }); map.panBy([0, Math.round(map.getSize().y * 0.22)], { animate: false }); }
$('#zin').onclick = () => map && map.zoomIn();
$('#zout').onclick = () => map && map.zoomOut();
$('#netbtn').onclick = () => { if (window.genie && genie.app && genie.app.openSettings) genie.app.openSettings(); };
function renderLayers() {
  $('#layers').innerHTML = Object.entries(BASES).map(([k, b]) => `<button data-base="${k}" class="${k === base ? 'on' : ''}">${b.label}</button>`).join('') +
    `<button data-layer="places" class="${showPlaces ? 'on' : ''}">${showPlaces ? 'All places' : 'Saved only'}</button>`;
}

// ---------- views ----------
const VIEWS = ['weekend', 'map', 'explore', 'tips', 'saved'];
let view = 'weekend';
function show(v, keepSheet) {
  if (!VIEWS.includes(v)) v = 'weekend';
  view = v;
  for (const x of VIEWS) $('#' + x).classList.toggle('on', x === v);
  for (const b of document.querySelectorAll('#nav button')) b.classList.toggle('on', b.dataset.v === v);
  if (!keepSheet) closeSheet();
  if (location.hash !== '#' + v) history.replaceState(null, '', '#' + v);
  if (v === 'map') requestAnimationFrame(initMap);
  else window.scrollTo(0, 0);
}

document.addEventListener('click', e => {
  const t = e.target.closest('[data-save],[data-open],[data-day],[data-kind],[data-v],[data-close],[data-showmap],[data-layer],[data-base]');
  if (!t) return;
  if (t.dataset.save) { e.stopPropagation(); return toggleSave(t.dataset.save); }
  if (t.dataset.open) return openPlace(t.dataset.open);
  if (t.dataset.day) { day = t.dataset.day; try { localStorage.setItem('bp.day.' + iso, day); } catch (er) {} return renderWeekend(); }
  if (t.dataset.kind) { kind = t.dataset.kind; return renderExplore(); }
  if (t.dataset.v) return show(t.dataset.v);
  if (t.dataset.close !== undefined) return closeSheet();
  if (t.dataset.showmap) { const id = t.dataset.showmap; show('map'); requestAnimationFrame(() => { focus(byId[id].at); openPlace(id); }); return; }
  if (t.dataset.layer) { showPlaces = !showPlaces; renderLayers(); drawPins(); return; }
  if (t.dataset.base) { base = t.dataset.base; localStorage.setItem('bp.base', base); renderLayers(); setBase(); return; }
});
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.dataset && e.target.dataset.open) openPlace(e.target.dataset.open); if (e.key === 'Escape') closeSheet(); });
$('#scrim').onclick = closeSheet;
window.addEventListener('hashchange', () => show(location.hash.slice(1)));

renderLayers();
renderAll();
show(location.hash.slice(1) || 'weekend');
