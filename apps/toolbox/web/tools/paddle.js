// Paddle duel: one paddle at each end of the phone. Slide your finger on your half. First to 7.
TB.css('paddle', `
  .pd { position: absolute; inset: 0; background: #0b1020; touch-action: none; }
  .pd canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
  .pd .bar { position: absolute; left: 10px; top: 50%; transform: translateY(-50%); display: flex; gap: 8px; z-index: 2; }
  .pd .bar button { width: 46px; height: 46px; border-radius: 14px; border: 0; background: rgba(255,255,255,.12); color: #fff; display: grid; place-items: center; }
  .pd .bar svg { width: 22px; height: 22px; }
`);
TB.def('paddle', (root, ctx) => {
  root.innerHTML = `<div class="pd"><canvas></canvas><div class="bar">
    <button class="x" aria-label="All tools">${ctx.svg('<path d="M15 5l-7 7 7 7"/>', 2.2)}</button>
    <button class="p" aria-label="Pause"></button></div></div>`;
  const el = root.firstChild, cv = el.querySelector('canvas'), g = cv.getContext('2d');
  const PAUSE = ctx.svg('<path d="M9 5v14M15 5v14"/>', 3), PLAY = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.4-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/></svg>';
  let W = 0, H = 0, raf = 0, last = 0, paused = false, over = false;
  const WIN = 7, COL = ['#60a5fa', '#f87171'];
  const P = [{ x: .5, score: 0 }, { x: .5, score: 0 }];   // 0 bottom, 1 top; x is 0..1
  const ball = { x: .5, y: .5, vx: 0, vy: 0, wait: 1.2, speed: 0 };
  function fit() { const r = devicePixelRatio || 1; W = el.clientWidth; H = el.clientHeight; cv.width = W * r; cv.height = H * r; g.setTransform(r, 0, 0, r, 0, 0); }
  fit(); addEventListener('resize', fit);
  const pw = () => Math.max(70, W * .24), ph = 14, margin = () => Math.max(28, H * .05), br = () => Math.max(8, Math.min(W, H) * .022);
  function serve(toward) {   // toward: 0 bottom, 1 top
    ball.x = .5; ball.y = .5; ball.speed = H * .55; ball.wait = 1;
    const a = (Math.random() - .5) * .9;
    ball.vx = Math.sin(a); ball.vy = Math.cos(a) * (toward === 0 ? 1 : -1);
  }
  serve(Math.random() < .5 ? 0 : 1);
  // each finger steers the paddle on its half of the screen
  const fingers = new Map();
  el.addEventListener('pointerdown', e => {
    if (e.target.closest('button')) return;
    if (over) { P[0].score = P[1].score = 0; over = false; serve(Math.random() < .5 ? 0 : 1); return; }
    fingers.set(e.pointerId, e.clientY > H / 2 ? 0 : 1); move(e);
  });
  const move = e => { const who = fingers.get(e.pointerId); if (who != null) P[who].x = Math.max(0, Math.min(1, e.clientX / W)); };
  el.addEventListener('pointermove', move);
  const up = e => fingers.delete(e.pointerId);
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  const pBtn = el.querySelector('.p');
  const setPaused = v => { paused = v; pBtn.innerHTML = paused ? PLAY : PAUSE; ctx.awake(!paused); };
  pBtn.onclick = () => setPaused(!paused); setPaused(false);
  el.querySelector('.x').onclick = ctx.home;
  function step(dt) {
    if (paused || over) return;
    if (ball.wait > 0) { ball.wait -= dt; return; }
    const r = br(), w = pw();
    let x = ball.x * W + ball.vx * ball.speed * dt, y = ball.y * H + ball.vy * ball.speed * dt;
    if (x < r) { x = r; ball.vx = Math.abs(ball.vx); ctx.beep(300, .03, .06); }
    if (x > W - r) { x = W - r; ball.vx = -Math.abs(ball.vx); ctx.beep(300, .03, .06); }
    const yB = H - margin() - ph / 2, yT = margin() + ph / 2;
    for (const [who, py, dir] of [[0, yB, -1], [1, yT, 1]]) {
      const px = P[who].x * W;
      const hitting = dir < 0 ? ball.vy > 0 && y + r >= py - ph / 2 && ball.y * H + r <= py + ph / 2 : ball.vy < 0 && y - r <= py + ph / 2 && ball.y * H - r >= py - ph / 2;
      if (hitting && Math.abs(x - px) <= w / 2 + r) {
        const off = Math.max(-1, Math.min(1, (x - px) / (w / 2)));
        const a = off * 1.05;
        ball.vx = Math.sin(a); ball.vy = Math.cos(a) * dir;
        y = py + dir * (ph / 2 + r);
        ball.speed = Math.min(H * 2.2, ball.speed * 1.06);
        ctx.buzz(15); ctx.beep(who ? 520 : 440, .04, .08);
      }
    }
    ball.x = x / W; ball.y = y / H;
    if (y > H + r * 2 || y < -r * 2) {   // a point
      const scorer = y > H ? 1 : 0;
      P[scorer].score++; ctx.buzz([0, 80]); ctx.beep(220, .2, .1);
      if (P[scorer].score >= WIN) { over = true; ctx.buzz([0, 60, 60, 200]); }
      else serve(scorer === 0 ? 1 : 0);
    }
  }
  function drawText(t, x, y, size, rot, col = '#fff', alpha = 1) {
    g.save(); g.translate(x, y); g.rotate(rot); g.globalAlpha = alpha; g.fillStyle = col; g.font = `800 ${size}px system-ui`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, 0, 0); g.restore();
  }
  function frame(t) {
    const dt = Math.min(.05, (t - last) / 1000 || 0); last = t;
    step(dt);
    g.fillStyle = '#0b1020'; g.fillRect(0, 0, W, H);
    g.strokeStyle = 'rgba(255,255,255,.15)'; g.setLineDash([10, 12]); g.lineWidth = 3; g.beginPath(); g.moveTo(0, H / 2); g.lineTo(W, H / 2); g.stroke(); g.setLineDash([]);
    drawText(P[0].score, W - 40, H / 2 + 44, 44, 0, COL[0], .7);
    drawText(P[1].score, W - 40, H / 2 - 44, 44, Math.PI, COL[1], .7);
    const w = pw();
    for (const [who, py] of [[0, H - margin()], [1, margin()]]) {
      g.fillStyle = COL[who]; g.beginPath(); g.roundRect(P[who].x * W - w / 2, py - ph / 2, w, ph, ph / 2); g.fill();
    }
    if (!over) { g.fillStyle = '#fff'; g.globalAlpha = ball.wait > 0 ? .5 + .5 * Math.sin(t / 90) : 1; g.beginPath(); g.arc(ball.x * W, ball.y * H, br(), 0, 7); g.fill(); g.globalAlpha = 1; }
    if (ball.wait > 0 && !over && P[0].score + P[1].score === 0) {
      drawText('Slide on your half', W / 2, H * .72, 20, 0, '#fff', .6);
      drawText('Slide on your half', W / 2, H * .28, 20, Math.PI, '#fff', .6);
    }
    if (over) {
      const w0 = P[0].score > P[1].score;
      drawText(w0 ? 'You win!' : 'You lose', W / 2, H * .72, 36, 0, COL[0]);
      drawText(w0 ? 'You lose' : 'You win!', W / 2, H * .28, 36, Math.PI, COL[1]);
      drawText('Tap to play again', W / 2, H * .8, 16, 0, '#fff', .6);
      drawText('Tap to play again', W / 2, H * .2, 16, Math.PI, '#fff', .6);
    }
    if (paused && !over) drawText('Paused', W / 2, H / 2 - 30, 22, 0, '#fff', .7);
    raf = requestAnimationFrame(frame);
  }
  raf = requestAnimationFrame(frame);
  return () => { cancelAnimationFrame(raf); removeEventListener('resize', fit); ctx.awake(false); };
});
