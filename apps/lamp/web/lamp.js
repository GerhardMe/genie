// Lamp: the screen as a light, like a tent lantern. Almost nothing on screen: the time and battery
// are written as a faint shade of the light itself. Everything else is a gesture:
//   swipe up/down   brightness          swipe sideways   colour (an invisible slider)
//   hold            a few words: Lamp · Flame · Flashlight, the sleep timer (tap beside them to close)
// Flame mode is the light drawn from morphing Perlin noise, like a candle behind paper.
TB.css('lamp', `
  .lp { position: absolute; inset: 0; overflow: hidden; touch-action: none; background: #000; font-weight: 650; }
  .lp-light, .lp-flame { position: absolute; inset: 0; width: 100%; height: 100%; }
  .lp-flame { filter: blur(6px); transform: scale(1.06); }
  .lp-ink { color: var(--ink2); transition: color .4s; }
  .lp-stat { position: absolute; left: 0; right: 0; top: max(44px, calc(16px + env(safe-area-inset-top))); text-align: center; font-size: 19px; letter-spacing: .04em; font-variant-numeric: tabular-nums; pointer-events: none; }
  .lp-say { position: absolute; left: 0; right: 0; top: 46%; text-align: center; font-size: 27px; letter-spacing: .03em; pointer-events: none; opacity: 0; transition: opacity .5s; line-height: 1.7; padding: 0 30px; }
  .lp-say.show { opacity: 1; transition: opacity .15s; }
  .lp:has(.lp-menu) .lp-say { opacity: 0; transition: none; }   /* the menu's words, never two lines over each other */
  .lp-rail { position: absolute; pointer-events: none; opacity: 0; transition: opacity .6s; }
  .lp-rail.show { opacity: 1; transition: opacity .15s; }
  .lp-rail.v { right: 10px; top: 18%; bottom: 18%; width: 2px; background: var(--ink2); }
  .lp-rail.h { left: 14%; right: 14%; bottom: calc(18px + env(safe-area-inset-bottom)); height: 3px; border-radius: 2px; background: var(--strip); opacity: 0; }
  .lp-rail.h.show { opacity: .55; }
  .lp-rail i { position: absolute; width: 10px; height: 10px; border-radius: 50%; background: var(--ink2); }
  .lp-rail.v i { left: -4px; margin-top: -5px; }
  .lp-rail.h i { top: -4px; margin-left: -5px; background: var(--dot, var(--ink2)); box-shadow: 0 0 0 2px var(--ink2); }
  .lp-menu { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; background: rgba(0,0,0,.12); touch-action: auto; }
  .lp-menu .lp-r { display: flex; gap: 4px; }
  .lp-menu button { border: 0; background: none; color: var(--ink2); font: inherit; font-size: 23px; letter-spacing: .03em; min-height: 56px; padding: 0 14px; opacity: .75; }
  .lp-menu button.on { opacity: 1; font-weight: 700; text-decoration: underline; text-underline-offset: 6px; text-decoration-thickness: 1px; }
`);
TB.def('lamp', (root, ctx) => {
  const G = window.genie;
  const hasBright = !!G;
  const levels = G ? G.device.torchLevels() : 0;
  const K_MIN = 1600, K_MAX = 6500;
  const S = Object.assign({ mode: 'lamp', level: .6, pos: (2700 - K_MIN) / (K_MAX - K_MIN) / 2, flameLevel: .7, flameTone: .55, torchLevel: levels, pattern: 'steady' },
    ctx.store.get('s2', {}));
  const save = () => ctx.store.set('s2', S);
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

  // ---------------------------------------------------------------- colour
  function kelvinRGB(k) {   // Tanner Helland's fit of the black-body curve
    const t = k / 100;
    const r = t <= 66 ? 255 : 329.7 * Math.pow(t - 60, -.1332);
    const g = t <= 66 ? 99.47 * Math.log(t) - 161.12 : 288.12 * Math.pow(t - 60, -.0755);
    const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.52 * Math.log(t - 10) - 305.04;
    return [r, g, b].map(v => clamp(v, 0, 255));
  }
  function hueRGB(h) {
    const f = n => { const k = (n + h / 30) % 12; return 255 * (1 - Math.max(-1, Math.min(k - 3, 9 - k, 1))); };
    return [f(0), f(8), f(4)];
  }
  // The colour slider: the left half runs through whites from candle to daylight, the right half
  // continues from daylight blue round the colour wheel (fading in, so there is no jump).
  function posRGB(p) {
    if (p <= .5) return kelvinRGB(K_MIN + (K_MAX - K_MIN) * p * 2);
    const u = (p - .5) * 2, hue = (215 + u * 345) % 360, sat = clamp(u / .15, 0, 1);
    return mix(kelvinRGB(K_MAX), hueRGB(hue), sat);
  }
  const posName = p => p <= .5 ? Math.round((K_MIN + (K_MAX - K_MIN) * p * 2) / 100) * 100 + ' K' : '';
  const rgb = (c, m = 1) => `rgb(${c.map(v => Math.round(clamp(v * m, 0, 255))).join(',')})`;
  const STRIP = `linear-gradient(90deg,${Array.from({ length: 17 }, (_, i) => rgb(posRGB(i / 16))).join(',')})`;
  // One brightness control: the top part drives the backlight, the bottom part darkens the picture
  // too, so the lamp goes far dimmer than the screen's lowest setting.
  function output(L) {
    if (!hasBright) return { backlight: -1, inten: .03 + .97 * Math.pow(L, 1.4) };
    if (L >= .25) return { backlight: Math.pow((L - .25) / .75, 1.6), inten: 1 };
    return { backlight: 0, inten: .03 + .97 * Math.pow(L / .25, 1.5) };
  }
  // Text is the light itself, a shade darker (or, on a dim light, a shade brighter).
  const inkFor = (c, m) => m > .35 ? rgb(c, m * .8) : rgb(c, Math.min(1, m * 2.2 + .06));

  // ---------------------------------------------------------------- Perlin noise (improved, 3D)
  const P = new Uint8Array(512);
  { const p = Array.from({ length: 256 }, (_, i) => i); for (let i = 255; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; } for (let i = 0; i < 512; i++) P[i] = p[i & 255]; }
  const fade = t => t * t * t * (t * (t * 6 - 15) + 10);
  const lerp = (a, b, t) => a + t * (b - a);
  function grad(h, x, y, z) { h &= 15; const u = h < 8 ? x : y, v = h < 4 ? y : h === 12 || h === 14 ? x : z; return ((h & 1) ? -u : u) + ((h & 2) ? -v : v); }
  function noise(x, y, z) {
    const X = Math.floor(x) & 255, Y = Math.floor(y) & 255, Z = Math.floor(z) & 255;
    x -= Math.floor(x); y -= Math.floor(y); z -= Math.floor(z);
    const u = fade(x), v = fade(y), w = fade(z);
    const A = P[X] + Y, AA = P[A] + Z, AB = P[A + 1] + Z, B = P[X + 1] + Y, BA = P[B] + Z, BB = P[B + 1] + Z;
    return lerp(lerp(lerp(grad(P[AA], x, y, z), grad(P[BA], x - 1, y, z), u), lerp(grad(P[AB], x, y - 1, z), grad(P[BB], x - 1, y - 1, z), u), v),
      lerp(lerp(grad(P[AA + 1], x, y, z - 1), grad(P[BA + 1], x - 1, y, z - 1), u), lerp(grad(P[AB + 1], x, y - 1, z - 1), grad(P[BB + 1], x - 1, y - 1, z - 1), u), v), w);
  }
  // fire colours from ember to candle-white; flameTone slides along them
  const FIRE = [[0, [40, 4, 0]], [.3, [150, 32, 0]], [.5, [225, 85, 5]], [.68, [255, 140, 25]], [.84, [255, 190, 80]], [1, [255, 232, 170]]];
  function fire(v) {
    v = clamp(v, 0, 1);
    for (let i = 1; i < FIRE.length; i++) if (v <= FIRE[i][0]) { const [a, ca] = FIRE[i - 1], [b, cb] = FIRE[i]; return mix(ca, cb, (v - a) / (b - a)); }
    return FIRE[FIRE.length - 1][1];
  }

  // ---------------------------------------------------------------- page
  root.innerHTML = `<div class="lp">
    <div class="lp-light"></div><canvas class="lp-flame" hidden></canvas>
    <div class="lp-stat lp-ink"></div>
    <div class="lp-say lp-ink"></div>
    <div class="lp-rail v"><i></i></div><div class="lp-rail h" style="--strip:${STRIP}"><i></i></div>
  </div>`;
  const q = s => root.querySelector(s);
  const lamp = q('.lp'), light = q('.lp-light'), cv = q('.lp-flame'), stat = q('.lp-stat'), say = q('.lp-say');
  const railV = q('.lp-rail.v'), railH = q('.lp-rail.h');
  const c2 = cv.getContext('2d');

  let dim = 1;            // falls to 0 while the sleep timer fades the light out
  let lastBacklight = null;
  function backlight(v) { if (hasBright && v !== lastBacklight) { lastBacklight = v; G.screen.brightness(v); } }
  const level = () => S.mode === 'flame' ? S.flameLevel : S.mode === 'torch' ? (S.torchLevel || 1) / Math.max(1, levels) : S.level;
  function apply() {
    if (S.mode === 'lamp') {
      const { backlight: bl, inten } = output(S.level), c = posRGB(S.pos), m = inten * dim;
      light.style.backgroundColor = rgb(c, m);
      lamp.style.setProperty('--ink2', inkFor(c, m));
      backlight(bl * (dim < 1 ? dim : 1));
    } else if (S.mode === 'flame') {
      const { backlight: bl, inten } = output(S.flameLevel), m = inten * dim;
      lamp.style.setProperty('--ink2', inkFor(fire(.35 + S.flameTone * .5), m * .85));
      backlight(bl * (dim < 1 ? dim : 1));
    } else {
      lamp.style.setProperty('--ink2', 'rgba(255,236,210,.3)');
      backlight(-1);
    }
    railV.querySelector('i').style.top = (1 - level()) * 100 + '%';
    const hp = S.mode === 'flame' ? S.flameTone : S.pos;
    railH.querySelector('i').style.left = hp * 100 + '%';
    railH.style.setProperty('--dot', S.mode === 'flame' ? rgb(fire(.35 + hp * .5)) : rgb(posRGB(hp)));
    railH.style.setProperty('--strip', S.mode === 'flame' ? `linear-gradient(90deg,${rgb(fire(.35))},${rgb(fire(.85))})` : STRIP);
  }

  // ---------------------------------------------------------------- flame
  let raf = 0, last = 0, t0 = performance.now();
  function sizeCanvas() { const W = 36; cv.width = W; cv.height = Math.max(40, Math.round(W * lamp.clientHeight / Math.max(1, lamp.clientWidth))); }
  let img = null;
  function drawFlame(now) {
    raf = requestAnimationFrame(drawFlame);
    if (now - last < 40) return;   // ~25 fps is plenty for a flame
    last = now;
    const W = cv.width, H = cv.height, t = (now - t0) / 1000;
    if (!img || img.width !== W || img.height !== H) img = c2.createImageData(W, H);
    const { inten } = output(S.flameLevel), m = inten * dim, tone = S.flameTone;
    const flick = .07 * noise(t * 2.3, 0, 7.7) + .04 * noise(t * 6.1, 3.1, 1.3);   // the whole light breathes
    const d = img.data;
    for (let y = 0; y < H; y++) {
      const fy = y / H;
      for (let x = 0; x < W; x++) {
        const fx = x / W;
        // rising, morphing noise: two octaves drifting upwards, slowly changing shape
        const n = noise(fx * 2.2, fy * 1.6 + t * .55, t * .3) * .65 + noise(fx * 5, fy * 4 + t * 1.2, t * .6 + 9) * .35;
        const glow = 1 - Math.hypot((fx - .5) * 1.1, (fy - .62) * .8) * .9;   // brightest a little below centre
        const v = .22 + tone * .38 + glow * .32 + n * .38 + flick;
        const c = fire(v), i = (y * W + x) * 4;
        d[i] = c[0] * m; d[i + 1] = c[1] * m; d[i + 2] = c[2] * m; d[i + 3] = 255;
      }
    }
    c2.putImageData(img, 0, 0);
  }

  // ---------------------------------------------------------------- flashlight
  let torchOn = false, patT = 0;
  function setTorch(on) { if (levels > 0) G.device.torch(on ? (levels > 1 ? S.torchLevel || levels : 1) : 0); }
  function startTorch() {
    clearTimeout(patT); torchOn = true;
    if (S.pattern === 'steady') { setTorch(true); return; }
    // strobe: ~8 flashes a second; SOS: ··· ––– ··· in Morse timing
    const U = 220, dots = n => Array.from({ length: 3 }, () => [[1, n * U], [0, U]]).flat();
    const seq = S.pattern === 'strobe' ? [[1, 60], [0, 60]] : [...dots(1), [0, 2 * U], ...dots(3), [0, 2 * U], ...dots(1), [0, 6 * U]];
    let i = 0;
    (function step() { const [on, ms] = seq[i++ % seq.length]; setTorch(!!on); patT = setTimeout(step, ms); })();
  }
  function stopTorch() { clearTimeout(patT); torchOn = false; setTorch(false); }
  const torchText = () => levels === 0 ? (window.genie ? 'No flashlight on this phone' : 'The flashlight works in the installed app')
    : torchOn ? 'Tap for off' : 'Tap for light';

  // ---------------------------------------------------------------- words: status, hints
  let sayT = 0, railT = 0;
  function tell(text, ms = 1100) { say.innerHTML = text; say.classList.add('show'); clearTimeout(sayT); if (ms) sayT = setTimeout(() => say.classList.remove('show'), ms); }
  function rails(which) { railV.classList.toggle('show', which.includes('v')); railH.classList.toggle('show', which.includes('h')); clearTimeout(railT); railT = setTimeout(() => { railV.classList.remove('show'); railH.classList.remove('show'); }, 1200); }
  let battery = null;
  if (!G && navigator.getBattery) navigator.getBattery().then(b => { battery = b; drawStat(); b.onlevelchange = b.onchargingchange = drawStat; }).catch(() => {});
  function drawStat() {
    let s = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    let pct = -1, chg = false;
    if (G) { const b = G.device.battery(); pct = b.level; chg = b.charging; }
    else if (battery) { pct = Math.round(battery.level * 100); chg = battery.charging; }
    if (pct >= 0) s += '    ' + pct + '%' + (chg ? ' +' : '');
    if (timerEnd) s += '    ' + Math.max(0, Math.ceil((timerEnd - Date.now()) / 60000)) + ' min';
    stat.textContent = s;
  }
  const statT = setInterval(drawStat, 10000);

  // ---------------------------------------------------------------- modes
  function setMode(m) {
    if (S.mode === 'torch' && m !== 'torch') stopTorch();
    S.mode = m; save();
    light.hidden = m !== 'lamp';
    cv.hidden = m !== 'flame';
    cancelAnimationFrame(raf);
    if (m === 'flame') { sizeCanvas(); raf = requestAnimationFrame(drawFlame); }
    apply();
    if (m === 'torch') tell(torchText(), 0); else say.classList.remove('show');
  }

  // ---------------------------------------------------------------- gestures
  let g = null, holdT = 0, menu = null;
  lamp.addEventListener('pointerdown', e => {
    if (menu) return;
    if (dim < 1 && !timerEnd) { dim = 1; ctx.awake(true); apply(); }   // woken after the timer
    g = { x: e.clientX, y: e.clientY, axis: null, id: e.pointerId, level: level(), h: S.mode === 'flame' ? S.flameTone : S.pos };
    lamp.setPointerCapture(e.pointerId);
    clearTimeout(holdT); holdT = setTimeout(() => { if (g && !g.axis) { g = null; ctx.buzz(12); openMenu(); } }, 550);
  });
  lamp.addEventListener('pointermove', e => {
    if (!g || e.pointerId !== g.id) return;
    const dx = e.clientX - g.x, dy = e.clientY - g.y;
    if (!g.axis && Math.hypot(dx, dy) > 12) { g.axis = Math.abs(dy) >= Math.abs(dx) ? 'y' : 'x'; clearTimeout(holdT); }
    if (g.axis === 'y') {
      const L = clamp(g.level - dy / (lamp.clientHeight * .7), 0, 1);
      if (S.mode === 'lamp') S.level = L;
      else if (S.mode === 'flame') S.flameLevel = L;
      else if (levels > 1) { S.torchLevel = clamp(Math.round(L * levels), 1, levels); if (torchOn && S.pattern === 'steady') setTorch(true); }
      else return;
      apply(); rails('v');
      tell(Math.max(1, Math.round(level() * 100)) + '%');
    } else if (g.axis === 'x' && S.mode !== 'torch') {
      const h = clamp(g.h + dx / (lamp.clientWidth * .9), 0, 1);
      if (S.mode === 'flame') S.flameTone = h; else S.pos = h;
      apply(); rails('h');
      if (S.mode === 'lamp') { const n = posName(S.pos); n ? tell(n) : say.classList.remove('show'); }
    }
  });
  const up = e => {
    if (!g || e.pointerId !== g.id) return;
    clearTimeout(holdT);
    if (!g.axis) {   // a tap: the flashlight toggles; elsewhere it just shows where the sliders are
      if (S.mode === 'torch') { if (levels) { torchOn ? stopTorch() : startTorch(); ctx.buzz(15); } tell(torchText(), 0); }
      else rails('vh');
    } else save();
    g = null;
  };
  lamp.addEventListener('pointerup', up);
  lamp.addEventListener('pointercancel', up);

  // ---------------------------------------------------------------- the hold menu: just words
  const TIMERS = [0, 15, 30, 60, 90];
  function openMenu() {
    say.classList.remove('show');
    menu = document.createElement('div'); menu.className = 'lp-menu lp-ink';
    const draw = () => {
      const left = timerEnd ? Math.ceil((timerEnd - Date.now()) / 60000) : 0;
      menu.innerHTML = `<div class="lp-r">${[['lamp', 'Lamp'], ['flame', 'Flame'], ['torch', 'Flashlight']].map(([v, n]) => `<button data-m="${v}" class="${S.mode === v ? 'on' : ''}">${n}</button>`).join('')}</div>
        ${S.mode === 'torch' && levels ? `<div class="lp-r">${[['steady', 'Steady'], ['strobe', 'Strobe'], ['sos', 'SOS']].map(([v, n]) => `<button data-p="${v}" class="${S.pattern === v ? 'on' : ''}">${n}</button>`).join('')}</div>` : ''}
        <div class="lp-r"><button data-a="timer">${timerEnd ? 'Sleep in ' + left + ' min' : 'Sleep timer off'}</button></div>`;
    };
    draw();
    menu.addEventListener('pointerdown', e => e.stopPropagation());
    menu.onclick = e => {
      const b = e.target.closest('button');
      if (!b) { menu.remove(); menu = null; return; }
      if (b.dataset.m) { setMode(b.dataset.m); }
      if (b.dataset.p) { S.pattern = b.dataset.p; save(); if (torchOn) startTorch(); }
      if (b.dataset.a === 'timer') {
        const cur = timerEnd ? TIMERS.findIndex(n => n * 60000 >= timerEnd - Date.now() - 1000) : 0;
        const n = TIMERS[(Math.max(0, cur) + 1) % TIMERS.length];
        timerEnd = n ? Date.now() + n * 60000 : 0; dim = 1; apply(); drawStat();
      }
      if (b.dataset.a === 'close') return ctx.home();
      draw();
    };
    lamp.append(menu);
  }

  // ---------------------------------------------------------------- sleep timer: fades the light out
  let timerEnd = 0;
  const FADE = 60000;
  const fadeT = setInterval(() => {
    if (!timerEnd) return;
    const left = timerEnd - Date.now();
    if (left > FADE) return;
    dim = clamp(left / FADE, 0, 1); apply();
    if (left <= 0) { timerEnd = 0; dim = 0; stopTorch(); apply(); ctx.awake(false); drawStat(); if (S.mode === 'torch') tell(torchText(), 0); }
  }, 500);

  const vis = () => { if (document.hidden && torchOn && S.pattern !== 'steady') stopTorch(); if (!document.hidden) drawStat(); };
  document.addEventListener('visibilitychange', vis);
  const resize = () => { if (S.mode === 'flame') sizeCanvas(); };
  addEventListener('resize', resize);

  // a first-time hint, in the same faint ink
  const seen = ctx.store.get('seen', 0);
  if (seen < 2) { ctx.store.set('seen', seen + 1); setTimeout(() => tell('Up · down: brightness<br>Sideways: colour<br>Hold: more', 4500), 300); }

  ctx.awake(true);
  if (G) G.screen.fullscreen(true);   // light the whole screen, bars and all
  setMode('flame');   // always opens on the flame; brightness and colours are kept
  drawStat();
  return () => {
    cancelAnimationFrame(raf); clearInterval(statT); clearInterval(fadeT); clearTimeout(sayT); clearTimeout(railT); clearTimeout(holdT);
    stopTorch(); if (G) { G.screen.brightness(-1); G.screen.fullscreen(false); }
    document.removeEventListener('visibilitychange', vis); removeEventListener('resize', resize);
  };
});
