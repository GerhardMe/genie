// Tic-tac-toe for two on one screen. The starter swaps every game.
TB.css('ttt', `
  .duo .board { container-type: size; }
  .tt { width: min(88cqw, 88cqh); aspect-ratio: 1; display: grid; grid-template: repeat(3, 1fr) / repeat(3, 1fr); gap: 8px; touch-action: manipulation; }
  .tt button { border: 0; border-radius: 18px; background: var(--card); display: grid; place-items: center; padding: 0; }
  .tt button.win { background: #fde68a; }
  @media (prefers-color-scheme: dark) { .tt button.win { background: #78590f; } }
  .tt svg { width: 62%; height: 62%; }
  .tt .x { color: var(--p1); } .tt .o { color: var(--p2); }
  .tt svg.pop { animation: ttpop .18s ease-out; }
  @keyframes ttpop { from { transform: scale(.4); opacity: 0; } }
`);
TB.def('ttt', (root, ctx) => {
  const X = '<svg class="x" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round"><path d="M5 5l14 14M19 5L5 19"/></svg>';
  const O = '<svg class="o" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2"><circle cx="12" cy="12" r="7.5"/></svg>';
  const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
  const fresh = first => ({ g: Array(9).fill(0), turn: first, first, moves: [] });
  let S = ctx.store.get('game', null) || fresh(1), wins = ctx.store.get('wins', [0, 0]);
  const D = ctx.duo(root);
  const bd = document.createElement('div'); bd.className = 'tt'; D.board.append(bd);
  bd.innerHTML = Array.from({ length: 9 }, (_, i) => `<button data-i="${i}"></button>`).join('');
  const save = () => { ctx.store.set('game', S); ctx.store.set('wins', wins); };
  const winner = g => LINES.find(l => g[l[0]] && l.every(i => g[i] === g[l[0]]));
  function draw(fresh = -1) {
    const w = winner(S.g), full = S.g.every(Boolean);
    [...bd.children].forEach((b, i) => {
      b.className = w && w.includes(i) ? 'win' : '';
      b.innerHTML = S.g[i] === 1 ? X : S.g[i] === 2 ? O : '';
      if (i === fresh && b.firstChild) b.firstChild.classList.add('pop');
    });
    const tally = ` (${wins[0]}–${wins[1]})`;
    if (w) { const p = S.g[w[0]]; D.say(p === 1 ? 'You win!' + tally : 'O wins', p === 2 ? 'You win!' + tally : 'X wins', p === 1 ? 'win1' : 'win2'); }
    else if (full) D.say('Draw · tap New game', 'Draw', 'draw');
    else D.say(S.turn === 1 ? 'Your turn · X' : 'Their turn', S.turn === 2 ? 'Your turn · O' : 'Their turn', S.turn);
  }
  bd.onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    const i = +b.dataset.i;
    if (winner(S.g) || S.g.every(Boolean)) { S = fresh(3 - S.first); save(); draw(); return; }   // tap after a game: next game
    if (S.g[i]) return;
    S.g[i] = S.turn; S.moves.push(i); S.turn = 3 - S.turn; ctx.buzz(12);
    const w = winner(S.g); if (w) { wins[S.g[w[0]] - 1]++; ctx.buzz([0, 60, 60, 120]); }
    save(); draw(i);
  };
  ctx.actions([
    { icon: TB.ICONS.undo, title: 'Undo', onClick: () => { const i = S.moves.pop(); if (i == null) return; const w = winner(S.g); if (w) wins[S.g[w[0]] - 1]--; S.g[i] = 0; S.turn = 3 - S.turn; save(); draw(); } },
    { icon: TB.ICONS.newGame, title: 'New game', onClick: () => { S = fresh(3 - S.first); save(); draw(); } },
  ]);
  draw();
});
