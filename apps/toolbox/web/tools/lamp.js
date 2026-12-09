// Lamp: the screen as a dimmable, warm (or any colour) light, like a tent lantern, plus the flashlight.
// Only the time and battery show; tap for controls, swipe up/down to dim, sideways to change the colour.
TB.css('lamp', `
  .lp { position: absolute; inset: 0; overflow: hidden; touch-action: none; color: #fff; }
  .lp-light { position: absolute; inset: 0; transition: background-color .25s; }
  .lp-stat { position: absolute; left: 0; right: 0; top: calc(14px + env(safe-area-inset-top)); display: flex; justify-content: center; gap: 14px; font-size: 15px; font-weight: 600; font-variant-numeric: tabular-nums; pointer-events: none; transition: color .25s; letter-spacing: .02em; }
  .lp-stat .bat { display: inline-flex; align-items: center; gap: 5px; }
  .lp-stat svg { width: 18px; height: 18px; }
  .lp-hud { position: absolute; left: 50%; top: 42%; transform: translate(-50%, -50%); background: rgba(10,9,8,.6); color: #fff; padding: 10px 18px; border-radius: 14px; font-weight: 700; font-size: 18px; opacity: 0; transition: opacity .2s; pointer-events: none; white-space: nowrap; }
  .lp-hud.show { opacity: 1; }
  .lp-hint { position: absolute; left: 24px; right: 24px; top: 38%; text-align: center; font-size: 15px; line-height: 1.6; background: rgba(10,9,8,.6); color: #fff; border-radius: 16px; padding: 14px; pointer-events: none; transition: opacity .4s; }
  .lp-panel { position: absolute; left: 8px; right: 8px; bottom: calc(8px + env(safe-area-inset-bottom)); background: rgba(22,20,17,.86); backdrop-filter: blur(14px); -webkit-backdrop-filter: blur(14px); border-radius: 22px; padding: 10px 14px 14px; color: #f3efe8; transition: transform .25s, opacity .25s; touch-action: auto; }
  .lp-panel.off { transform: translateY(30px); opacity: 0; pointer-events: none; }
  .lp-row { display: flex; align-items: center; gap: 8px; }
  .lp-row + .lp-row, .lp-row + .lp-sl, .lp-sl + .lp-row, .lp-sl + .lp-sl { margin-top: 12px; }
  .lp-ib { border: 0; background: rgba(255,255,255,.08); color: inherit; width: 44px; height: 44px; border-radius: 14px; display: grid; place-items: center; flex: none; }
  .lp-ib svg { width: 22px; height: 22px; }
  .lp-ib.on { background: #f59e0b; color: #1b1407; }
  .lp-seg { flex: 1; display: flex; background: rgba(255,255,255,.08); border-radius: 14px; padding: 3px; }
  .lp-seg button { flex: 1; border: 0; background: none; color: inherit; height: 38px; border-radius: 11px; font-weight: 700; font-size: 14px; }
  .lp-seg button.on { background: #f3efe8; color: #1b1814; }
  .lp-sl { display: flex; align-items: center; gap: 10px; }
  .lp-sl .lbl { width: 22px; display: grid; place-items: center; opacity: .8; flex: none; }
  .lp-sl .lbl svg { width: 20px; height: 20px; }
  .lp-sl .val { width: 52px; text-align: right; font-size: 13px; font-variant-numeric: tabular-nums; opacity: .8; flex: none; }
  .lp-range { flex: 1; -webkit-appearance: none; appearance: none; height: 30px; border-radius: 15px; background: var(--track); outline: none; margin: 0; border: 1px solid rgba(255,255,255,.15); }
  .lp-range::-webkit-slider-thumb { -webkit-appearance: none; width: 30px; height: 30px; border-radius: 50%; background: #fff; border: 3px solid rgba(0,0,0,.35); box-shadow: 0 1px 4px rgba(0,0,0,.5); }
  .lp-range::-moz-range-thumb { width: 26px; height: 26px; border-radius: 50%; background: #fff; border: 3px solid rgba(0,0,0,.35); }
  .lp-chips { display: flex; gap: 6px; overflow-x: auto; scrollbar-width: none; }
  .lp-chips::-webkit-scrollbar { display: none; }
  .lp-chips button { flex: none; border: 0; height: 40px; border-radius: 999px; padding: 0 14px 0 10px; display: flex; align-items: center; gap: 7px; background: rgba(255,255,255,.08); color: inherit; font-weight: 600; font-size: 14px; }
  .lp-chips button i { width: 16px; height: 16px; border-radius: 50%; background: var(--sw); box-shadow: 0 0 0 1px rgba(255,255,255,.25); }
  .lp-chips button.on { background: #f3efe8; color: #1b1814; }
  .lp-chips.plain button { padding: 0 14px; }
  .lp-torch { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 18px; padding-bottom: 190px; background: #0c0b0a; }
  .lp-power { width: 168px; height: 168px; border-radius: 50%; border: 0; background: #23201c; color: #8a8378; display: grid; place-items: center; box-shadow: inset 0 0 0 2px rgba(255,255,255,.06); transition: background .15s, color .15s, box-shadow .15s; }
  .lp-power svg { width: 64px; height: 64px; }
  .lp-power.on { background: #fde68a; color: #422006; box-shadow: 0 0 60px 10px rgba(253,230,138,.35); }
  .lp-note { color: #8a8378; font-size: 14px; text-align: center; padding: 0 30px; min-height: 20px; }
`);
TB.def('lamp', (root, ctx) => {
  const G = window.genie || {};
  const hasBright = typeof G.setBrightness === 'function';
  const levels = typeof G.torchLevels === 'function' ? G.torchLevels() : 0;
  const S = Object.assign({ mode: 'lamp', level: .6, kind: 'white', kelvin: 2700, hue: 30, torchLevel: 0, pattern: 'steady', timer: 0 }, ctx.store.get('s', {}));
  if (levels > 1 && (!S.torchLevel || S.torchLevel > levels)) S.torchLevel = levels;
  const save = () => ctx.store.set('s', S);
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const I = {
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    drop: '<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/>',
    back: '<path d="M15 5l-7 7 7 7"/>',
    timer: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2.5M9.5 2h5"/>',
    power: '<path d="M12 3v8"/><path d="M6.3 6.8a8 8 0 1 0 11.4 0"/>',
    bolt: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
  };

  // ---------------------------------------------------------------- colour
  function kelvinRGB(k) {   // Tanner Helland's fit of the black-body curve
    const t = k / 100;
    const r = t <= 66 ? 255 : 329.7 * Math.pow(t - 60, -.1332);
    const g = t <= 66 ? 99.47 * Math.log(t) - 161.12 : 288.12 * Math.pow(t - 60, -.0755);
    const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.52 * Math.log(t - 10) - 305.04;
    return [r, g, b].map(v => clamp(Math.round(v), 0, 255));
  }
  function hueRGB(h) {
    const f = n => { const k = (n + h / 30) % 12; return 255 * (1 - Math.max(-1, Math.min(k - 3, 9 - k, 1))); };
    return [f(0), f(8), f(4)].map(Math.round);
  }
  const baseRGB = () => S.kind === 'white' ? kelvinRGB(S.kelvin) : hueRGB(S.hue);
  const css = (rgb, m = 1) => `rgb(${rgb.map(v => Math.round(v * m)).join(',')})`;
  // One brightness control: the top part drives the backlight, the bottom part darkens the colour
  // too, so the lamp can go far dimmer than the screen's lowest setting (nice in a tent at night).
  function output(L) {
    if (!hasBright) return { backlight: -1, inten: .03 + .97 * Math.pow(L, 1.4) };
    if (L >= .25) return { backlight: Math.pow((L - .25) / .75, 1.6), inten: 1 };
    return { backlight: 0, inten: .03 + .97 * Math.pow(L / .25, 1.5) };
  }

  // ---------------------------------------------------------------- page
  const PRESETS = [
    ['Candle', { kind: 'white', kelvin: 1700 }], ['Warm', { kind: 'white', kelvin: 2700 }], ['Neutral', { kind: 'white', kelvin: 4000 }],
    ['Daylight', { kind: 'white', kelvin: 6500 }], ['Red', { kind: 'color', hue: 0 }], ['Green', { kind: 'color', hue: 120 }], ['Blue', { kind: 'color', hue: 225 }],
  ];
  const K_MIN = 1600, K_MAX = 6500;
  const kStops = Array.from({ length: 8 }, (_, i) => css(kelvinRGB(K_MIN + (K_MAX - K_MIN) * i / 7))).join(',');
  const hStops = Array.from({ length: 13 }, (_, i) => css(hueRGB(i * 30))).join(',');
  root.innerHTML = `<div class="lp">
    <div class="lp-light"></div>
    <div class="lp-torch" hidden><button class="lp-power" aria-label="Flashlight on or off">${ctx.svg(I.power, 2.2)}</button><div class="lp-note"></div></div>
    <div class="lp-stat"><span class="time"></span><span class="bat"></span></div>
    <div class="lp-hud"></div>
    <div class="lp-panel">
      <div class="lp-row">
        <button class="lp-ib" data-a="home" aria-label="All tools">${ctx.svg(I.back, 2.2)}</button>
        <div class="lp-seg" data-g="mode"><button data-v="lamp">Lamp</button><button data-v="torch">Flashlight</button></div>
        <button class="lp-ib" data-a="timer" aria-label="Sleep timer">${ctx.svg(I.timer, 2)}</button>
      </div>
      <div class="lamp-only">
        <div class="lp-sl" style="margin-top:12px"><span class="lbl">${ctx.svg(I.sun, 2)}</span><input class="lp-range" data-r="level" type="range" min="0" max="1000" style="--track:linear-gradient(90deg,#1a1714,#fff3dc)" aria-label="Brightness"><span class="val v-level"></span></div>
        <div class="lp-row"><div class="lp-seg" data-g="kind"><button data-v="white">White</button><button data-v="color">Colour</button></div></div>
        <div class="lp-sl" style="margin-top:12px"><span class="lbl">${ctx.svg(I.drop, 2)}</span><input class="lp-range" data-r="tone" type="range" min="0" max="1000" aria-label="Colour"><span class="val v-tone"></span></div>
        <div class="lp-chips" style="margin-top:12px">${PRESETS.map(([n, p], i) => `<button data-p="${i}" style="--sw:${css(p.kind === 'white' ? kelvinRGB(p.kelvin) : hueRGB(p.hue))}"><i></i>${n}</button>`).join('')}</div>
      </div>
      <div class="torch-only" hidden>
        <div class="lp-sl t-strength" style="margin-top:12px"><span class="lbl">${ctx.svg(I.sun, 2)}</span><input class="lp-range" data-r="torch" type="range" min="1" max="${Math.max(2, levels)}" step="1" style="--track:linear-gradient(90deg,#3a3326,#fde68a)" aria-label="Flashlight strength"><span class="val v-torch"></span></div>
        <div class="lp-chips plain" data-g="pattern" style="margin-top:12px"><button data-v="steady">Steady</button><button data-v="strobe">Strobe</button><button data-v="sos">SOS</button></div>
      </div>
    </div>
  </div>`;
  const q = s => root.querySelector(s);
  const lamp = q('.lp'), light = q('.lp-light'), stat = q('.lp-stat'), hud = q('.lp-hud'), panel = q('.lp-panel'), torchView = q('.lp-torch');
  const rLevel = q('[data-r=level]'), rTone = q('[data-r=tone]'), rTorch = q('[data-r=torch]');

  // ---------------------------------------------------------------- lamp drawing
  let dim = 1;          // 1, or falling to 0 while the sleep timer fades the lamp out
  let lastBacklight = null;
  function applyLight() {
    if (S.mode !== 'lamp') return;
    const { backlight, inten } = output(S.level), rgb = baseRGB(), m = inten * dim;
    light.style.backgroundColor = css(rgb, m);
    // the clock: darker than a bright lamp, a little brighter than a dim one
    stat.style.color = m > .45 ? 'rgba(0,0,0,.42)' : css(rgb, Math.min(1, m * 2.6 + .14));
    const bl = dim < 1 ? backlight * dim : backlight;
    if (hasBright && bl !== lastBacklight) { lastBacklight = bl; G.setBrightness(bl); }
  }
  const toneText = () => S.kind === 'white' ? Math.round(S.kelvin / 50) * 50 + ' K' : Math.round(S.hue) + '°';
  function drawControls() {
    root.querySelectorAll('[data-g=mode] button').forEach(b => b.classList.toggle('on', b.dataset.v === S.mode));
    root.querySelectorAll('[data-g=kind] button').forEach(b => b.classList.toggle('on', b.dataset.v === S.kind));
    root.querySelectorAll('[data-g=pattern] button').forEach(b => b.classList.toggle('on', b.dataset.v === S.pattern));
    root.querySelectorAll('[data-p]').forEach(b => { const p = PRESETS[+b.dataset.p][1]; b.classList.toggle('on', p.kind === S.kind && (p.kind === 'white' ? Math.abs(p.kelvin - S.kelvin) < 60 : Math.abs(p.hue - S.hue) < 4)); });
    rLevel.value = Math.round(S.level * 1000);
    q('.v-level').textContent = Math.max(1, Math.round(S.level * 100)) + '%';
    rTone.style.setProperty('--track', `linear-gradient(90deg,${S.kind === 'white' ? kStops : hStops})`);
    rTone.value = Math.round(S.kind === 'white' ? (S.kelvin - K_MIN) / (K_MAX - K_MIN) * 1000 : S.hue / 360 * 1000);
    q('.v-tone').textContent = toneText();
    q('.lamp-only').hidden = S.mode !== 'lamp';
    q('.torch-only').hidden = S.mode !== 'torch';
    q('.t-strength').hidden = levels < 2;
    rTorch.value = S.torchLevel || 1;
    q('.v-torch').textContent = levels > 1 ? Math.round((S.torchLevel || 1) / levels * 100) + '%' : '';
    q('[data-a=timer]').classList.toggle('on', !!timerEnd);
  }

  // ---------------------------------------------------------------- time and battery
  let battery = null;
  if (!G.battery && navigator.getBattery) navigator.getBattery().then(b => { battery = b; drawStat(); b.onlevelchange = b.onchargingchange = drawStat; }).catch(() => {});
  function drawStat() {
    const d = new Date();
    q('.time').textContent = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    let pct = -1, chg = false;
    if (G.battery) { pct = G.battery(); chg = G.charging ? G.charging() : false; }
    else if (battery) { pct = Math.round(battery.level * 100); chg = battery.charging; }
    const fill = Math.max(1, Math.round(pct / 100 * 12));
    q('.bat').innerHTML = pct < 0 ? '' : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="2.5" y="7" width="17" height="10" rx="2.5"/><path d="M22 10.5v3" stroke-linecap="round"/><rect x="5" y="9.5" width="${fill}" height="5" rx="1" fill="currentColor" stroke="none"/></svg>${pct}%${chg ? ' ⚡' : ''}`;
    if (timerEnd) q('.time').textContent += ' · ' + Math.max(0, Math.ceil((timerEnd - Date.now()) / 60000)) + ' min';
  }
  const statT = setInterval(drawStat, 10000);

  // ---------------------------------------------------------------- panel, hint, hud
  let hideT = 0, hudT = 0;
  function showPanel(on) {
    clearTimeout(hideT);
    panel.classList.toggle('off', !on);
    if (on && S.mode === 'lamp') hideT = setTimeout(() => showPanel(false), 6000);
  }
  function flash(text) { hud.textContent = text; hud.classList.add('show'); clearTimeout(hudT); hudT = setTimeout(() => hud.classList.remove('show'), 900); }
  if (!ctx.store.get('hinted', false)) {
    const h = document.createElement('div'); h.className = 'lp-hint';
    h.innerHTML = 'Swipe up or down to dim<br>Swipe sideways to change the colour<br>Tap for controls';
    lamp.append(h); ctx.store.set('hinted', true);
    setTimeout(() => { h.style.opacity = 0; setTimeout(() => h.remove(), 500); }, 4500);
  }

  // ---------------------------------------------------------------- gestures on the light
  let g = null;
  lamp.addEventListener('pointerdown', e => {
    if (S.mode !== 'lamp' || panel.contains(e.target)) return;
    g = { x: e.clientX, y: e.clientY, axis: null, level: S.level, kelvin: S.kelvin, hue: S.hue, id: e.pointerId };
    lamp.setPointerCapture(e.pointerId);
  });
  lamp.addEventListener('pointermove', e => {
    if (!g || e.pointerId !== g.id) return;
    const dx = e.clientX - g.x, dy = e.clientY - g.y;
    if (!g.axis && Math.hypot(dx, dy) > 12) g.axis = Math.abs(dy) >= Math.abs(dx) ? 'y' : 'x';
    if (g.axis === 'y') {
      S.level = clamp(g.level - dy / (lamp.clientHeight * .75), 0, 1);
      flash(Math.max(1, Math.round(S.level * 100)) + '%');
    } else if (g.axis === 'x') {
      const f = dx / lamp.clientWidth;
      if (S.kind === 'white') S.kelvin = clamp(g.kelvin + f * (K_MAX - K_MIN), K_MIN, K_MAX);
      else S.hue = ((g.hue + f * 360) % 360 + 360) % 360;
      flash(toneText());
    }
    if (g.axis) { applyLight(); drawControls(); }
  });
  const up = e => {
    if (!g || e.pointerId !== g.id) return;
    if (!g.axis) showPanel(panel.classList.contains('off')); else save();
    g = null;
  };
  lamp.addEventListener('pointerup', up);
  lamp.addEventListener('pointercancel', up);

  // ---------------------------------------------------------------- panel controls
  panel.addEventListener('pointerdown', () => showPanel(true));
  panel.addEventListener('input', e => {
    const r = e.target.dataset.r;
    if (r === 'level') S.level = +e.target.value / 1000;
    if (r === 'tone') { if (S.kind === 'white') S.kelvin = K_MIN + (K_MAX - K_MIN) * e.target.value / 1000; else S.hue = e.target.value / 1000 * 360; }
    if (r === 'torch') { S.torchLevel = +e.target.value; if (torchState) setTorch(S.torchLevel); }
    applyLight(); drawControls(); save(); showPanel(true);
  });
  panel.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const grp = b.parentElement.dataset.g;
    if (b.dataset.a === 'home') return ctx.home();
    if (b.dataset.a === 'timer') return pickTimer();
    if (b.dataset.p) Object.assign(S, PRESETS[+b.dataset.p][1]);
    if (grp === 'kind') S.kind = b.dataset.v;
    if (grp === 'mode' && S.mode !== b.dataset.v) setMode(b.dataset.v);
    if (grp === 'pattern' && S.pattern !== b.dataset.v) { S.pattern = b.dataset.v; if (torchState) startTorch(); }
    applyLight(); drawControls(); save(); showPanel(true);
  });

  // ---------------------------------------------------------------- flashlight
  let torchState = false, patT = 0;
  function setTorch(on) { if (levels > 0) G.torch(on ? (levels > 1 ? S.torchLevel || levels : 1) : 0); }
  function stopPattern() { clearTimeout(patT); patT = 0; }
  function startTorch() {
    stopPattern(); torchState = true;
    q('.lp-power').classList.add('on');
    if (S.pattern === 'steady') { setTorch(true); return; }
    // strobe: 10 flashes a second; SOS: ··· ––– ··· in Morse timing (dot = 1 unit)
    const U = 220, seq = S.pattern === 'strobe' ? [[1, 60], [0, 60]]
      : [...[1, 1, 1].flatMap(() => [[1, U], [0, U]]), [0, 2 * U], ...[1, 1, 1].flatMap(() => [[1, 3 * U], [0, U]]), [0, 2 * U], ...[1, 1, 1].flatMap(() => [[1, U], [0, U]]), [0, 6 * U]];
    let i = 0;
    (function step() { const [on, ms] = seq[i++ % seq.length]; setTorch(!!on); q('.lp-power').classList.toggle('on', !!on); patT = setTimeout(step, ms); })();
  }
  function stopTorch() { stopPattern(); torchState = false; setTorch(false); q('.lp-power').classList.remove('on'); }
  q('.lp-power').onclick = () => { torchState ? stopTorch() : startTorch(); ctx.buzz(15); };
  q('.lp-note').textContent = levels > 0 ? '' : window.genie ? 'This phone has no flashlight this app can use.' : 'The flashlight works in the installed app.';
  if (levels === 0) q('.lp-power').disabled = true;

  function setMode(m) {
    S.mode = m; if (m === 'torch') root.querySelector('.lp-hint')?.remove();
    torchView.hidden = m !== 'torch';
    light.hidden = m !== 'lamp';
    stat.style.color = m === 'torch' ? '#8a8378' : '';
    if (m === 'torch') { lastBacklight = null; if (hasBright) G.setBrightness(-1); showPanel(true); }
    else { stopTorch(); applyLight(); showPanel(true); }
    drawControls();
  }

  // ---------------------------------------------------------------- sleep timer: fades the lamp out
  let timerEnd = 0, fadeT = 0;
  const FADE = 60000;
  async function pickTimer() {
    const left = timerEnd ? Math.ceil((timerEnd - Date.now()) / 60000) : 0;
    const v = await ctx.ask('Sleep timer', [
      { label: 'Off', sub: timerEnd ? left + ' min left' : 'The lamp stays on', value: -1, on: !timerEnd },
      ...[15, 30, 60, 90].map(n => ({ label: n + ' minutes', sub: 'Then fades out over a minute', value: n })),
    ]);
    if (v === undefined) return;
    timerEnd = v > 0 ? Date.now() + v * 60000 : 0;
    dim = 1; applyLight(); drawControls(); drawStat();
  }
  fadeT = setInterval(() => {
    if (!timerEnd) return;
    const left = timerEnd - Date.now();
    if (left > FADE) return;
    dim = clamp(left / FADE, 0, 1); applyLight();
    if (left <= 0) {   // done: lamp and flashlight off, and the phone may sleep again
      timerEnd = 0; stopTorch(); ctx.awake(false); drawControls(); drawStat();
      light.style.backgroundColor = '#000';
    }
  }, 500);
  const wake = () => { if (dim < 1 && !timerEnd) { dim = 1; ctx.awake(true); applyLight(); } };
  lamp.addEventListener('pointerdown', wake, true);

  // the app goes to the background: patterns can't run there, so the flashlight goes off with them
  const vis = () => { if (document.hidden && torchState && S.pattern !== 'steady') stopTorch(); if (!document.hidden) drawStat(); };
  document.addEventListener('visibilitychange', vis);

  ctx.awake(true);
  setMode(S.mode);
  drawStat();
  showPanel(S.mode === 'torch');
  return () => {
    clearInterval(statT); clearInterval(fadeT); clearTimeout(hideT); clearTimeout(hudT);
    stopTorch(); if (hasBright) G.setBrightness(-1);
    document.removeEventListener('visibilitychange', vis);
  };
});
