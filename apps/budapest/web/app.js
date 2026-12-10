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
// ---------- map: MapLibre + OpenFreeMap (no key), kept on the phone ----------
// The style, the vector tiles of Budapest (zoom 0-14, sharp at any zoom), fonts and icons are
// downloaded once in the background and served from IndexedDB ever after: the map works offline.
const OFM = 'https://tiles.openfreemap.org/styles/liberty';
const AREA = { wide: [47.35, 18.85, 47.65, 19.35], city: [47.43, 18.97, 47.57, 19.15] };
const READY = 'ofm:ready:3';

// --- a tiny IndexedDB key/value store ---
let dbp = null;
function db() {
  return dbp || (dbp = new Promise((res, rej) => {
    const r = indexedDB.open('budapest-map2', 1);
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

// --- the style and where its pieces really live ---
let meta = null; // { tiles, glyphs, sprite, style }
async function getJSON(url) { const r = await fetch(url); if (!r.ok) throw new Error(url + ' ' + r.status); return r.json(); }
async function loadMeta(refresh) {
  if (meta && !refresh) return meta;
  let m = !refresh && await idbGet('meta');
  if (!m) {
    const style = await getJSON(OFM);
    const src = style.sources.openmaptiles;
    const tj = src.url ? await getJSON(src.url) : src;
    const sprite = Array.isArray(style.sprite) ? style.sprite[0].url : style.sprite;
    m = { tiles: tj.tiles[0], glyphs: style.glyphs, sprite, style, attribution: tj.attribution || src.attribution || '' };
    await idbPut('meta', m);
  }
  return (meta = m);
}
// Fetch through the phone: kept copy first, else the network (and keep it).
async function cached(key, url) {
  const have = await idbGet(key);
  if (have) return have;
  const r = await fetch(url);
  if (!r.ok) throw new Error(url + ' ' + r.status);
  const buf = await r.arrayBuffer();
  idbPut(key, buf);
  return buf;
}
function realUrl(path) { // tile/z/x/y, glyphs/<fontstack>/<range>, sprite<@2x>.<json|png>
  const [kind, ...rest] = path.split('/');
  if (kind === 'tile') { const [z, x, y] = rest; return meta.tiles.replace('{z}', z).replace('{x}', x).replace('{y}', y); }
  if (kind === 'glyphs') return meta.glyphs.replace('{fontstack}', rest[0]).replace('{range}', rest[1]);
  return meta.sprite + path.slice('sprite'.length);
}
maplibregl.addProtocol('bp', async params => {
  await loadMeta();
  const path = params.url.slice('bp://'.length);
  const buf = await cached('r/' + path, realUrl(path));
  if (params.type === 'json') return { data: JSON.parse(new TextDecoder().decode(buf)) };
  return { data: buf.slice(0) };
});
function localStyle(m) {
  const s = JSON.parse(JSON.stringify(m.style));
  s.sources = { openmaptiles: { type: 'vector', tiles: ['bp://tile/{z}/{x}/{y}'], minzoom: 0, maxzoom: 14, attribution: m.attribution } };
  s.layers = s.layers.filter(l => !l.source || l.source === 'openmaptiles').filter(l => l.type !== 'fill-extrusion');
  s.glyphs = 'bp://glyphs/{fontstack}/{range}';
  s.sprite = 'bp://sprite';
  return s;
}

// --- download everything once, quietly ---
function tileList() {
  const t = (lat, lon, z) => { const n = 2 ** z; return [Math.floor((lon + 180) / 360 * n), Math.floor((1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * n)]; };
  const out = [];
  for (let z = 0; z <= 14; z++) {
    const b = z < 14 ? AREA.wide : AREA.city;
    const [x0, y0] = t(b[2], b[1], z), [x1, y1] = t(b[0], b[3], z);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) out.push(`tile/${z}/${x}/${y}`);
  }
  return out;
}
let downloading = false;
async function download() {
  if (downloading || localStorage.getItem(READY) === '1') return;
  if (window.genie && genie.app && genie.app.networkAllowed && !genie.app.networkAllowed()) return mapStatus();
  downloading = true;
  try {
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    const m = await loadMeta();
    const fonts = new Set(['Noto Sans Bold']);
    for (const l of m.style.layers) { const f = l.layout && l.layout['text-font']; if (Array.isArray(f) && f.every(x => typeof x === 'string')) fonts.add(f.join(',')); }
    const items = [...tileList(),
      ...[...fonts].flatMap(f => ['0-255', '256-511', '8192-8447'].map(r => `glyphs/${f}/${r}`)),
      'sprite.json', 'sprite.png', 'sprite@2x.json', 'sprite@2x.png'];
    let i = 0, done = 0, fail = 0;
    const worker = async () => {
      while (i < items.length) {
        const p = items[i++];
        try { await cached('r/' + p, realUrl(p)); } catch (e) { fail++; }
        done++; if (done % 8 === 0) mapStatus(`Saving the map for offline use… ${Math.round(done / items.length * 100)}%`);
      }
    };
    await Promise.all([1, 2, 3, 4].map(worker));
    await transitData();
    if (!fail) localStorage.setItem(READY, '1');
    mapStatus(fail ? '' : 'The map is saved on the phone and works offline.', 3000);
  } catch (e) {
    mapStatus();
  } finally { downloading = false; }
}
let statusT = 0;
function mapStatus(msg, ms) {
  const el = $('#mapstatus'); if (!el) return;
  if (!msg && localStorage.getItem(READY) !== '1' && !navigator.onLine) msg = 'The map downloads itself the first time you\'re online, then works offline.';
  el.textContent = msg || ''; el.hidden = !msg;
  clearTimeout(statusT); if (msg && ms) statusT = setTimeout(() => { el.hidden = true; }, ms);
}

// --- metro and tram lines from OpenStreetMap (Overpass, no key), fetched once and kept ---
const BBOX = AREA.city.join(',');
const METRO = { M1: '#ffd800', M2: '#e41f18', M3: '#005ca5', M4: '#4ca22f' };
async function transitData() {
  const kept = await idbGet('transit');
  if (kept) return kept;
  const q = `[out:json][timeout:90];relation["type"="route"]["route"~"^(subway|tram)$"](${BBOX});out geom(${BBOX});
    node["railway"="station"]["station"="subway"](${BBOX});out;`;
  try {
    const r = await fetch('https://overpass-api.de/api/interpreter', { method: 'POST', body: 'data=' + encodeURIComponent(q),
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
    if (!r.ok) throw new Error(r.status);
    const j = await r.json();
    const lines = [], stations = [], seen = new Set(), info = {};
    for (const e of j.elements) {
      if (e.type === 'node') { if (e.tags && e.tags.name) stations.push({ type: 'Feature', properties: { name: e.tags.name }, geometry: { type: 'Point', coordinates: [e.lon, e.lat] } }); continue; }
      const t = e.tags || {}; const metro = t.route === 'subway'; const ref = t.ref || '?';
      const id = (metro ? 'M:' : 'T:') + ref;
      info[id] = info[id] || { ref, metro, from: t.from || '', to: t.to || '', name: t.name || '' };
      const color = metro ? (METRO[ref] || t.colour || '#333') : '#f2b600';
      for (const m of e.members || []) {
        if (m.type !== 'way' || !m.geometry || (m.role && !['forward', 'backward'].includes(m.role))) continue;
        const k = id + m.ref; if (seen.has(k)) continue; seen.add(k);
        const coords = m.geometry.filter(Boolean).map(g => [Math.round(g.lon * 1e5) / 1e5, Math.round(g.lat * 1e5) / 1e5]);
        if (coords.length > 1) lines.push({ type: 'Feature', properties: { id, color, metro: metro ? 1 : 0 }, geometry: { type: 'LineString', coordinates: coords } });
      }
    }
    const d = { lines: { type: 'FeatureCollection', features: lines }, stations: { type: 'FeatureCollection', features: stations }, info };
    idbPut('transit', d);
    return d;
  } catch (e) { return null; }
}
async function drawTransit() {
  const d = await transitData();
  if (!d || !map || map.getSource('lines')) return;
  const before = (map.getStyle().layers.find(l => l.type === 'symbol') || {}).id;
  map.addSource('lines', { type: 'geojson', data: d.lines });
  map.addSource('stations', { type: 'geojson', data: d.stations });
  map.addLayer({ id: 'tram-casing', type: 'line', source: 'lines', filter: ['==', ['get', 'metro'], 0], layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#fff', 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 2, 17, 7], 'line-opacity': 0.8 } }, before);
  map.addLayer({ id: 'trams', type: 'line', source: 'lines', filter: ['==', ['get', 'metro'], 0], layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': ['get', 'color'], 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 1, 17, 4] } }, before);
  map.addLayer({ id: 'metros', type: 'line', source: 'lines', filter: ['==', ['get', 'metro'], 1], layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': ['get', 'color'], 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 2.5, 17, 7] } });
  map.addLayer({ id: 'stations', type: 'circle', source: 'stations',
    paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, 3, 17, 7], 'circle-color': '#fff', 'circle-stroke-color': '#1c2230', 'circle-stroke-width': 2 } });
  map.addLayer({ id: 'station-names', type: 'symbol', source: 'stations', minzoom: 14,
    layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Bold'], 'text-size': 12, 'text-offset': [0.9, 0], 'text-anchor': 'left', 'text-optional': true },
    paint: { 'text-color': '#1c2230', 'text-halo-color': '#fff', 'text-halo-width': 1.6 } });
  const lineClick = e => { const f = e.features[0]; openLine(d.info[f.properties.id]); };
  for (const l of ['metros', 'trams']) { map.on('click', l, lineClick); map.on('mouseenter', l, () => { map.getCanvas().style.cursor = 'pointer'; }); map.on('mouseleave', l, () => { map.getCanvas().style.cursor = ''; }); }
}
function openLine(l) {
  if (!l) return;
  const color = l.metro ? (METRO[l.ref] || '#333') : '#f2b600';
  sheetId = null;
  openSheet(`<div class="kind" style="color:var(--muted)">${l.metro ? 'Metro' : 'Tram'}</div>
    <h2><span class="linebadge" style="background:${color};color:${l.metro && l.ref !== 'M1' ? '#fff' : '#222'}">${esc(l.ref)}</span>${l.metro ? 'Metro' : 'Tram'} ${esc(l.ref)}</h2>
    <div class="where">${esc(l.from && l.to ? l.from + ' ↔ ' + l.to : l.name)}</div>
    <p class="small" style="margin-top:12px">${l.metro ? 'Metros run from about 4:30 to 23:00+, every 2–5 minutes.' : 'Trams run from about 4:30 to 23:00, every 5–10 minutes; 4 and 6 run all night.'} A travel card covers it; single tickets must be validated on board.</p>`);
}

// --- pins ---
let map = null, markers = [];
function pinEl(p) {
  const el = document.createElement('div'); el.className = 'pin';
  const s = isSaved(p.id); const label = p.title.length > 30 ? p.title.slice(0, 28) + '…' : p.title;
  el.innerHTML = `<svg viewBox="-14 -36 28 38" width="28" height="38"><path d="M0 0 C-3 -7 -12 -12 -12 -21 A12 12 0 1 1 12 -21 C12 -12 3 -7 0 0Z" fill="${kcolor(p.kind)}" stroke="#fff" stroke-width="2"/>${s
    ? '<path d="M0 -15.5s-6-3.6-6-8a3.3 3.3 0 0 1 6-2 3.3 3.3 0 0 1 6 2c0 4.4-6 8-6 8z" fill="#fff"/>'
    : '<circle cy="-21" r="4.5" fill="#fff"/>'}</svg><span class="plbl">${esc(label)}</span>`;
  el.addEventListener('click', e => { e.stopPropagation(); openPlace(p.id); });
  return el;
}
function drawPins() {
  if (!map) return;
  for (const m of markers) m.remove();
  markers = PLACES.map(p => new maplibregl.Marker({ element: pinEl(p), anchor: 'bottom' }).setLngLat([p.at[1], p.at[0]]).addTo(map));
}

// --- you are here ---
let me = null, watchId = null, follow = false, lastPos = null;
const NEAR = [18.85, 47.35, 19.35, 47.65];
function locate(center) {
  if (!navigator.geolocation) return toast('This phone gives no location here.');
  follow = center;
  if (watchId === null) {
    $('#locbtn').classList.add('on'); localStorage.setItem('bp.loc', '1');
    watchId = navigator.geolocation.watchPosition(onPos, onPosErr, { enableHighAccuracy: true, maximumAge: 10000, timeout: 30000 });
  } else if (lastPos && center) goMe();
}
function stopLocate() { if (watchId !== null) { navigator.geolocation.clearWatch(watchId); watchId = null; } }
function goMe() {
  const [lon, lat] = lastPos;
  if (lon < NEAR[0] || lon > NEAR[2] || lat < NEAR[1] || lat > NEAR[3]) {
    const km = Math.round(Math.hypot((lon - 19.04) * 75.2, (lat - 47.498) * 111.2));
    return toast(`You're ${km} km from Budapest. The dot shows up once you're here.`);
  }
  map.easeTo({ center: lastPos, zoom: Math.max(map.getZoom(), 16) });
}
function onPos(pos) {
  lastPos = [pos.coords.longitude, pos.coords.latitude];
  if (!me) { const el = document.createElement('div'); el.className = 'me'; me = new maplibregl.Marker({ element: el }).setLngLat(lastPos).addTo(map); }
  else me.setLngLat(lastPos);
  if (follow) { follow = false; goMe(); }
}
function onPosErr(e) {
  stopLocate(); $('#locbtn').classList.remove('on');
  if (e.code === 1) { localStorage.setItem('bp.loc', '0'); toast('Location is off for this app. Allow it in the app\'s settings to see yourself on the map.', true); }
  else toast('Couldn\'t find your position yet. Try again outside.');
}
let toastT = 0;
function toast(msg, settings) {
  const t = $('#toast'); t.innerHTML = esc(msg) + (settings && window.genie ? '<button id="toastbtn">App settings</button>' : '');
  t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 6000);
  const b = $('#toastbtn'); if (b) b.onclick = () => genie.app.openSettings();
}

// --- the map itself ---
let pendingFocus = null;
async function initMap() {
  if (map) { map.resize(); if (localStorage.getItem('bp.loc') === '1') locate(false); return; }
  map = 'starting';
  let m;
  try { m = await loadMeta(); } catch (e) { map = null; mapStatus(); return; }
  try {
    map = new maplibregl.Map({ container: 'mapdiv', style: localStyle(m), center: [19.0540, 47.5005], zoom: 13.5, maxZoom: 19,
      maxBounds: [[AREA.wide[1], AREA.wide[0]], [AREA.wide[3], AREA.wide[2]]], // the downloaded area: no further, no smaller
      attributionControl: { compact: true }, pitchWithRotate: false, dragRotate: false });
  } catch (e) { map = null; mapStatus('This phone can\'t draw the map (no WebGL).'); return; }
  map.touchZoomRotate.disableRotation();
  map.on('error', () => {});
  const lbl = () => $('#mapdiv').classList.toggle('labels', map.getZoom() >= 15.5);
  map.on('zoom', lbl); lbl();
  map.on('dragstart', () => { follow = false; });
  map.on('load', () => { drawTransit(); if (pendingFocus) { focus(pendingFocus); pendingFocus = null; } });
  drawPins();
  if (localStorage.getItem('bp.loc') === '1') locate(false);
}
function focus(at) {
  if (!map || map === 'starting') { pendingFocus = at; initMap(); return; }
  map.jumpTo({ center: [at[1], at[0]], zoom: Math.max(map.getZoom(), 16.5) });
  map.panBy([0, Math.round(map.getContainer().clientHeight * 0.22)], { duration: 0 });
}
$('#locbtn').onclick = () => locate(true);
function renderLayers() {}
setTimeout(download, 1500);
window.addEventListener('online', download);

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
  else { stopLocate(); window.scrollTo(0, 0); }
}

document.addEventListener('click', e => {
  const t = e.target.closest('[data-save],[data-open],[data-day],[data-kind],[data-v],[data-close],[data-showmap]');
  if (!t) return;
  if (t.dataset.save) { e.stopPropagation(); return toggleSave(t.dataset.save); }
  if (t.dataset.open) return openPlace(t.dataset.open);
  if (t.dataset.day) { day = t.dataset.day; try { localStorage.setItem('bp.day.' + iso, day); } catch (er) {} return renderWeekend(); }
  if (t.dataset.kind) { kind = t.dataset.kind; return renderExplore(); }
  if (t.dataset.v) return show(t.dataset.v);
  if (t.dataset.close !== undefined) return closeSheet();
  if (t.dataset.showmap) { const id = t.dataset.showmap; show('map'); requestAnimationFrame(() => { focus(byId[id].at); openPlace(id); }); return; }
});
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.dataset && e.target.dataset.open) openPlace(e.target.dataset.open); if (e.key === 'Escape') closeSheet(); });
$('#scrim').onclick = closeSheet;
window.addEventListener('hashchange', () => show(location.hash.slice(1)));

renderLayers();
renderAll();
show(location.hash.slice(1) || 'weekend');
