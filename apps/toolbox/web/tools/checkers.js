// Checkers for two on one screen. English rules, or continental (men capture backwards, flying kings).
// Captures are compulsory and a capturing piece must keep jumping while it can.
TB.css('checkers', `
  .duo .board { container-type: size; }
  .ckb { width: min(100cqw, 100cqh); aspect-ratio: 1; display: grid; grid-template: repeat(8, 1fr) / repeat(8, 1fr); border-radius: 2px; overflow: hidden; box-shadow: 0 4px 18px rgba(0,0,0,.18); touch-action: manipulation; }
  .ckb .sq { position: relative; display: grid; place-items: center; }
  .ckb .l { background: #f0d9b5; } .ckb .d { background: #b58863; }
  .ckb .d.last { background: #c9a25b; }
  .ckb .man { width: 78%; height: 78%; border-radius: 50%; display: grid; place-items: center; box-shadow: inset 0 -4px 0 rgba(0,0,0,.25), 0 2px 4px rgba(0,0,0,.35); }
  .ckb .p1 { background: #f8f4ec; color: #8a6d3b; } .ckb .p2 { background: #2b2b2b; color: #e7c46a; }
  .ckb .man svg { width: 60%; height: 60%; }
  .ckb .sel .man { outline: 4px solid #22c55e; outline-offset: 2px; }
  .ckb .must .man { outline: 3px dashed #22c55e; outline-offset: 2px; }
  .ckb .dot::after { content: ''; position: absolute; width: 32%; height: 32%; border-radius: 50%; background: rgba(34,197,94,.75); }
  .ckb .gone .man { opacity: .35; }
`);
TB.def('checkers', (root, ctx) => {
  const CROWN = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5z"/></svg>';
  let rules = ctx.store.get('rules', 'english');   // english | continental
  const inb = (r, c) => r >= 0 && r < 8 && c >= 0 && c < 8;
  function start(first = 1) {
    const b = Array(64).fill(null);
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) if ((r + c) % 2) { if (r < 3) b[r * 8 + c] = { p: 2, k: false }; if (r > 4) b[r * 8 + c] = { p: 1, k: false }; }
    return { b, turn: first, last: null, first };
  }
  const fwd = p => p === 1 ? -1 : 1;
  // every legal move as { path: [from, ...landings], caps: [...] }
  function moves(s) {
    const b = s.b, me = s.turn, caps = [], steps = [], cont = rules === 'continental';
    for (let sq = 0; sq < 64; sq++) {
      const pc = b[sq]; if (!pc || pc.p !== me) continue;
      const r = sq >> 3, c = sq & 7;
      const dirs = pc.k ? [[-1, -1], [-1, 1], [1, -1], [1, 1]] : [[fwd(me), -1], [fwd(me), 1]];
      // plain moves
      for (const [dr, dc] of dirs) {
        let rr = r + dr, cc = c + dc;
        while (inb(rr, cc) && !b[rr * 8 + cc]) { steps.push({ path: [sq, rr * 8 + cc], caps: [] }); if (!(pc.k && cont)) break; rr += dr; cc += dc; }
      }
      // captures (depth first; captured pieces stay on the board until the move ends)
      const jumpDirs = pc.k || cont ? [[-1, -1], [-1, 1], [1, -1], [1, 1]] : [[fwd(me), -1], [fwd(me), 1]];
      (function dfs(at, path, taken) {
        const ar = at >> 3, ac = at & 7; let more = false;
        for (const [dr, dc] of jumpDirs) {
          let rr = ar + dr, cc = ac + dc;
          if (pc.k && cont) while (inb(rr, cc) && (!b[rr * 8 + cc] || rr * 8 + cc === sq)) { rr += dr; cc += dc; }
          if (!inb(rr, cc)) continue;
          const mid = rr * 8 + cc, v = b[mid];
          if (!v || v.p === me || taken.includes(mid)) continue;
          let lr = rr + dr, lc = cc + dc;
          while (inb(lr, lc) && (!b[lr * 8 + lc] || lr * 8 + lc === sq)) {
            more = true; dfs(lr * 8 + lc, path.concat(lr * 8 + lc), taken.concat(mid));
            if (!(pc.k && cont)) break; lr += dr; lc += dc;
          }
        }
        if (!more && taken.length) caps.push({ path, caps: taken });
      })(sq, [sq], []);
    }
    return caps.length ? caps : steps;
  }
  function apply(s, m) {
    const b = s.b.map(x => x && { ...x }), pc = b[m.path[0]], to = m.path[m.path.length - 1];
    b[m.path[0]] = null; for (const c of m.caps) b[c] = null; b[to] = pc;
    if (!pc.k && (to >> 3) === (pc.p === 1 ? 0 : 7)) pc.k = true;
    return { b, turn: 3 - s.turn, last: m.path, first: s.first };
  }

  let stack = ctx.store.get('game', null) || [start()], wins = ctx.store.get('wins', [0, 0]);
  let sel = -1, prefix = [];
  const D = ctx.duo(root);
  const bd = document.createElement('div'); bd.className = 'ckb'; D.board.append(bd);
  bd.innerHTML = Array.from({ length: 64 }, (_, i) => `<div class="sq ${((i >> 3) + (i & 7)) % 2 ? 'd' : 'l'}" data-i="${i}"></div>`).join('');
  const cells = [...bd.children], save = () => { ctx.store.set('game', stack.slice(-200)); ctx.store.set('wins', wins); };
  function draw() {
    const s = stack[stack.length - 1], ms = moves(s), forced = ms.length && ms[0].caps.length;
    const cand = sel >= 0 ? ms.filter(m => prefix.every((p, k) => m.path[k] === p)) : [];
    const next = new Set(cand.map(m => m.path[prefix.length]).filter(x => x != null));
    const gone = new Set(cand.length === 1 ? [] : []);
    cells.forEach((el, i) => {
      const pc = s.b[i];
      el.className = 'sq ' + (((i >> 3) + (i & 7)) % 2 ? 'd' : 'l') + (s.last && s.last.includes(i) ? ' last' : '') + (i === (prefix.length ? prefix[prefix.length - 1] : sel) ? ' sel' : '') + (next.has(i) ? ' dot' : '') + (forced && sel < 0 && ms.some(m => m.path[0] === i) ? ' must' : '') + (gone.has(i) ? ' gone' : '');
      el.innerHTML = pc && !(prefix.length > 1 && i === prefix[0]) ? `<div class="man p${pc.p}">${pc.k ? CROWN : ''}</div>` : (prefix.length > 1 && i === prefix[prefix.length - 1] ? `<div class="man p${s.b[prefix[0]].p}">${s.b[prefix[0]].k ? CROWN : ''}</div>` : '');
    });
    const left = p => s.b.filter(x => x && x.p === p).length;
    const tally = `  (${wins[0]}–${wins[1]})`;
    if (!ms.length) {
      const w = 3 - s.turn;
      D.say(w === 1 ? 'You win!' + tally : 'Top player wins', w === 2 ? 'You win!' + tally : 'Bottom player wins', w === 1 ? 'win1' : 'win2', '#8a6d3b', '#2b2b2b');
      return;
    }
    const note = forced ? ' · you must capture' : '';
    D.say(s.turn === 1 ? `Your move${note}` : `Their move · ${left(1)} vs ${left(2)}`, s.turn === 2 ? `Your move${note}` : `Their move · ${left(2)} vs ${left(1)}`, s.turn, '#8a6d3b', '#2b2b2b');
  }
  bd.onclick = e => {
    const el = e.target.closest('.sq'); if (!el) return;
    const i = +el.dataset.i, s = stack[stack.length - 1], ms = moves(s);
    if (!ms.length) return;
    if (sel >= 0) {
      const cand = ms.filter(m => prefix.every((p, k) => m.path[k] === p) && m.path[prefix.length] === i);
      if (cand.length) {
        prefix = prefix.concat(i);
        const done = cand.find(m => m.path.length === prefix.length);
        if (done) {
          const n = apply(s, done); stack.push(n); sel = -1; prefix = [];
          ctx.beep(done.caps.length ? 300 : 440, .05); ctx.buzz(done.caps.length ? 30 : 12);
          if (!moves(n).length) { wins[3 - n.turn - 1]++; ctx.buzz([0, 60, 60, 120]); }
          save();
        }
        draw(); return;
      }
    }
    if (s.b[i] && s.b[i].p === s.turn && ms.some(m => m.path[0] === i)) { sel = i; prefix = [i]; }
    else { sel = -1; prefix = []; }
    draw();
  };
  ctx.actions([
    { icon: TB.ICONS.undo, title: 'Undo', onClick: () => { if (prefix.length > 1) { prefix = [sel]; draw(); return; } if (stack.length > 1) { stack.pop(); sel = -1; prefix = []; save(); draw(); } } },
    { icon: TB.ICONS.settings, title: 'Rules', onClick: async () => {
      const v = await ctx.ask('Rules', [
        { label: 'English', sub: 'Men move and capture forwards. Kings move one square.', value: 'english', on: rules === 'english' },
        { label: 'Continental', sub: 'Men also capture backwards. Kings fly along diagonals.', value: 'continental', on: rules === 'continental' },
      ]);
      if (v && v !== rules) { rules = v; ctx.store.set('rules', rules); stack = [start()]; sel = -1; prefix = []; save(); draw(); } } },
    { icon: TB.ICONS.newGame, title: 'New game', onClick: async () => {
      if (stack.length === 1 || await ctx.ask('Start a new game?', [{ label: 'New game', value: 1 }, { label: 'Keep playing', value: 0 }])) { stack = [start(3 - stack[0].first)]; sel = -1; prefix = []; save(); draw(); } } },
  ]);
  TB.checkersRules = { start, moves, apply, setRules: r => rules = r };
  draw();
});
