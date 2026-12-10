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
// ---------- map (Leaflet + OpenStreetMap) ----------
const ATTR = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
const BASES = {
  map: { label: 'Map', url: 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}@2x.png', max: 17,
    attr: ATTR + ', © <a href="https://carto.com/attributions">CARTO</a>', download: true },
  osm: { label: 'OSM', url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', max: 19, attr: ATTR },
};
let base = localStorage.getItem('bp.base2') || 'map';
if (!BASES[base]) base = 'map';
let showPlaces = true, showTransit = localStorage.getItem('bp.transit') !== '0';
let map = null, tiles = null, pinLayer = null, transitLayer = null, tileErrors = 0, tileOk = 0;

// --- a tiny IndexedDB key/value store for map tiles and transit lines ---
let dbp = null;
function db() {
  return dbp || (dbp = new Promise((res, rej) => {
    const r = indexedDB.open('budapest-map', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  }));
}
const idb = (mode, fn) => db().then(d => new Promise((res, rej) => {
  const tx = d.transaction('kv', mode); const req = fn(tx.objectStore('kv'));
  tx.oncomplete = () => res(req && req.result); tx.onerror = () => rej(tx.error);
}));
const idbGet = k => idb('readonly', s => s.get(k)).catch(() => undefined);
const idbPut = (k, v) => idb('readwrite', s => s.put(v, k)).catch(() => {});
const idbCount = prefix => idb('readonly', s => s.count(IDBKeyRange.bound(prefix, prefix + '￿'))).catch(() => 0);

// Tiles: from the phone first, then the network (and kept for next time).
const CachedLayer = L.TileLayer.extend({
  createTile(c, done) {
    const img = document.createElement('img'); img.alt = ''; img.setAttribute('role', 'presentation');
    const key = `${this.options.key}/${c.z}/${c.x}/${c.y}`;
    const show = blob => { const u = URL.createObjectURL(blob); img.onload = () => { URL.revokeObjectURL(u); done(null, img); }; img.onerror = e => done(e, img); img.src = u; };
    const direct = url => { img.onload = () => done(null, img); img.onerror = e => done(e, img); img.src = url; };
    idbGet(key).then(blob => {
      if (blob) return show(blob);
      const url = this.getTileUrl(c);
      fetch(url).then(r => { if (!r.ok) throw new Error(r.status); return r.blob(); })
        .then(b => { idbPut(key, b); show(b); })
        .catch(() => direct(url));
    });
    return img;
  },
});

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
  tiles = new CachedLayer(b.url, { key: base, maxZoom: 20, maxNativeZoom: b.max, attribution: b.attr, subdomains: 'abcd' });
  tiles.on('tileerror', () => { tileErrors++; netNote(); });
  tiles.on('tileload', () => { tileOk++; netNote(); });
  tiles.addTo(map);
}
function netNote() {
  const blocked = window.genie && genie.app && genie.app.networkAllowed && !genie.app.networkAllowed();
  const off = !tileOk && tileErrors > 3;
  $('#netnote').hidden = !(blocked || off);
}
function drawPins() {
  if (!map) return;
  pinLayer.clearLayers();
  for (const p of PLACES) {
    if (!showPlaces && !isSaved(p.id)) continue;
    L.marker(p.at, { icon: pinIcon(p), title: p.title, riseOnHover: true, zIndexOffset: 1000 }).on('click', () => openPlace(p.id)).addTo(pinLayer);
  }
}

// --- metro and tram lines, from OpenStreetMap (Overpass), fetched once and kept ---
const BBOX = '47.43,18.97,47.57,19.15';
const METRO = { M1: '#ffd800', M2: '#e41f18', M3: '#005ca5', M4: '#4ca22f', H5: '#821066', H6: '#884200', H7: '#ee7203', H8: '#ed7b9a', H9: '#ed7b9a' };
async function transitData() {
  const cached = await idbGet('transit');
  if (cached && Date.now() - cached.t < 30 * 864e5) return cached.d;
  const q = `[out:json][timeout:90];(relation["type"="route"]["route"~"^(subway|tram)$"](${BBOX}););out geom(${BBOX});
    node["railway"="station"]["station"="subway"](${BBOX});out;`;
  try {
    const r = await fetch('https://overpass-api.de/api/interpreter', { method: 'POST', body: 'data=' + encodeURIComponent(q),
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
    if (!r.ok) throw new Error(r.status);
    const j = await r.json();
    // keep only what we draw: one copy of each way per line, and the metro stations
    const lines = {}, seen = new Set(), stations = [];
    for (const e of j.elements) {
      if (e.type === 'node') { if (e.tags && e.tags.name) stations.push({ n: e.tags.name, at: [e.lat, e.lon] }); continue; }
      const t = e.tags || {}; const ref = t.ref || '?'; const kind = t.route;
      const id = kind + ':' + ref;
      const L0 = lines[id] || (lines[id] = { ref, kind, colour: t.colour || '', name: t.name || '', from: t.from || '', to: t.to || '', ways: [] });
      for (const m of e.members || []) {
        if (m.type !== 'way' || !m.geometry || (m.role && m.role !== '' && m.role !== 'forward' && m.role !== 'backward')) continue;
        const k = id + ':' + m.ref; if (seen.has(k)) continue; seen.add(k);
        L0.ways.push(m.geometry.filter(Boolean).map(g => [Math.round(g.lat * 1e5) / 1e5, Math.round(g.lon * 1e5) / 1e5]));
      }
    }
    const d = { lines: Object.values(lines).filter(l => l.ways.length), stations };
    idbPut('transit', { t: Date.now(), d });
    return d;
  } catch (e) { return cached ? cached.d : null; }
}
let transitDrawn = false;
async function drawTransit() {
  if (!map || transitDrawn) return;
  transitDrawn = true;
  const d = await transitData();
  if (!d) { transitDrawn = false; return; }
  const canvas = L.canvas({ padding: 0.5, tolerance: 8 });
  const trams = d.lines.filter(l => l.kind === 'tram'), metros = d.lines.filter(l => l.kind === 'subway');
  for (const l of [...trams, ...metros]) {
    const metro = l.kind === 'subway';
    const color = metro ? (METRO[l.ref] || l.colour || '#333') : '#f2b600';
    const pl = L.polyline(l.ways, { renderer: canvas, color, weight: metro ? 5 : 3, opacity: metro ? 0.95 : 0.75, lineCap: 'round', lineJoin: 'round' });
    pl.on('click', () => openLine(l));
    if (!metro) { L.polyline(l.ways, { renderer: canvas, color: '#fff', weight: 5.5, opacity: 0.6, interactive: false }).addTo(transitLayer); }
    pl.addTo(transitLayer);
  }
  for (const s of d.stations) {
    L.circleMarker(s.at, { renderer: canvas, radius: 5, color: '#1c2230', weight: 2, fillColor: '#fff', fillOpacity: 1 })
      .bindTooltip(s.n, { direction: 'right', offset: [6, 0], className: 'sttip', permanent: false })
      .on('click', () => openStation(s.n, d)).addTo(transitLayer);
  }
}
function openLine(l) {
  const metro = l.kind === 'subway';
  const color = metro ? (METRO[l.ref] || l.colour || '#333') : '#f2b600';
  sheetId = null;
  openSheet(`<div class="kind" style="color:var(--muted)">${metro ? 'Metro' : 'Tram'}</div>
    <h2><span class="linebadge" style="background:${color};color:${metro && l.ref !== 'M1' ? '#fff' : '#222'}">${esc(l.ref)}</span>${metro ? 'Metro ' : 'Tram '}${esc(l.ref)}</h2>
    <div class="where">${esc(l.from && l.to ? l.from + ' ↔ ' + l.to : l.name)}</div>
    <p class="small" style="margin-top:12px">${metro ? 'Metros run from about 4:30 to 23:00+, every 2–5 minutes.' : 'Trams run from about 4:30 to 23:00, every 5–10 minutes; 4 and 6 run all night.'} A travel card covers it; single tickets must be validated on board.</p>`);
}
function openStation(name, d) {
  sheetId = null;
  openSheet(`<div class="kind" style="color:var(--muted)">Metro station</div><h2>${esc(name)}</h2>
    <p class="small" style="margin-top:12px">Look for the big blue “M” signs at the entrances. Buy or validate tickets before going down to the platform.</p>`);
}

// --- you are here ---
let me = null, meAcc = null, locating = false, follow = false;
const BUDA = L.latLngBounds([47.35, 18.85], [47.65, 19.35]);
function locate(center) {
  if (!map) return;
  if (!navigator.geolocation) return toast('This phone gives no location here.');
  follow = center;
  if (!locating) {
    locating = true; $('#locbtn').classList.add('on'); localStorage.setItem('bp.loc', '1');
    map.locate({ watch: true, enableHighAccuracy: true, maximumAge: 10000, timeout: 30000 });
  } else if (me && center) goMe();
}
function goMe() {
  const ll = me.getLatLng();
  if (!BUDA.contains(ll)) { toast(`You're ${Math.round(ll.distanceTo([47.4979, 19.0402]) / 1000)} km from Budapest. The dot will show up once you're here.`); return; }
  map.setView(ll, Math.max(map.getZoom(), 16));
}
function onFound(e) {
  if (!me) {
    meAcc = L.circle(e.latlng, { radius: e.accuracy, color: '#1a73e8', weight: 1, opacity: 0.4, fillColor: '#1a73e8', fillOpacity: 0.1, interactive: false }).addTo(map);
    me = L.marker(e.latlng, { icon: L.divIcon({ className: 'me', iconSize: [22, 22], html: '<i></i>' }), zIndexOffset: 2000, interactive: false }).addTo(map);
  } else { me.setLatLng(e.latlng); meAcc.setLatLng(e.latlng).setRadius(e.accuracy); }
  if (follow) { follow = false; goMe(); }
}
function onLocError(e) {
  locating = false; $('#locbtn').classList.remove('on');
  if (e.code === 1) { localStorage.setItem('bp.loc', '0'); toast('Location is off for this app. Allow it in the app\'s settings to see yourself on the map.', true); }
  else toast('Couldn\'t find your position yet. Try again outside.');
}
let toastT = 0;
function toast(msg, settings) {
  const t = $('#toast'); t.innerHTML = esc(msg) + (settings && window.genie ? '<button id="toastbtn">App settings</button>' : '');
  t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 6000);
  const b = $('#toastbtn'); if (b) b.onclick = () => genie.app.openSettings();
}

// --- download for offline ---
function tileRanges() {
  const t = (lat, lon, z) => { const n = 2 ** z; return [Math.floor((lon + 180) / 360 * n), Math.floor((1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * n)]; };
  const wide = [47.43, 18.97, 47.57, 19.15], city = [47.465, 19.01, 47.535, 19.10], core = [47.483, 19.030, 47.520, 19.088];
  const out = [];
  for (let z = 10; z <= 17; z++) {
    const b = z <= 14 ? wide : z <= 16 ? city : core;
    const [x0, y0] = t(b[2], b[1], z), [x1, y1] = t(b[0], b[3], z);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) out.push({ z, x, y });
  }
  return out;
}
let dl = null;
async function openDownload() {
  sheetId = null;
  const all = tileRanges(); const have = await idbCount('map/');
  const done = Math.min(have, all.length);
  openSheet(`<div class="kind" style="color:var(--muted)">Offline map</div><h2>Keep the map on the phone</h2>
    <p>Downloads the street map of central Budapest (zoomed in close for the centre) and the metro and tram lines, so the map works without internet. About 30 MB, once.</p>
    <div class="bar2"><i id="dlbar" style="width:${Math.round(done / all.length * 100)}%"></i></div>
    <div class="small" id="dltxt" style="margin:8px 0 0">${done >= all.length ? 'Downloaded. The map works offline.' : done ? `${done} of ${all.length} pieces on the phone.` : 'Not downloaded yet.'}</div>
    <div class="acts"><button class="primary" id="dlgo">${dl ? 'Downloading…' : done >= all.length ? 'Check again' : 'Download'}</button></div>`);
  $('#dlgo').onclick = startDownload;
}
async function startDownload() {
  if (dl) return;
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  const all = tileRanges(); const b = BASES.map; const st = dl = { done: 0, fail: 0 };
  const btn = $('#dlgo'); if (btn) btn.textContent = 'Downloading…';
  transitData();
  const subs = 'abcd'; let i = 0;
  const tick = () => { const bar = $('#dlbar'), txt = $('#dltxt'); if (bar) bar.style.width = Math.round(st.done / all.length * 100) + '%'; if (txt) txt.textContent = `${st.done} of ${all.length}…`; };
  const worker = async () => {
    while (i < all.length) {
      const c = all[i++]; const key = `map/${c.z}/${c.x}/${c.y}`;
      if (!(await idbGet(key))) {
        const url = b.url.replace('{s}', subs[(c.x + c.y) % 4]).replace('{z}', c.z).replace('{x}', c.x).replace('{y}', c.y);
        try { const r = await fetch(url); if (!r.ok) throw 0; await idbPut(key, await r.blob()); } catch (e) { st.fail++; }
      }
      st.done++; if (st.done % 10 === 0) tick();
    }
  };
  await Promise.all([1, 2, 3, 4].map(worker));
  const fail = st.fail; tick(); dl = null;
  const txt = $('#dltxt'), go = $('#dlgo');
  if (txt) txt.textContent = fail ? `Done, but ${fail} pieces failed (no internet?). Tap again to fill the gaps.` : 'Downloaded. The map works offline.';
  if (go) go.textContent = fail ? 'Try again' : 'Check again';
}

function initMap() {
  if (map) { map.invalidateSize(); if (locating) map.locate({ watch: true, enableHighAccuracy: true, maximumAge: 10000, timeout: 30000 }); return; }
  map = L.map('mapdiv', { zoomControl: false, attributionControl: true, center: [47.5005, 19.0540], zoom: 14, minZoom: 10, maxZoom: 20, tap: false });
  map.attributionControl.setPrefix(false);
  transitLayer = L.layerGroup(); if (showTransit) transitLayer.addTo(map);
  pinLayer = L.layerGroup().addTo(map);
  const lbl = () => $('#mapdiv').classList.toggle('labels', map.getZoom() >= 16);
  map.on('zoomend', lbl); lbl();
  map.on('locationfound', onFound); map.on('locationerror', onLocError);
  map.on('dragstart', () => { follow = false; });
  setBase(); drawPins(); netNote(); drawTransit();
  if (localStorage.getItem('bp.loc') === '1') locate(false);
}
function focus(at) { initMap(); map.setView(at, Math.max(map.getZoom(), 17), { animate: false }); map.panBy([0, Math.round(map.getSize().y * 0.22)], { animate: false }); }
$('#zin').onclick = () => map && map.zoomIn();
$('#zout').onclick = () => map && map.zoomOut();
$('#locbtn').onclick = () => locate(true);
$('#netbtn').onclick = () => { if (window.genie && genie.app && genie.app.openSettings) genie.app.openSettings(); };
function renderLayers() {
  $('#layers').innerHTML = `<button data-layer="transit" class="${showTransit ? 'on' : ''}">Metro & trams</button>` +
    `<button data-layer="places" class="${showPlaces ? 'on' : ''}">${showPlaces ? 'All places' : 'Saved only'}</button>` +
    `<button data-download>⤓ Offline</button>` +
    Object.entries(BASES).map(([k, b]) => `<button data-base="${k}" class="${k === base ? 'on' : ''}">${b.label}</button>`).join('');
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
  else if (map && locating) map.stopLocate();
  else window.scrollTo(0, 0);
}

document.addEventListener('click', e => {
  const t = e.target.closest('[data-save],[data-open],[data-day],[data-kind],[data-v],[data-close],[data-showmap],[data-layer],[data-base],[data-download]');
  if (!t) return;
  if (t.dataset.save) { e.stopPropagation(); return toggleSave(t.dataset.save); }
  if (t.dataset.open) return openPlace(t.dataset.open);
  if (t.dataset.day) { day = t.dataset.day; try { localStorage.setItem('bp.day.' + iso, day); } catch (er) {} return renderWeekend(); }
  if (t.dataset.kind) { kind = t.dataset.kind; return renderExplore(); }
  if (t.dataset.v) return show(t.dataset.v);
  if (t.dataset.close !== undefined) return closeSheet();
  if (t.dataset.showmap) { const id = t.dataset.showmap; show('map'); requestAnimationFrame(() => { focus(byId[id].at); openPlace(id); }); return; }
  if (t.dataset.layer === 'places') { showPlaces = !showPlaces; renderLayers(); drawPins(); return; }
  if (t.dataset.layer === 'transit') { showTransit = !showTransit; localStorage.setItem('bp.transit', showTransit ? '1' : '0'); renderLayers(); if (map) { if (showTransit) { transitLayer.addTo(map); drawTransit(); } else map.removeLayer(transitLayer); } return; }
  if (t.dataset.download !== undefined) return openDownload();
  if (t.dataset.base) { base = t.dataset.base; localStorage.setItem('bp.base2', base); renderLayers(); setBase(); return; }
});
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.dataset && e.target.dataset.open) openPlace(e.target.dataset.open); if (e.key === 'Escape') closeSheet(); });
$('#scrim').onclick = closeSheet;
window.addEventListener('hashchange', () => show(location.hash.slice(1)));

renderLayers();
renderAll();
show(location.hash.slice(1) || 'weekend');
