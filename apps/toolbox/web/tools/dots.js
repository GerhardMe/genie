// Dots and boxes for two on one screen. Close a box and you go again.
TB.css('dots', `
  .duo .board { container-type: size; }
  .db { width: min(100cqw, 100cqh); aspect-ratio: 1; touch-action: manipulation; }
  .db svg { width: 100%; height: 100%; display: block; }
`);
TB.def('dots', (root, ctx) => {
  let n = ctx.store.get('size', 4);
  const fresh = (first = 1) => ({ n, h: Array((n + 1) * n).fill(0), v: Array(n * (n + 1)).fill(0), box: Array(n * n).fill(0), turn: first, first, moves: [] });
  let S = ctx.store.get('game', null) || fresh();
  if (S.n !== n) S = fresh();
  const D = ctx.duo(root);
  const wrap = document.createElement('div'); wrap.className = 'db'; D.board.append(wrap);
  const COL = ['', '#2563eb', '#dc2626'], PAD = 0.6;
  const save = () => ctx.store.set('game', S);
  // edge helpers: h[r*n+c] is the top edge of row r between dots c and c+1; v[r*(n+1)+c] the left edge of column c in row r
  const boxEdges = (r, c) => [S.h[r * n + c], S.h[(r + 1) * n + c], S.v[r * (n + 1) + c], S.v[r * (n + 1) + c + 1]];
  function draw() {
    const m = n + 2 * PAD - 1 + 1;
    let s = `<svg viewBox="${-PAD} ${-PAD} ${n + 2 * PAD} ${n + 2 * PAD}">`;
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (S.box[r * n + c]) s += `<rect x="${c + .06}" y="${r + .06}" width=".88" height=".88" rx=".08" fill="${COL[S.box[r * n + c]]}" opacity=".28"/>`;
    const last = S.moves[S.moves.length - 1];
    for (let r = 0; r <= n; r++) for (let c = 0; c < n; c++) { const o = S.h[r * n + c]; s += `<line x1="${c}" y1="${r}" x2="${c + 1}" y2="${r}" stroke="${o ? COL[o] : 'var(--line)'}" stroke-width="${o ? .09 : .04}" stroke-linecap="round" ${last && last[0] === 'h' && last[1] === r * n + c ? 'stroke-dasharray=".18 .06"' : ''}/>`; }
    for (let r = 0; r < n; r++) for (let c = 0; c <= n; c++) { const o = S.v[r * (n + 1) + c]; s += `<line x1="${c}" y1="${r}" x2="${c}" y2="${r + 1}" stroke="${o ? COL[o] : 'var(--line)'}" stroke-width="${o ? .09 : .04}" stroke-linecap="round" ${last && last[0] === 'v' && last[1] === r * (n + 1) + c ? 'stroke-dasharray=".18 .06"' : ''}/>`; }
    for (let r = 0; r <= n; r++) for (let c = 0; c <= n; c++) s += `<circle cx="${c}" cy="${r}" r=".1" fill="var(--ink)"/>`;
    wrap.innerHTML = s + '</svg>';
    const a = S.box.filter(x => x === 1).length, b = S.box.filter(x => x === 2).length;
    if (S.box.every(Boolean)) {
      if (a === b) D.say(`Draw ${a}–${b}`, `Draw ${b}–${a}`, 'draw');
      else D.say(a > b ? `You win! ${a}–${b}` : `Red wins ${a}–${b}`, b > a ? `You win! ${b}–${a}` : `Blue wins ${b}–${a}`, a > b ? 'win1' : 'win2');
      return;
    }
    D.say(S.turn === 1 ? `Your turn · ${a}–${b}` : `Their turn · ${a}–${b}`, S.turn === 2 ? `Your turn · ${b}–${a}` : `Their turn · ${b}–${a}`, S.turn);
  }
  wrap.addEventListener('click', e => {
    const svgEl = wrap.querySelector('svg'); if (!svgEl || S.box.every(Boolean)) return;
    const pt = svgEl.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY;
    const p = pt.matrixTransform(svgEl.getScreenCTM().inverse());
    // nearest free edge to the tap
    let best = null, bd = .42;
    for (let r = 0; r <= n; r++) for (let c = 0; c < n; c++) if (!S.h[r * n + c]) { const d = Math.hypot(Math.max(c - p.x, 0, p.x - c - 1), p.y - r); if (d < bd) { bd = d; best = ['h', r * n + c]; } }
    for (let r = 0; r < n; r++) for (let c = 0; c <= n; c++) if (!S.v[r * (n + 1) + c]) { const d = Math.hypot(p.x - c, Math.max(r - p.y, 0, p.y - r - 1)); if (d < bd) { bd = d; best = ['v', r * (n + 1) + c]; } }
    if (!best) return;
    S[best[0]][best[1]] = S.turn;
    let closed = 0;
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (!S.box[r * n + c] && boxEdges(r, c).every(Boolean)) { S.box[r * n + c] = S.turn; closed++; }
    S.moves.push([best[0], best[1], S.turn, closed]);
    if (!closed) S.turn = 3 - S.turn;
    ctx.buzz(closed ? [0, 20, 40, 20] : 10); ctx.beep(closed ? 700 : 420, .05);
    save(); draw();
  });
  ctx.actions([
    { icon: TB.ICONS.undo, title: 'Undo', onClick: () => {
      const m = S.moves.pop(); if (!m) return;
      S[m[0]][m[1]] = 0; S.turn = m[2];
      if (m[3]) for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (S.box[r * n + c] && !boxEdges(r, c).every(Boolean)) S.box[r * n + c] = 0;
      save(); draw(); } },
    { icon: TB.ICONS.settings, title: 'Board size', onClick: async () => {
      const v = await ctx.ask('Board size', [3, 4, 5, 6, 7].map(k => ({ label: `${k} × ${k} boxes`, value: k, on: k === n })));
      if (v && v !== n) { n = v; ctx.store.set('size', n); S = fresh(); save(); draw(); } } },
    { icon: TB.ICONS.newGame, title: 'New game', onClick: () => { S = fresh(3 - S.first); save(); draw(); } },
  ]);
  draw();
});
