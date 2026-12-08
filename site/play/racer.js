// Joyride: a top-down arcade racer for the big screen. Three laps, up to eight cars.
'use strict';

const Racer = (() => {
  const VW = 1600, VH = 900;          // the track is designed in this space and scaled to the screen
  const ROAD = 116, LAPS = 3, CAR_R = 14;
  // control points of the circuit, smoothed into a loop
  const POINTS = [[250, 160], [760, 120], [1180, 150], [1430, 250], [1470, 470], [1330, 600], [1120, 560],
                  [960, 430], [800, 470], [760, 640], [900, 770], [700, 820], [380, 790], [190, 650], [150, 420], [180, 240]];

  // ---- the track: a Catmull-Rom loop resampled to evenly spaced points
  function buildTrack() {
    const raw = [], n = POINTS.length;
    for (let i = 0; i < n; i++) {
      const p0 = POINTS[(i - 1 + n) % n], p1 = POINTS[i], p2 = POINTS[(i + 1) % n], p3 = POINTS[(i + 2) % n];
      for (let k = 0; k < 40; k++) {
        const t = k / 40, t2 = t * t, t3 = t2 * t;
        raw.push([0, 1].map(j => 0.5 * ((2 * p1[j]) + (-p0[j] + p2[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t2 + (-p0[j] + 3 * p1[j] - 3 * p2[j] + p3[j]) * t3)));
      }
    }
    let len = 0; const cum = [0];
    for (let i = 1; i <= raw.length; i++) { const a = raw[i - 1], b = raw[i % raw.length]; len += Math.hypot(b[0] - a[0], b[1] - a[1]); cum.push(len); }
    const N = 600, pts = [];
    let j = 0;
    for (let i = 0; i < N; i++) {
      const d = len * i / N;
      while (cum[j + 1] < d) j++;
      const a = raw[j], b = raw[(j + 1) % raw.length], f = (d - cum[j]) / (cum[j + 1] - cum[j] || 1);
      pts.push({ x: a[0] + (b[0] - a[0]) * f, y: a[1] + (b[1] - a[1]) * f });
    }
    for (let i = 0; i < N; i++) {
      const a = pts[(i - 1 + N) % N], b = pts[(i + 1) % N], l = Math.hypot(b.x - a.x, b.y - a.y);
      pts[i].tx = (b.x - a.x) / l; pts[i].ty = (b.y - a.y) / l;
    }
    return { pts, N, len };
  }
  const T = buildTrack();

  function nearest(x, y, around) {
    let best = around, bd = Infinity;
    const span = around == null ? T.N : 40;
    for (let k = -span; k <= span; k++) {
      const i = around == null ? (k + T.N) % T.N : (around + k + T.N) % T.N;
      const p = T.pts[i], d = (p.x - x) ** 2 + (p.y - y) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    return { i: best, d: Math.sqrt(bd) };
  }

  // ---------------------------------------------------------------- one race
  function create(canvas, players, api) {
    const ctx = canvas.getContext('2d');
    let W = 0, H = 0, DPR = 1, scale = 1, ox = 0, oy = 0, bg = null;
    const cars = [], skids = [];
    let state = 'countdown', t0 = performance.now(), firstFinish = 0, running = true, last = performance.now(), hudAt = 0;

    function addCar(p, slot) {
      const row = Math.floor(slot / 2), col = slot % 2;
      const i = (T.N - 10 - row * 16 + T.N) % T.N, pt = T.pts[i];
      const side = col ? 1 : -1;
      cars.push({
        p, cid: p.cid, x: pt.x - pt.ty * side * ROAD * 0.22, y: pt.y + pt.tx * side * ROAD * 0.22,
        a: Math.atan2(pt.ty, pt.tx), vx: 0, vy: 0, idx: i, prog: i - T.N, lap: 0, finished: null,
        input: { s: 0, g: 0, b: 0 }, bot: p.bot ? { skill: 0.86 + Math.random() * 0.1, look: 10 + Math.floor(Math.random() * 6) } : null,
        wallAt: 0, bumpAt: 0,
      });
    }
    players.forEach((p, i) => addCar(p, i));

    // ---- layout
    function resize() {
      DPR = Math.min(devicePixelRatio || 1, 2);
      W = innerWidth; H = innerHeight;
      canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
      scale = Math.min(W / VW, H / VH) * 0.96; ox = (W - VW * scale) / 2; oy = (H - VH * scale) / 2;
      bg = renderTrack();
    }
    function renderTrack() {
      const c = document.createElement('canvas'); c.width = canvas.width; c.height = canvas.height;
      const x = c.getContext('2d');
      x.setTransform(DPR, 0, 0, DPR, 0, 0);
      // grass with mown stripes
      x.fillStyle = '#4c8c3f'; x.fillRect(0, 0, W, H);
      x.fillStyle = 'rgba(255,255,255,.035)';
      for (let i = -H; i < W; i += 60) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i + 30, 0); x.lineTo(i + 30 + H, H); x.lineTo(i + H, H); x.fill(); }
      x.translate(ox, oy); x.scale(scale, scale);
      const path = new Path2D();
      T.pts.forEach((p, i) => i ? path.lineTo(p.x, p.y) : path.moveTo(p.x, p.y)); path.closePath();
      x.lineJoin = 'round'; x.lineCap = 'round';
      // run-off sand, curbs, asphalt, centre line
      x.strokeStyle = '#c9b27a'; x.lineWidth = ROAD + 70; x.stroke(path);
      x.strokeStyle = '#f5f5f5'; x.lineWidth = ROAD + 14; x.stroke(path);
      x.strokeStyle = '#d63a2f'; x.setLineDash([16, 16]); x.stroke(path); x.setLineDash([]);
      x.strokeStyle = '#3d4148'; x.lineWidth = ROAD; x.stroke(path);
      x.strokeStyle = 'rgba(255,255,255,.28)'; x.lineWidth = 3; x.setLineDash([22, 26]); x.stroke(path); x.setLineDash([]);
      // start/finish chequers across the road
      const s = T.pts[0];
      x.save(); x.translate(s.x, s.y); x.rotate(Math.atan2(s.ty, s.tx));
      for (let r = 0; r < 2; r++) for (let k = 0; k < 10; k++) {
        x.fillStyle = (r + k) % 2 ? '#111' : '#fff';
        x.fillRect(-8 + r * 8, -ROAD / 2 + k * ROAD / 10, 8, ROAD / 10);
      }
      x.restore();
      // a few trees and tyre stacks for decoration, kept off the track
      const rnd = mulberry(7);
      for (let k = 0; k < 40; k++) {
        const tx = rnd() * VW, ty = rnd() * VH;
        if (nearest(tx, ty).d < ROAD / 2 + 70) continue;
        x.fillStyle = 'rgba(0,0,0,.18)'; x.beginPath(); x.arc(tx + 5, ty + 6, 17, 0, 7); x.fill();
        x.fillStyle = '#2f6b2a'; x.beginPath(); x.arc(tx, ty, 17, 0, 7); x.fill();
        x.fillStyle = '#3f8a37'; x.beginPath(); x.arc(tx - 4, ty - 4, 10, 0, 7); x.fill();
      }
      return c;
    }
    addEventListener('resize', resize);
    resize();

    // ---- physics
    const ACC = 330, BRAKE = 520, REV = 140, TURN = 2.9, GRIP = 7, DRAG = 0.95, GRASS = 3.2;
    function step(dt, now) {
      const racing = state === 'race' || state === 'finishing';
      for (const c of cars) {
        if (c.bot) drive(c);
        const inp = c.finished != null ? { s: 0, g: 0, b: 1 } : racing ? c.input : { s: 0, g: 0, b: 0 };
        const fx = Math.cos(c.a), fy = Math.sin(c.a);
        let vf = c.vx * fx + c.vy * fy, vl = -c.vx * fy + c.vy * fx;
        if (inp.g) vf += ACC * dt;
        if (inp.b) vf = vf > 0 ? Math.max(0, vf - BRAKE * dt) : Math.max(-REV, vf - REV * dt);
        c.a += inp.s * TURN * dt * Math.max(-1, Math.min(1, vf / 140));
        const drift = Math.abs(vl);
        vl *= Math.exp(-GRIP * dt);
        const near = nearest(c.x, c.y, c.idx);
        const off = near.d > ROAD / 2 + 4;
        const drag = Math.exp(-(off ? GRASS : DRAG) * dt);
        vf *= drag; vl *= drag;
        const nfx = Math.cos(c.a), nfy = Math.sin(c.a);
        c.vx = vf * nfx - vl * nfy; c.vy = vf * nfy + vl * nfx;
        c.x += c.vx * dt; c.y += c.vy * dt;
        // tyre marks when sliding
        if (drift > 60 && !off) skids.push({ x: c.x, y: c.y, a: c.a, t: now });
        // barrier at the edge of the run-off
        const lim = ROAD / 2 + 60;
        if (near.d > lim) {
          const p = T.pts[near.i], nx = (c.x - p.x) / near.d, ny = (c.y - p.y) / near.d;
          c.x = p.x + nx * lim; c.y = p.y + ny * lim;
          const vn = c.vx * nx + c.vy * ny;
          if (vn > 0) { c.vx -= 1.5 * vn * nx; c.vy -= 1.5 * vn * ny; if (vn > 80 && now - c.wallAt > 400) { c.wallAt = now; api.buzz(c.cid, 60); } }
        }
        // progress round the lap
        let d = near.i - c.idx;
        if (d > T.N / 2) d -= T.N; else if (d < -T.N / 2) d += T.N;
        c.prog += d; c.idx = near.i;
        if (racing && c.finished == null) {
          const lap = Math.floor(c.prog / T.N) + 1;
          if (lap > c.lap) { c.lap = lap; if (lap > 1 && lap <= LAPS) api.buzz(c.cid, 25); }
          if (c.prog >= LAPS * T.N) {
            c.finished = now - t0 - 3000;
            api.buzz(c.cid, 200);
            if (!firstFinish) { firstFinish = now; state = 'finishing'; }
          }
        }
      }
      // cars bump each other
      for (let i = 0; i < cars.length; i++) for (let j = i + 1; j < cars.length; j++) {
        const a = cars[i], b = cars[j], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
        if (d >= CAR_R * 2 || d === 0) continue;
        const nx = dx / d, ny = dy / d, push = (CAR_R * 2 - d) / 2;
        a.x -= nx * push; a.y -= ny * push; b.x += nx * push; b.y += ny * push;
        const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
        if (rel < 0) {
          a.vx += nx * rel * 0.8; a.vy += ny * rel * 0.8; b.vx -= nx * rel * 0.8; b.vy -= ny * rel * 0.8;
          if (-rel > 60) for (const c of [a, b]) if (now - c.bumpAt > 300) { c.bumpAt = now; api.buzz(c.cid, 40); }
        }
      }
      while (skids.length && (skids.length > 1500 || now - skids[0].t > 6000)) skids.shift();
    }
    function drive(c) {   // bots aim a little way down the road
      const t = T.pts[(c.idx + c.bot.look) % T.N];
      let want = Math.atan2(t.y - c.y, t.x - c.x) - c.a;
      while (want > Math.PI) want -= 2 * Math.PI; while (want < -Math.PI) want += 2 * Math.PI;
      const speed = Math.hypot(c.vx, c.vy);
      c.input = { s: Math.max(-1, Math.min(1, want * 2.5)), g: speed < 330 * c.bot.skill || Math.abs(want) < 0.25 ? 1 : 0, b: Math.abs(want) > 0.7 && speed > 160 ? 1 : 0 };
    }

    // ---- standings
    function order() {
      return cars.slice().sort((a, b) => (a.finished != null) !== (b.finished != null) ? (a.finished != null ? -1 : 1)
        : a.finished != null ? a.finished - b.finished : b.prog - a.prog);
    }
    function sendHud(now) {
      if (now - hudAt < 250) return;
      hudAt = now;
      const o = order();
      for (const c of cars) if (!c.bot) api.hud(c.cid, { lap: Math.max(1, Math.min(LAPS, c.lap || 1)), laps: LAPS, pos: o.indexOf(c) + 1, n: cars.length,
        state: c.finished != null ? 'done' : state === 'countdown' ? 'countdown' : 'race' });
    }

    // ---- drawing
    function draw(now) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(bg, 0, 0);
      ctx.setTransform(DPR * scale, 0, 0, DPR * scale, DPR * ox, DPR * oy);
      ctx.fillStyle = 'rgba(20,20,20,.22)';
      for (const s of skids) { ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(s.a); ctx.fillRect(-10, -7, 4, 3); ctx.fillRect(-10, 4, 4, 3); ctx.restore(); }
      for (const c of cars) drawCar(c);
      ctx.font = '600 15px system-ui, sans-serif'; ctx.textAlign = 'center';
      for (const c of cars) {
        ctx.fillStyle = 'rgba(0,0,0,.45)';
        const w = ctx.measureText(c.p.name).width + 12;
        ctx.fillRect(c.x - w / 2, c.y - 40, w, 20);
        ctx.fillStyle = '#fff'; ctx.fillText(c.p.name, c.x, c.y - 25);
      }
      ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
      drawHud(now);
    }
    function drawCar(c) {
      ctx.save(); ctx.translate(c.x, c.y); ctx.rotate(c.a);
      ctx.fillStyle = 'rgba(0,0,0,.3)'; roundRect(-15, -8, 32, 19, 5); ctx.fill();
      ctx.fillStyle = '#1b1b1b'; ctx.fillRect(-11, -10, 7, 4); ctx.fillRect(-11, 6, 7, 4); ctx.fillRect(6, -10, 7, 4); ctx.fillRect(6, 6, 7, 4);
      ctx.fillStyle = c.p.color; roundRect(-16, -8, 32, 16, 5); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.fillRect(-12, -2, 22, 4);
      ctx.fillStyle = '#1f2937'; roundRect(2, -6, 7, 12, 2); ctx.fill();
      ctx.restore();
    }
    function roundRect(x, y, w, h, r) { ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h); }
    function drawHud(now) {
      const o = order(), lead = o[0];
      const pad = Math.max(14, W * 0.015), fs = Math.max(16, Math.min(W, H) * 0.032);
      ctx.textAlign = 'left'; ctx.textBaseline = 'top';
      ctx.font = `800 ${fs * 1.3}px system-ui, sans-serif`;
      ctx.fillStyle = 'rgba(0,0,0,.5)'; ctx.fillRect(pad - 8, pad - 6, fs * 6.2, fs * 1.9);
      ctx.fillStyle = '#fff'; ctx.fillText(`LAP ${Math.max(1, Math.min(LAPS, lead.lap || 1))}/${LAPS}`, pad, pad);
      // standings, right side
      ctx.font = `700 ${fs * 0.8}px system-ui, sans-serif`;
      const rowH = fs * 1.15, bw = fs * 7.5, bx = W - pad - bw;
      ctx.fillStyle = 'rgba(0,0,0,.5)'; ctx.fillRect(bx - 8, pad - 6, bw + 16, rowH * o.length + 12);
      o.forEach((c, i) => {
        const y = pad + i * rowH;
        ctx.fillStyle = '#fff'; ctx.fillText(`${i + 1}`, bx, y);
        ctx.fillStyle = c.p.color; ctx.fillRect(bx + fs * 1.1, y + fs * 0.15, fs * 0.55, fs * 0.55);
        ctx.fillStyle = '#fff'; ctx.fillText(c.p.name + (c.finished != null ? ' ✓' : ''), bx + fs * 1.9, y);
      });
      // countdown lights
      const since = now - t0;
      if (since < 4000) {
        const n = 3 - Math.floor(since / 1000), go = n <= 0;
        const r = Math.min(W, H) * 0.06, cx = W / 2, cy = H / 2;
        ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillRect(cx - r * 4.2, cy - r * 1.4, r * 8.4, r * 2.8);
        for (let k = 0; k < 3; k++) {
          ctx.fillStyle = go ? '#22c55e' : k < 3 - n ? '#ef4444' : '#3a3a3a';
          ctx.beginPath(); ctx.arc(cx + (k - 1) * r * 2.7, cy, r, 0, 7); ctx.fill();
        }
      }
      if (state === 'finishing') {
        const left = Math.max(0, 15 - Math.floor((now - firstFinish) / 1000));
        ctx.textAlign = 'center'; ctx.font = `800 ${fs}px system-ui, sans-serif`;
        ctx.fillStyle = 'rgba(0,0,0,.5)'; ctx.fillRect(W / 2 - fs * 7, H - pad - fs * 1.8, fs * 14, fs * 1.7);
        ctx.fillStyle = '#fff'; ctx.fillText(`${lead.p.name} wins! Race ends in ${left}`, W / 2, H - pad - fs * 1.5);
      }
    }

    // ---- loop
    let lastBeep = 4;
    function frame(now) {
      if (!running) return;
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      if (state === 'countdown') {
        const n = 3 - Math.floor((now - t0) / 1000);
        if (n < lastBeep) { lastBeep = n; beep(n <= 0 ? 880 : 440, n <= 0 ? 0.35 : 0.15); }
        if (now - t0 >= 3000) state = 'race';
      }
      step(dt, now);
      const humansLeft = cars.some(c => !c.bot && c.finished == null);
      if (state === 'finishing' && (!humansLeft || now - firstFinish > 15000)) {
        state = 'over';
        const rows = order().map(c => ({ cid: c.cid, name: c.p.name, color: c.p.color, time: c.finished }));
        setTimeout(() => api.done(rows), 1200);
      }
      sendHud(now);
      draw(now);
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);

    let audio = null;
    function beep(f, len) {
      try {
        audio = audio || new AudioContext();
        const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime;
        o.type = 'square'; o.frequency.value = f; g.gain.setValueAtTime(0.08, t); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
        o.connect(g).connect(audio.destination); o.start(t); o.stop(t + len);
      } catch (e) {}
    }

    return {
      input(cid, inp) { const c = cars.find(c => c.cid === cid); if (c) c.input = inp; },
      join(p) { if (!cars.find(c => c.cid === p.cid)) addCar(p, cars.length); },
      stop() { running = false; removeEventListener('resize', resize); },
    };
  }

  function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

  return { create };
})();
