// Reversi for two on one screen. Black (bottom) starts; a player with no move passes.
TB.css('reversi', `
  .duo .board { container-type: size; }
  .rv { width: min(100cqw, 100cqh); aspect-ratio: 1; display: grid; grid-template: repeat(8, 1fr) / repeat(8, 1fr); gap: 2px; padding: 2px; background: #14532d; border-radius: 2px; box-shadow: 0 4px 18px rgba(0,0,0,.2); touch-action: manipulation; }
  .rv .c { background: #15803d; display: grid; place-items: center; position: relative; }
  .rv .s { width: 82%; height: 82%; border-radius: 50%; box-shadow: 0 2px 3px rgba(0,0,0,.35); transition: background .25s; }
  .rv .b { background: #111; } .rv .w { background: #f5f5f4; }
  .rv .hint::after { content: ''; width: 26%; height: 26%; border-radius: 50%; background: rgba(0,0,0,.25); }
  .rv .last .s { box-shadow: 0 0 0 3px #facc15, 0 2px 3px rgba(0,0,0,.35); }
`);
TB.def('reversi', (root, ctx) => {
  const DIRS = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];
  const fresh = () => { const g = Array(64).fill(0); g[27] = g[36] = 2; g[28] = g[35] = 1; return { g, turn: 1, last: -1 }; };   // 1 black (bottom), 2 white (top)
  let stack = ctx.store.get('game', null) || [fresh()];
  const D = ctx.duo(root);
  const bd = document.createElement('div'); bd.className = 'rv'; D.board.append(bd);
  bd.innerHTML = Array.from({ length: 64 }, (_, i) => `<div class="c" data-i="${i}"></div>`).join('');
  const cells = [...bd.children], save = () => ctx.store.set('game', stack.slice(-130));
  function flips(g, i, p) {
    if (g[i]) return [];
    const r = i >> 3, c = i & 7, out = [];
    for (const [dr, dc] of DIRS) {
      const run = []; let rr = r + dr, cc = c + dc;
      while (rr >= 0 && rr < 8 && cc >= 0 && cc < 8 && g[rr * 8 + cc] === 3 - p) { run.push(rr * 8 + cc); rr += dr; cc += dc; }
      if (run.length && rr >= 0 && rr < 8 && cc >= 0 && cc < 8 && g[rr * 8 + cc] === p) out.push(...run);
    }
    return out;
  }
  const options = (g, p) => g.map((_, i) => i).filter(i => flips(g, i, p).length);
  function draw() {
    const s = stack[stack.length - 1], opts = options(s.g, s.turn);
    cells.forEach((el, i) => {
      el.className = 'c' + (opts.includes(i) ? ' hint' : '') + (i === s.last ? ' last' : '');
      el.innerHTML = s.g[i] ? `<div class="s ${s.g[i] === 1 ? 'b' : 'w'}"></div>` : '';
    });
    const nb = s.g.filter(x => x === 1).length, nw = s.g.filter(x => x === 2).length;
    if (!opts.length && !options(s.g, 3 - s.turn).length) {
      const t = `${nb}–${nw}`;
      if (nb === nw) D.say('Draw ' + t, 'Draw ' + t, 'draw');
      else D.say(nb > nw ? `You win! ${t}` : `White wins ${t}`, nw > nb ? `You win! ${nw}–${nb}` : `Black wins ${nw}–${nb}`, nb > nw ? 'win1' : 'win2', '#111', '#d6d3d1');
      return;
    }
    D.say(s.turn === 1 ? `Your turn · black ${nb}–${nw}` : `Their turn · ${nb}–${nw}`, s.turn === 2 ? `Your turn · white ${nw}–${nb}` : `Their turn · ${nw}–${nb}`, s.turn, '#111', '#78716c');
  }
  bd.onclick = e => {
    const el = e.target.closest('.c'); if (!el) return;
    const s = stack[stack.length - 1], i = +el.dataset.i, f = flips(s.g, i, s.turn);
    if (!f.length) return;
    const g = s.g.slice(); g[i] = s.turn; for (const k of f) g[k] = s.turn;
    let turn = 3 - s.turn;
    if (!options(g, turn).length && options(g, s.turn).length) turn = s.turn;   // the other player must pass
    stack.push({ g, turn, last: i }); ctx.buzz(12); ctx.beep(500, .04);
    save(); draw();
  };
  ctx.actions([
    { icon: TB.ICONS.undo, title: 'Undo', onClick: () => { if (stack.length > 1) { stack.pop(); save(); draw(); } } },
    { icon: TB.ICONS.newGame, title: 'New game', onClick: async () => { if (stack.length === 1 || await ctx.ask('Start a new game?', [{ label: 'New game', value: 1 }, { label: 'Keep playing', value: 0 }])) { stack = [fresh()]; save(); draw(); } } },
  ]);
  draw();
});
