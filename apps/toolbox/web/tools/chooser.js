// Who starts? Everyone puts a finger on the screen; after a moment one is picked.
TB.css('chooser', `
  .ch { position: absolute; inset: 0; touch-action: none; background: #111; color: #fff; }
  .ch canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
  .ch .msg { position: absolute; left: 0; right: 0; top: 50%; transform: translateY(-50%); text-align: center; font-size: 22px; font-weight: 700; opacity: .8; pointer-events: none; padding: 0 30px; }
  .ch .msg small { display: block; font-size: 15px; font-weight: 500; opacity: .7; margin-top: 6px; }
  .ch .x { position: absolute; top: calc(10px + env(safe-area-inset-top)); left: 10px; width: 48px; height: 48px; border-radius: 14px; border: 0; background: rgba(255,255,255,.12); color: #fff; display: grid; place-items: center; z-index: 2; }
  .ch .x svg { width: 24px; height: 24px; }
  .ch .mode { position: absolute; top: calc(10px + env(safe-area-inset-top)); right: 10px; height: 48px; border-radius: 14px; border: 0; background: rgba(255,255,255,.12); color: #fff; padding: 0 14px; font-weight: 600; z-index: 2; }
`);
TB.def('chooser', (root, ctx) => {
  const COLORS = ['#ef4444', '#3b82f6', '#22c55e', '#eab308', '#a855f7', '#f97316', '#06b6d4', '#ec4899', '#84cc16', '#f43f5e'];
  let mode = ctx.store.get('mode', 'one');   // one | teams
  root.innerHTML = `<div class="ch"><canvas></canvas><div class="msg">Everyone put a finger on the screen<small>Hold still. One will be picked.</small></div>
    <button class="x" aria-label="All tools">${ctx.svg('<path d="M15 5l-7 7 7 7"/>', 2.2)}</button><button class="mode"></button></div>`;
  const el = root.firstChild, cv = el.querySelector('canvas'), g = cv.getContext('2d'), msg = el.querySelector('.msg');
  el.querySelector('.x').onclick = ctx.home;
  const modeBtn = el.querySelector('.mode');
  const showMode = () => modeBtn.textContent = mode === 'one' ? 'Pick one' : 'Two teams';
  modeBtn.onclick = () => { mode = mode === 'one' ? 'teams' : 'one'; ctx.store.set('mode', mode); showMode(); };
  showMode();
  const fingers = new Map();   // pointerId -> { x, y, color, born, team }
  let changed = 0, picked = null, pickedAt = 0, raf = 0;
  function fit() { const r = devicePixelRatio || 1; cv.width = el.clientWidth * r; cv.height = el.clientHeight * r; g.setTransform(r, 0, 0, r, 0, 0); }
  fit(); addEventListener('resize', fit);
  const freeColor = () => COLORS.find(c => ![...fingers.values()].some(f => f.color === c)) || COLORS[fingers.size % COLORS.length];
  el.addEventListener('pointerdown', e => {
    if (e.target.closest('button')) return;
    if (picked) { if (Date.now() - pickedAt < 800) return; picked = null; fingers.clear(); }
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY, color: freeColor(), born: performance.now() });
    changed = performance.now(); ctx.buzz(10);
  });
  el.addEventListener('pointermove', e => { const f = fingers.get(e.pointerId); if (f) { f.x = e.clientX; f.y = e.clientY; } });
  const up = e => { if (!fingers.has(e.pointerId)) return; if (picked) return; fingers.delete(e.pointerId); changed = performance.now(); };
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  function pick() {
    const ids = [...fingers.keys()];
    const r = () => { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] / 2 ** 32; };
    if (mode === 'one') picked = ids[Math.floor(r() * ids.length)];
    else {   // shuffle into two teams
      const s = ids.map(id => [r(), id]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
      s.forEach((id, i) => { const f = fingers.get(id); f.team = i % 2; f.color = i % 2 ? '#3b82f6' : '#ef4444'; });
      picked = 'teams';
    }
    pickedAt = Date.now(); ctx.buzz([0, 60, 60, 120]); ctx.beep(880, .15);
  }
  function frame(t) {
    const w = el.clientWidth, h = el.clientHeight;
    g.clearRect(0, 0, w, h);
    msg.hidden = fingers.size > 0;
    const need = mode === 'one' ? 2 : 2;
    if (!picked && fingers.size >= need && t - changed > 1800) pick();
    for (const [id, f] of fingers) {
      const age = (t - f.born) / 1000, loser = picked && picked !== 'teams' && id !== picked;
      if (loser) continue;
      const r = 46 + Math.sin(age * 6) * 4 + (id === picked ? 14 + Math.sin(t / 120) * 6 : 0);
      g.globalAlpha = 1;
      g.fillStyle = f.color; g.beginPath(); g.arc(f.x, f.y, r, 0, 7); g.fill();
      g.strokeStyle = f.color; g.lineWidth = 6;
      if (!picked) { const p = Math.min(1, (t - changed) / 1800); if (fingers.size >= need) { g.beginPath(); g.arc(f.x, f.y, r + 14, -Math.PI / 2, -Math.PI / 2 + p * Math.PI * 2); g.stroke(); } }
      else { g.globalAlpha = .5; g.beginPath(); g.arc(f.x, f.y, r + 22 + Math.sin(t / 150) * 6, 0, 7); g.stroke(); }
      if (picked === 'teams') { g.globalAlpha = 1; g.fillStyle = '#fff'; g.font = '700 22px system-ui'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(f.team ? 'B' : 'A', f.x, f.y); }
    }
    g.globalAlpha = 1;
    raf = requestAnimationFrame(frame);
  }
  raf = requestAnimationFrame(frame);
  return () => { cancelAnimationFrame(raf); removeEventListener('resize', fit); };
});
