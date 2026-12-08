// Four in a row for two on one screen. Tap a column to drop a disc.
TB.css('four', `
  .duo .board { container-type: size; }
  .fr { width: min(100cqw, 100cqh * 7 / 6); aspect-ratio: 7 / 6; background: #1e40af; border-radius: 14px; padding: 1.4%; display: grid; grid-template: repeat(6, 1fr) / repeat(7, 1fr); gap: 1.4%; box-shadow: 0 6px 18px rgba(0,0,0,.25); touch-action: manipulation; overflow: hidden; }
  .fr .h { border-radius: 50%; background: var(--bg); position: relative; overflow: visible; }
  .fr .disc { position: absolute; inset: 0; border-radius: 50%; box-shadow: inset 0 -4px 0 rgba(0,0,0,.2); }
  .fr .disc.a { background: #facc15; } .fr .disc.b { background: #ef4444; }
  .fr .disc.drop { animation: frdrop var(--t) cubic-bezier(.5,0,1,1); }
  @keyframes frdrop { from { transform: translateY(var(--from)); } to { transform: none; } }
  .fr .win .disc { box-shadow: 0 0 0 4px #fff inset, 0 0 12px #fff; }
`);
TB.def('four', (root, ctx) => {
  const R = 6, C = 7;
  const fresh = first => ({ g: Array(R * C).fill(0), turn: first, first, moves: [] });
  let S = ctx.store.get('game', null) || fresh(1), wins = ctx.store.get('wins', [0, 0]);
  const D = ctx.duo(root);
  const bd = document.createElement('div'); bd.className = 'fr'; D.board.append(bd);
  bd.innerHTML = Array.from({ length: R * C }, (_, i) => `<div class="h" data-c="${i % C}"></div>`).join('');
  const holes = [...bd.children];
  const save = () => { ctx.store.set('game', S); ctx.store.set('wins', wins); };
  function line(g) {
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
      const p = g[r * C + c]; if (!p) continue;
      for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
        const cells = [0, 1, 2, 3].map(k => [r + dr * k, c + dc * k]);
        if (cells.every(([rr, cc]) => rr >= 0 && rr < R && cc >= 0 && cc < C && g[rr * C + cc] === p)) return { p, cells: cells.map(([rr, cc]) => rr * C + cc) };
      }
    }
    return null;
  }
  function draw(dropped = -1) {
    const w = line(S.g), full = S.g.every(Boolean);
    holes.forEach((h, i) => {
      const p = S.g[i];
      h.className = 'h' + (w && w.cells.includes(i) ? ' win' : '');
      h.innerHTML = p ? `<div class="disc ${p === 1 ? 'a' : 'b'}${i === dropped ? ' drop' : ''}" style="--from:${-(Math.floor(i / C) + 1) * 108}%;--t:${.12 + Math.floor(i / C) * .05}s"></div>` : '';
    });
    const tally = ` (${wins[0]}–${wins[1]})`;
    if (w) D.say(w.p === 1 ? 'You win!' + tally : 'Red wins', w.p === 2 ? 'You win!' + tally : 'Yellow wins', w.p === 1 ? 'win1' : 'win2', '#ca8a04', '#dc2626');
    else if (full) D.say('Draw', 'Draw', 'draw');
    else D.say(S.turn === 1 ? 'Your turn · yellow' : 'Their turn', S.turn === 2 ? 'Your turn · red' : 'Their turn', S.turn, '#ca8a04', '#dc2626');
  }
  bd.onclick = e => {
    const h = e.target.closest('.h'); if (!h || line(S.g) || S.g.every(Boolean)) return;
    const c = +h.dataset.c;
    for (let r = R - 1; r >= 0; r--) if (!S.g[r * C + c]) {
      S.g[r * C + c] = S.turn; S.moves.push(r * C + c); S.turn = 3 - S.turn;
      ctx.buzz(15); ctx.beep(380 + r * 40, .05);
      const w = line(S.g); if (w) { wins[w.p - 1]++; ctx.buzz([0, 60, 60, 120]); }
      save(); draw(r * C + c); return;
    }
  };
  ctx.actions([
    { icon: TB.ICONS.undo, title: 'Undo', onClick: () => { const i = S.moves.pop(); if (i == null) return; const w = line(S.g); if (w) wins[w.p - 1]--; S.g[i] = 0; S.turn = 3 - S.turn; save(); draw(); } },
    { icon: TB.ICONS.newGame, title: 'New game', onClick: () => { S = fresh(3 - S.first); save(); draw(); } },
  ]);
  draw();
});
