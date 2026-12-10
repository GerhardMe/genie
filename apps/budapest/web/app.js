import { DAYS, PLACES, TIPS } from './data.js';
import { RIVER, ISLAND, PARKS, BRIDGES, STREETS, LINES, LABELS } from './geo.js';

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
const mapsUrl = at => `https://www.google.com/maps/search/?api=1&query=${at[0]},${at[1]}`;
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
      <a href="${mapsUrl(p.at)}" target="_blank" rel="noopener">Directions</a>
      ${p.url ? `<a href="${esc(p.url)}" target="_blank" rel="noopener">More info</a>` : ''}
    </div>`;
  if (refresh) { if ($('#sheet').classList.contains('on')) $('#sheet').innerHTML = `<div class="grab"></div><button class="x" data-close aria-label="Close">×</button>${html}`; }
  else openSheet(html);
}
function openLine(id) {
  const l = LINES.find(x => x.id === id); sheetId = null;
  openSheet(`<div class="kind" style="color:var(--muted)">${l.kind === 'metro' ? 'Metro' : l.kind === 'tram' ? 'Tram' : 'Funicular'}</div>
    <h2><span class="linebadge" style="background:${l.color};color:${l.text}">${esc(l.id)}</span>${esc(l.name.split(':')[0])}</h2>
    <div class="where">${esc(l.name.split(':').slice(1).join(':').trim())}</div>
    <ul class="stops" style="--c:${l.color}">${l.stops.map(s => `<li style="border-color:${l.color}">${esc(s.name)}</li>`).join('')}</ul>
    <p class="small" style="margin-top:14px">Metros run about 4:30 to 23:00+, every 2–5 minutes. The travel card covers everything here except the Sikló.</p>`);
}
function openStation(name) {
  const lines = LINES.filter(l => l.stops.some(s => s.name === name));
  sheetId = null;
  openSheet(`<div class="kind" style="color:var(--muted)">Stop</div><h2>${esc(name)}</h2>
    <div style="margin-top:10px">${lines.map(l => `<button data-line="${esc(l.id)}" style="display:block;min-height:40px;text-align:left"><span class="linebadge" style="background:${l.color};color:${l.text}">${esc(l.id)}</span>${esc(l.name.split(':')[1] || l.name)}</button>`).join('')}</div>`);
}

// ---------- map ----------
const NS = 'http://www.w3.org/2000/svg';
const LON0 = 19.015, LAT0 = 47.545, MX = 75200, MY = 111200; // metres per degree at 47.5°N
const P = ([lat, lon]) => [(lon - LON0) * MX, (LAT0 - lat) * MY];
const path = pts => pts.map((p, i) => { const [x, y] = P(p); return `${i ? 'L' : 'M'}${x.toFixed(0)} ${y.toFixed(0)}`; }).join(' ');
const svg = $('#mapsvg');
let k = 0.13, tx = 0, ty = 0, W = 0, H = 0;
const layers = { places: true, metro: true, tram: true };
let root, pinG, scaled = [];

function buildMap() {
  const streets = STREETS.map(s => `<path d="${path(s.pts)}" fill="none" stroke="var(--street-edge)" stroke-width="7" vector-effect="non-scaling-stroke" stroke-linecap="round" stroke-linejoin="round"/><path d="${path(s.pts)}" fill="none" stroke="var(--street)" stroke-width="5" vector-effect="non-scaling-stroke" stroke-linecap="round" stroke-linejoin="round"/>`).join('');
  const parks = PARKS.map(p => `<path d="${path(p.pts)}Z" fill="var(--park)" stroke="var(--park)" stroke-width="60" stroke-linejoin="round"/>`).join('');
  const bridges = BRIDGES.map(b => `<path d="${path([b.a, b.b])}" stroke="var(--bridge)" stroke-width="5" vector-effect="non-scaling-stroke" stroke-linecap="round"/>`).join('');
  const lines = LINES.map(l => {
    const pts = l.path || l.stops.map(s => s.at);
    const w = l.kind === 'metro' ? 5 : 3.5;
    const dash = l.kind === 'tram' ? ' stroke-dasharray="7 4"' : '';
    return `<g class="ln ${l.kind === 'metro' ? 'metro' : 'tram'}" data-line="${l.id}">
      <path d="${path(pts)}" fill="none" stroke="transparent" stroke-width="18" vector-effect="non-scaling-stroke"/>
      <path d="${path(pts)}" fill="none" stroke="${l.color}" stroke-width="${w}"${dash} vector-effect="non-scaling-stroke" stroke-linecap="round" stroke-linejoin="round"/></g>`;
  }).join('');
  // stations, merged by name
  const st = new Map();
  for (const l of LINES) for (const s of l.stops) { const e = st.get(s.name) || { at: s.at, lines: [], kinds: new Set() }; e.lines.push(l); e.kinds.add(l.kind === 'metro' ? 'metro' : 'tram'); st.set(s.name, e); }
  const stations = [...st].map(([name, e]) => {
    const [x, y] = P(e.at); const metro = e.kinds.has('metro');
    const inner = metro
      ? `<circle r="7" fill="var(--card)" stroke="var(--ink)" stroke-width="2"/><text class="m" y="3.5" text-anchor="middle" font-size="9" font-weight="800" fill="var(--ink)">M</text>`
      : `<circle r="4" fill="var(--card)" stroke="${e.lines[0].color}" stroke-width="2"/>`;
    return `<g class="st ${metro ? 'metro' : 'tram'}" data-station="${esc(name)}" data-x="${x}" data-y="${y}" data-tram-only="${metro ? 0 : 1}">
      <circle r="16" fill="transparent"/>${inner}<text class="stl" x="10" y="4" data-minz="0.3">${esc(name)}</text></g>`;
  }).join('');
  const labels = LABELS.map(l => { const [x, y] = P(l.at);
    return `<g data-x="${x}" data-y="${y}"><text class="${l.big ? 'big' : 'rlb'}" text-anchor="middle" font-size="${l.big ? 20 : 13}" ${l.river ? 'transform="rotate(-80)"' : ''}>${esc(l.t)}</text></g>`; }).join('');
  const parkNames = PARKS.map(p => { const c = p.pts.reduce((a, q) => [a[0] + q[0] / p.pts.length, a[1] + q[1] / p.pts.length], [0, 0]); const [x, y] = P(c);
    return `<g data-x="${x}" data-y="${y}"><text class="stl" text-anchor="middle" style="font-style:italic" data-minz="0.18">${esc(p.name)}</text></g>`; }).join('');

  svg.innerHTML = `<g id="root">
    <path d="${path(RIVER)}" fill="none" stroke="var(--water)" stroke-width="380" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="${path([[47.5370, 19.0505], [47.5300, 19.0495], [47.5200, 19.0482], [47.5135, 19.0465]])}" fill="none" stroke="var(--water)" stroke-width="560" stroke-linecap="round"/>
    <path d="${path(ISLAND)}Z" fill="var(--park)"/>
    ${parks}${streets}${bridges}
    <g id="lines">${lines}</g>
    <g id="scaled">${parkNames}${labels}${stations}</g>
    <g id="pins"></g>
  </g>`;
  root = $('#root'); pinG = $('#pins');
  drawPins();
}
function drawPins() {
  if (!pinG) return;
  const visible = PLACES.filter(p => layers.places || isSaved(p.id));
  pinG.innerHTML = visible.map(p => {
    const [x, y] = P(p.at); const c = kcolor(p.kind); const s = isSaved(p.id);
    return `<g class="pin" data-pin="${p.id}" data-x="${x}" data-y="${y}">
      <circle r="20" fill="transparent"/>
      <path d="M0 0 C-3 -6 -10 -10 -10 -17 A10 10 0 1 1 10 -17 C10 -10 3 -6 0 0Z" fill="${c}" stroke="var(--card)" stroke-width="1.5"/>
      ${s ? '<path d="M0 -12.5s-5-3-5-6.6a2.8 2.8 0 0 1 5-1.6 2.8 2.8 0 0 1 5 1.6c0 3.6-5 6.6-5 6.6z" fill="#fff"/>' : '<circle cy="-17" r="3.6" fill="var(--card)"/>'}
      <text class="lbl" x="12" y="-12" font-size="12" data-minz="0.22">${esc(p.title.length > 30 ? p.title.slice(0, 28) + '…' : p.title)}</text></g>`;
  }).join('');
  apply();
}
function apply() {
  if (!root) return;
  root.setAttribute('transform', `matrix(${k} 0 0 ${k} ${tx} ${ty})`);
  const inv = 1 / k;
  for (const g of svg.querySelectorAll('[data-x]')) g.setAttribute('transform', `translate(${g.dataset.x} ${g.dataset.y}) scale(${inv})`);
  for (const t of svg.querySelectorAll('[data-minz]')) t.style.display = k >= +t.dataset.minz ? '' : 'none';
  $('#lines').style.display = '';
  for (const g of svg.querySelectorAll('.ln.metro')) g.style.display = layers.metro ? '' : 'none';
  for (const g of svg.querySelectorAll('.ln.tram')) g.style.display = layers.tram ? '' : 'none';
  for (const g of svg.querySelectorAll('.st')) {
    const tramOnly = g.dataset.tramOnly === '1';
    g.style.display = (tramOnly ? layers.tram && k >= 0.2 : layers.metro) ? '' : 'none';
  }
}
function fit() {
  const r = svg.getBoundingClientRect(); if (!r.width) return;
  const first = !W; W = r.width; H = r.height;
  if (first) { k = Math.min(W / 3300, H / 4200); const [cx, cy] = P([47.5005, 19.0560]); tx = W / 2 - cx * k; ty = H / 2 - cy * k; }
  apply();
}
function zoomAt(f, sx, sy) {
  const nk = Math.max(0.05, Math.min(2, k * f)); f = nk / k;
  tx = sx - (sx - tx) * f; ty = sy - (sy - ty) * f; k = nk; apply();
}
function focus(at) {
  if (!W) fit();
  k = Math.max(k, 0.32); const [x, y] = P(at); tx = W / 2 - x * k; ty = H * 0.35 - y * k; apply();
}
// pointer pan / pinch
const ptrs = new Map(); let moved = 0, downAt = 0;
svg.addEventListener('pointerdown', e => { ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (ptrs.size === 1) { moved = 0; downAt = Date.now(); } svg.setPointerCapture(e.pointerId); });
svg.addEventListener('pointermove', e => {
  const p = ptrs.get(e.pointerId); if (!p) return;
  if (ptrs.size === 1) { tx += e.clientX - p.x; ty += e.clientY - p.y; moved += Math.abs(e.clientX - p.x) + Math.abs(e.clientY - p.y); p.x = e.clientX; p.y = e.clientY; apply(); return; }
  const [a, b] = [...ptrs.values()];
  const d0 = Math.hypot(a.x - b.x, a.y - b.y), c0 = [(a.x + b.x) / 2, (a.y + b.y) / 2];
  p.x = e.clientX; p.y = e.clientY;
  const d1 = Math.hypot(a.x - b.x, a.y - b.y), c1 = [(a.x + b.x) / 2, (a.y + b.y) / 2];
  const r = svg.getBoundingClientRect();
  tx += c1[0] - c0[0]; ty += c1[1] - c0[1]; moved += 100;
  if (d0 > 0) zoomAt(d1 / d0, c1[0] - r.left, c1[1] - r.top); else apply();
});
let lastTap = 0;
function up(e) {
  if (!ptrs.has(e.pointerId)) return;
  ptrs.delete(e.pointerId);
  if (ptrs.size || moved > 10 || Date.now() - downAt > 600) return;
  const el = document.elementFromPoint(e.clientX, e.clientY);
  const pin = el && el.closest('[data-pin]'), stn = el && el.closest('[data-station]'), ln = el && el.closest('[data-line]');
  if (pin) return openPlace(pin.dataset.pin);
  if (stn) return openStation(stn.dataset.station);
  if (ln) return openLine(ln.dataset.line);
  const now = Date.now(); const r = svg.getBoundingClientRect();
  if (now - lastTap < 300) zoomAt(2, e.clientX - r.left, e.clientY - r.top);
  lastTap = now;
}
svg.addEventListener('pointerup', up);
svg.addEventListener('pointercancel', e => ptrs.delete(e.pointerId));
svg.addEventListener('wheel', e => { e.preventDefault(); const r = svg.getBoundingClientRect(); zoomAt(Math.exp(-e.deltaY / 400), e.clientX - r.left, e.clientY - r.top); }, { passive: false });
$('#zin').onclick = () => zoomAt(1.6, W / 2, H / 2);
$('#zout').onclick = () => zoomAt(1 / 1.6, W / 2, H / 2);
function renderLayers() {
  const L = [['places', 'Places'], ['metro', 'Metro'], ['tram', 'Trams']];
  $('#layers').innerHTML = L.map(([key, l]) => `<button data-layer="${key}" class="${layers[key] ? 'on' : ''}">${l}</button>`).join('') +
    LINES.map(l => `<button data-line="${esc(l.id)}"><span class="linebadge" style="background:${l.color};color:${l.text};margin:0">${esc(l.id)}</span></button>`).join('');
}
window.addEventListener('resize', () => { const oldW = W, oldH = H; const r = svg.getBoundingClientRect(); if (!r.width) return; if (oldW) { tx += (r.width - oldW) / 2; ty += (r.height - oldH) / 2; } W = r.width; H = r.height; apply(); });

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
  if (v === 'map') requestAnimationFrame(fit);
  else window.scrollTo(0, 0);
}

document.addEventListener('click', e => {
  const t = e.target.closest('[data-save],[data-open],[data-day],[data-kind],[data-v],[data-close],[data-showmap],[data-layer],[data-line]');
  if (!t || t.closest('#mapsvg')) return;
  if (t.dataset.save) { e.stopPropagation(); return toggleSave(t.dataset.save); }
  if (t.dataset.open) return openPlace(t.dataset.open);
  if (t.dataset.day) { day = t.dataset.day; try { localStorage.setItem('bp.day.' + iso, day); } catch (er) {} return renderWeekend(); }
  if (t.dataset.kind) { kind = t.dataset.kind; return renderExplore(); }
  if (t.dataset.v) return show(t.dataset.v);
  if (t.dataset.close !== undefined) return closeSheet();
  if (t.dataset.showmap) { const id = t.dataset.showmap; show('map'); requestAnimationFrame(() => { fit(); focus(byId[id].at); openPlace(id); }); return; }
  if (t.dataset.layer) { layers[t.dataset.layer] = !layers[t.dataset.layer]; renderLayers(); drawPins(); return; }
  if (t.dataset.line) return openLine(t.dataset.line);
});
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.dataset && e.target.dataset.open) openPlace(e.target.dataset.open); if (e.key === 'Escape') closeSheet(); });
$('#scrim').onclick = closeSheet;
window.addEventListener('hashchange', () => show(location.hash.slice(1)));

buildMap();
renderLayers();
renderAll();
show(location.hash.slice(1) || 'weekend');
