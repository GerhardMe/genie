// Chess clock for two players facing each other. A running game survives closing the app.
TB.css('clock', `
  .ck { flex: 1; display: flex; flex-direction: column; padding-top: env(safe-area-inset-top); padding-bottom: env(safe-area-inset-bottom); }
  .ck-side { flex: 1; border: 0; margin: 8px; border-radius: 22px; background: var(--card); display: flex; flex-direction: column; align-items: center; justify-content: center; position: relative; touch-action: manipulation; }
  .ck-side.top { transform: rotate(180deg); }
  .ck-side.on { background: var(--accent); color: var(--accent-ink); }
  .ck-side.flag { background: var(--red); color: #fff; }
  .ck-side .time { font-size: min(24vw, 15vh); font-weight: 700; font-variant-numeric: tabular-nums; letter-spacing: -.02em; line-height: 1; }
  .ck-side .meta { position: absolute; bottom: 14px; left: 18px; right: 18px; display: flex; justify-content: space-between; font-size: 14px; opacity: .75; }
  .ck-mid { display: flex; justify-content: center; align-items: center; gap: 10px; padding: 0 12px; }
  .ck-mid button { height: 48px; min-width: 52px; border: 1px solid var(--line); background: var(--card); border-radius: 14px; padding: 0 12px; font-weight: 600; display: flex; align-items: center; justify-content: center; }
  .ck-mid button svg { width: 22px; height: 22px; }
  .ck-mid .tc { flex: 1; max-width: 170px; }
  .ck-mid .armed { background: var(--red); color: #fff; border-color: var(--red); }
  .ck-sheet { position: fixed; inset: 0; background: rgba(0,0,0,.4); display: flex; align-items: flex-end; z-index: 10; }
  .ck-sheet > div { width: 100%; background: var(--card); border-radius: 20px 20px 0 0; padding: 18px 16px calc(18px + env(safe-area-inset-bottom)); }
  .ck-sheet h2 { margin: 0 0 12px; font-size: 18px; }
  .ck-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
  .ck-grid button { height: 54px; border: 1px solid var(--line); background: var(--bg); border-radius: 12px; font-weight: 700; display: flex; flex-direction: column; align-items: center; justify-content: center; line-height: 1.1; }
  .ck-grid button small { font-weight: 500; color: var(--muted); font-size: 11px; }
  .ck-grid button.on { border-color: var(--accent); box-shadow: inset 0 0 0 1px var(--accent); }
  .ck-custom { display: flex; gap: 10px; margin-top: 14px; }
  .ck-custom label { flex: 1; font-size: 13px; color: var(--muted); }
  .ck-custom input { display: block; width: 100%; margin-top: 4px; height: 46px; border: 1px solid var(--line); border-radius: 10px; background: var(--bg); color: var(--ink); font: inherit; font-size: 18px; padding: 0 12px; }
  .ck-custom .btn { height: 46px; align-self: flex-end; }
`);
TB.def('clock', (root, ctx) => {
  const PRESETS = [[1, 0, 'Bullet'], [3, 0, 'Blitz'], [3, 2, 'Blitz'], [5, 0, 'Blitz'], [5, 3, 'Blitz'], [10, 0, 'Rapid'], [10, 5, 'Rapid'], [15, 10, 'Rapid'], [30, 0, 'Classical'], [60, 0, 'Classical'], [90, 30, 'Classical'], [0, 0, 'Custom']];
  const PLAY = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.4-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/></svg>';
  const PAUSE = '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>';
  let tc = ctx.store.get('tc', { min: 5, inc: 3 });
  const fresh = () => ({ left: { A: tc.min * 60000, B: tc.min * 60000 }, moves: { A: 0, B: 0 }, turn: null, since: 0, paused: false, flag: null });
  let C = ctx.store.get('state', null) || fresh();
  if (C.turn && !C.paused && !C.flag) { C.left[C.turn] = Math.max(0, C.left[C.turn] - (Date.now() - C.since)); C.paused = true; }   // came back: paused

  root.innerHTML = `<div class="ck">
    <button class="ck-side top" data-s="B"><span class="time"></span><span class="meta"><span class="mv"></span><span class="inc"></span></span></button>
    <div class="ck-mid">
      <button class="home" aria-label="All tools">${ctx.svg('<path d="M15 5l-7 7 7 7"/>', 2.2)}</button>
      <button class="reset" aria-label="Reset">${ctx.svg('<path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/>', 2)}</button>
      <button class="tc"></button>
      <button class="pause" aria-label="Pause"></button>
    </div>
    <button class="ck-side" data-s="A"><span class="time"></span><span class="meta"><span class="mv"></span><span class="inc"></span></span></button>
  </div>`;
  const q = s => root.querySelector(s), side = s => q(`.ck-side[data-s="${s}"]`);
  const remaining = s => C.turn === s && !C.paused && !C.flag ? C.left[s] - (Date.now() - C.since) : C.left[s];
  function fmt(ms) {
    ms = Math.max(0, ms);
    if (ms < 10000) return (Math.floor(ms / 100) / 10).toFixed(1);
    const t = Math.ceil(ms / 1000), h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, s = t % 60;
    return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s).padStart(2, '0');
  }
  const save = () => ctx.store.set('state', C);
  function draw() {
    for (const s of ['A', 'B']) {
      const el = side(s);
      el.querySelector('.time').textContent = fmt(remaining(s));
      el.classList.toggle('on', C.turn === s && !C.flag);
      el.classList.toggle('flag', C.flag === s);
      el.querySelector('.mv').textContent = C.moves[s] ? C.moves[s] + (C.moves[s] === 1 ? ' move' : ' moves') : '';
      el.querySelector('.inc').textContent = tc.inc ? '+' + tc.inc + 's' : '';
    }
    q('.tc').textContent = tc.min + (tc.inc ? ' | ' + tc.inc : ' min');
    const running = C.turn && !C.paused && !C.flag;
    q('.pause').innerHTML = running ? PAUSE : PLAY;
    q('.pause').style.visibility = C.turn && !C.flag ? 'visible' : 'hidden';
  }
  function press(s) {   // the player on side s finished their move
    if (C.flag) return;
    if (C.paused) { resume(); return; }
    const other = s === 'A' ? 'B' : 'A';
    if (C.turn === null) { C.turn = other; C.since = Date.now(); ctx.awake(true); ctx.beep(660, .05); ctx.buzz(25); save(); draw(); return; }
    if (C.turn !== s) return;
    C.left[s] = remaining(s) + tc.inc * 1000; C.moves[s]++;
    C.turn = other; C.since = Date.now();
    ctx.beep(520, .04); ctx.buzz(25); save(); draw();
  }
  function pause() { if (!C.turn || C.paused || C.flag) return; C.left[C.turn] = remaining(C.turn); C.paused = true; ctx.awake(false); save(); draw(); }
  function resume() { if (!C.paused) return; C.paused = false; C.since = Date.now(); ctx.awake(true); save(); draw(); }
  for (const s of ['A', 'B']) side(s).addEventListener('pointerdown', e => { e.preventDefault(); press(s); });
  q('.pause').onclick = () => C.paused ? resume() : pause();
  q('.home').onclick = () => { pause(); ctx.home(); };
  let armed = 0, armT = 0;
  q('.reset').onclick = () => {
    if (C.turn && !C.flag) {   // a game is on: pause, and ask for a second tap
      pause();
      if (Date.now() - armed > 2000) { armed = Date.now(); q('.reset').classList.add('armed'); clearTimeout(armT); armT = setTimeout(() => q('.reset').classList.remove('armed'), 2000); return; }
    }
    q('.reset').classList.remove('armed');
    C = fresh(); ctx.awake(false); save(); draw();
  };
  let raf = 0;
  (function tick() {
    if (C.turn && !C.paused && !C.flag && remaining(C.turn) <= 0) {
      C.left[C.turn] = 0; C.flag = C.turn; ctx.awake(false);
      ctx.buzz([0, 400, 150, 400]); ctx.beep(880, .6); save();
    }
    draw();
    raf = requestAnimationFrame(tick);
  })();

  // time-control picker
  q('.tc').onclick = () => {
    if (C.turn && !C.paused && !C.flag) return;
    const sh = document.createElement('div'); sh.className = 'ck-sheet';
    sh.innerHTML = `<div><h2>Time control</h2><div class="ck-grid">${PRESETS.map(([m, i, n], k) => `<button data-k="${k}" class="${m === tc.min && i === tc.inc ? 'on' : ''}">${m ? m + (i ? ' | ' + i : ' min') : '⋯'}<small>${n}</small></button>`).join('')}</div>
      <div class="ck-custom"><label>Minutes<input type="number" inputmode="decimal" min="0.5" max="600" step="0.5" value="${tc.min}"></label><label>Increment (s)<input type="number" inputmode="numeric" min="0" max="600" value="${tc.inc}"></label><button class="btn">Set</button></div></div>`;
    const [mi, ii] = sh.querySelectorAll('input');
    const set = (min, inc) => { tc = { min, inc }; ctx.store.set('tc', tc); C = fresh(); save(); sh.remove(); draw(); };
    sh.onclick = e => {
      if (e.target === sh) return sh.remove();
      const b = e.target.closest('.ck-grid button');
      if (b) { const [m, i] = PRESETS[+b.dataset.k]; return m ? set(m, i) : mi.focus(); }
      if (e.target.closest('.btn')) set(Math.min(600, Math.max(.5, +mi.value || 5)), Math.min(600, Math.max(0, Math.round(+ii.value || 0))));
    };
    document.body.append(sh);
  };
  const hide = () => { if (document.hidden) save(); };
  document.addEventListener('visibilitychange', hide);
  draw();
  return () => { cancelAnimationFrame(raf); clearTimeout(armT); pause(); save(); document.removeEventListener('visibilitychange', hide); document.querySelectorAll('.ck-sheet').forEach(n => n.remove()); };
});
