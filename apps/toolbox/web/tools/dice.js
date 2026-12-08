// Dice: d4 to d100, up to 12 at once, shake to roll, tap a die to keep it.
TB.css('dice', `
  .dice-bar { display: flex; gap: 6px; overflow-x: auto; padding: 0 12px 6px; scrollbar-width: none; align-items: center; }
  .dice-bar::-webkit-scrollbar { display: none; }
  .dice-count { display: flex; align-items: center; justify-content: center; gap: 2px; margin: 2px auto 0; background: var(--card); border: 1px solid var(--line); border-radius: 999px; }
  .dice-count button { width: 48px; height: 42px; border: 0; background: none; font-size: 22px; }
  .dice-count b { min-width: 80px; text-align: center; font-variant-numeric: tabular-nums; }
  .dice-table { flex: 1; min-height: 0; display: flex; flex-wrap: wrap; align-content: center; justify-content: center; gap: 14px; padding: 10px 18px; touch-action: manipulation; }
  .die { --s: 84px; width: var(--s); height: var(--s); border-radius: 18%; background: var(--card); box-shadow: 0 1px 0 var(--line), 0 4px 14px rgba(0,0,0,.10); display: grid; place-items: center; position: relative; border: 0; padding: 0; }
  .die.kept { background: #fde68a; color: #1d1d1b; }
  @media (prefers-color-scheme: dark) { .die.kept { background: #7c5e10; color: #fff; } }
  .die.kept::after { content: 'kept'; position: absolute; bottom: -18px; font-size: 11px; color: var(--muted); }
  .die.roll { animation: tumble .5s ease-out; }
  @keyframes tumble { 0% { transform: rotate(-25deg) scale(.85); } 40% { transform: rotate(18deg) scale(1.06); } 70% { transform: rotate(-6deg); } 100% { transform: none; } }
  .die .num { font-size: calc(var(--s) * .42); font-weight: 800; font-variant-numeric: tabular-nums; }
  .die .kind { position: absolute; top: 6%; right: 9%; font-size: 10px; color: var(--muted); font-weight: 600; }
  .pips { position: absolute; inset: 14%; display: grid; grid-template: repeat(3, 1fr) / repeat(3, 1fr); }
  .pips i { width: 62%; aspect-ratio: 1; border-radius: 50%; background: currentColor; place-self: center; visibility: hidden; }
  .pips i.p { visibility: visible; }
  .dice-result { text-align: center; padding: 4px 16px 0; min-height: 70px; }
  .dice-result .total { font-size: 44px; font-weight: 800; line-height: 1.1; font-variant-numeric: tabular-nums; }
  .dice-result .sum { color: var(--muted); font-size: 14px; }
  .dice-roll { margin: 10px 16px 6px; height: 58px; font-size: 19px; }
  .dice-hint { text-align: center; color: var(--muted); font-size: 12px; padding-bottom: 8px; }
  .dice-hist { display: flex; gap: 6px; overflow-x: auto; padding: 0 14px 10px; scrollbar-width: none; min-height: 34px; }
  .dice-hist span { flex: none; background: var(--card); border: 1px solid var(--line); border-radius: 8px; padding: 4px 9px; font-size: 13px; color: var(--muted); font-variant-numeric: tabular-nums; }
  .dice-hist span b { color: var(--ink); }
`);
TB.def('dice', (root, ctx) => {
  const KINDS = [2, 4, 6, 8, 10, 12, 20, 100];
  const PIPS = { 1: [4], 2: [2, 6], 3: [2, 4, 6], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
  let kind = ctx.store.get('kind', 6), count = ctx.store.get('count', 2), dice = [], rolls = ctx.store.get('rolls', []);
  const rand = n => { const a = new Uint32Array(1), lim = Math.floor(2 ** 32 / n) * n; do crypto.getRandomValues(a); while (a[0] >= lim); return a[0] % n + 1; };
  root.innerHTML = `
    <div class="dice-bar">${KINDS.map(k => `<button class="chip" data-k="${k}">${k === 2 ? 'Coin' : 'd' + k}</button>`).join('')}</div>
    <div class="dice-count"><button data-d="-1" aria-label="Fewer">−</button><b></b><button data-d="1" aria-label="More">+</button></div>
    <div class="dice-table"></div>
    <div class="dice-result"><div class="total"></div><div class="sum"></div></div>
    <button class="btn dice-roll">Roll</button>
    <div class="dice-hint">Or shake the phone · Tap a die to keep it</div>
    <div class="dice-hist"></div>`;
  const q = s => root.querySelector(s), table = q('.dice-table');
  for (const c of q('.dice-bar').children) c.onclick = () => { kind = +c.dataset.k; ctx.store.set('kind', kind); reset(); };
  for (const b of q('.dice-count').querySelectorAll('button')) b.onclick = () => { count = Math.max(1, Math.min(12, count + +b.dataset.d)); ctx.store.set('count', count); reset(); };

  const coin = () => kind === 2;
  function reset() {
    dice = Array.from({ length: count }, () => ({ v: null, kept: false }));
    for (const c of q('.dice-bar').children) c.classList.toggle('on', +c.dataset.k === kind);
    q('.dice-count b').textContent = count + (coin() ? (count === 1 ? ' coin' : ' coins') : count === 1 ? ' die' : ' dice');
    q('.dice-roll').textContent = coin() ? 'Flip' : 'Roll';
    draw(); q('.total').textContent = ''; q('.sum').textContent = '';
  }
  function face(d) {
    if (kind === 6 && d.v) return `<span class="pips">${Array.from({ length: 9 }, (_, i) => `<i class="${PIPS[d.v].includes(i) ? 'p' : ''}"></i>`).join('')}</span>`;
    if (coin()) return `<span class="num" style="font-size:calc(var(--s)*.22)">${d.v == null ? '–' : d.v === 1 ? 'Heads' : 'Tails'}</span>`;
    return `<span class="num">${d.v ?? '–'}</span>${kind === 6 ? '' : `<span class="kind">d${kind}</span>`}`;
  }
  function draw(rolled) {
    const size = Math.max(54, Math.min(120, Math.floor(Math.sqrt((table.clientWidth * table.clientHeight) / Math.max(count, 1)) * .68)));
    table.innerHTML = dice.map((d, i) => `<button class="die${d.kept ? ' kept' : ''}${rolled && !d.kept ? ' roll' : ''}" data-i="${i}" style="--s:${size}px;${coin() ? 'border-radius:50%' : ''}">${face(d)}</button>`).join('');
  }
  table.onclick = e => {
    const el = e.target.closest('.die');
    if (!el) return roll();
    const d = dice[+el.dataset.i]; if (d.v == null) return roll();
    d.kept = !d.kept; draw();
  };
  let rolling = false, spin = 0;
  function roll() {
    if (rolling || dice.every(d => d.kept)) return;
    rolling = true; ctx.buzz(20);
    let n = 0;
    draw(true);
    spin = setInterval(() => {   // flicker through faces, then land
      for (const d of dice) if (!d.kept) d.v = rand(kind);
      [...table.children].forEach((el, i) => { if (!dice[i].kept) el.innerHTML = face(dice[i]); });
      if (++n >= 7) { clearInterval(spin); land(); }
    }, 60);
  }
  function land() {
    for (const d of dice) if (!d.kept) d.v = rand(kind);
    draw();
    const vals = dice.map(d => d.v);
    if (coin()) {
      const h = vals.filter(v => v === 1).length;
      q('.total').textContent = count === 1 ? (h ? 'Heads' : 'Tails') : `${h} heads`;
      q('.sum').textContent = count > 1 ? `${count - h} tails` : '';
      rolls.unshift({ k: 2, v: vals, t: count === 1 ? (h ? 'H' : 'T') : h + 'H' });
    } else {
      const total = vals.reduce((a, b) => a + b, 0);
      q('.total').textContent = total;
      q('.sum').textContent = count > 1 ? vals.join(' + ') : '';
      rolls.unshift({ k: kind, v: vals, t: total });
    }
    rolls = rolls.slice(0, 30); ctx.store.set('rolls', rolls);
    hist(); ctx.buzz([0, 15, 40, 25]); rolling = false;
  }
  function hist() { q('.dice-hist').innerHTML = rolls.map(h => `<span>${h.k === 2 ? h.v.length + '× coin' : h.v.length + 'd' + h.k} <b>${h.t}</b></span>`).join(''); }
  q('.dice-roll').onclick = roll;
  let lastShake = 0;
  const motion = e => {
    const a = e.acceleration; if (!a || a.x == null) return;
    const now = Date.now();
    if (Math.hypot(a.x, a.y, a.z) > 14 && now - lastShake > 900) { lastShake = now; roll(); }
  };
  addEventListener('devicemotion', motion);
  const resize = () => draw();
  addEventListener('resize', resize);
  requestAnimationFrame(() => { reset(); hist(); });
  return () => { removeEventListener('devicemotion', motion); removeEventListener('resize', resize); clearInterval(spin); };
});
