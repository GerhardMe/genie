// Chess for two on one screen. Full rules: castling, en passant, promotion, check, mate,
// stalemate, and draws by insufficient material, the 50-move rule and threefold repetition.
TB.css('chess', `
  .duo .board { container-type: size; }
  .cb { width: min(100cqw, 100cqh); aspect-ratio: 1; display: grid; grid-template: repeat(8, 1fr) / repeat(8, 1fr); border-radius: 2px; overflow: hidden; box-shadow: 0 4px 18px rgba(0,0,0,.18); transition: transform .45s ease; touch-action: manipulation; }
  .cb .sq { position: relative; display: grid; place-items: center; }
  .cb .l { background: #eeeed2; } .cb .d { background: #769656; }
  .cb .last.l { background: #f6f68a; } .cb .last.d { background: #bbcb44; }
  .cb .sel { box-shadow: inset 0 0 0 4px rgba(20,85,30,.7); }
  .cb .chk { background: radial-gradient(circle, #ff3b3b 0%, rgba(255,59,59,.6) 40%, transparent 72%) !important; }
  .cb img { width: 92%; height: 92%; pointer-events: none; transition: transform .45s; }
  .cb img.flip, .cb.turned img { transform: rotate(180deg); }
  .cb.turned img.flip { transform: none; }
  .cb.turned { transform: rotate(180deg); }
  .cb .dot::after { content: ''; position: absolute; width: 30%; height: 30%; border-radius: 50%; background: rgba(0,0,0,.22); }
  .cb .ring::after { content: ''; position: absolute; inset: 4%; border-radius: 50%; border: 5px solid rgba(0,0,0,.22); }
  .cb .coord { position: absolute; font-size: 9px; font-weight: 700; opacity: .7; pointer-events: none; }
  .cb .l .coord { color: #769656; } .cb .d .coord { color: #eeeed2; }
  .cb .coord.f { right: 3px; bottom: 1px; } .cb .coord.r { left: 3px; top: 1px; }
  .duo.pass .stat.top { visibility: hidden; }
`);
TB.def('chess', (root, ctx) => {
  // ---------------------------------------------------------------- rules
  const KN = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]];
  const DI = [[-1, -1], [-1, 1], [1, -1], [1, 1]], OR = [[-1, 0], [1, 0], [0, -1], [0, 1]], ALL = DI.concat(OR);
  const inb = (r, c) => r >= 0 && r < 8 && c >= 0 && c < 8;
  const opp = c => c === 'w' ? 'b' : 'w';
  function start() {
    const b = Array(64).fill(null), back = 'RNBQKBNR';
    for (let c = 0; c < 8; c++) { b[c] = 'b' + back[c]; b[8 + c] = 'bP'; b[48 + c] = 'wP'; b[56 + c] = 'w' + back[c]; }
    return { b, turn: 'w', cr: 'KQkq', ep: -1, half: 0, last: null };
  }
  function attacked(b, sq, by) {
    const r = sq >> 3, c = sq & 7, pr = by === 'w' ? r + 1 : r - 1;
    for (const dc of [-1, 1]) if (inb(pr, c + dc) && b[pr * 8 + c + dc] === by + 'P') return true;
    for (const [dr, dc] of KN) if (inb(r + dr, c + dc) && b[(r + dr) * 8 + c + dc] === by + 'N') return true;
    for (const [dr, dc] of ALL) if (inb(r + dr, c + dc) && b[(r + dr) * 8 + c + dc] === by + 'K') return true;
    for (const [dirs, kinds] of [[DI, 'BQ'], [OR, 'RQ']]) for (const [dr, dc] of dirs) {
      let rr = r + dr, cc = c + dc;
      while (inb(rr, cc)) { const p = b[rr * 8 + cc]; if (p) { if (p[0] === by && kinds.includes(p[1])) return true; break; } rr += dr; cc += dc; }
    }
    return false;
  }
  function pseudo(s) {
    const b = s.b, me = s.turn, them = opp(me), out = [];
    const add = (from, to, x = {}) => out.push({ from, to, ...x });
    for (let sq = 0; sq < 64; sq++) {
      const p = b[sq]; if (!p || p[0] !== me) continue;
      const r = sq >> 3, c = sq & 7, t = p[1];
      if (t === 'P') {
        const dir = me === 'w' ? -1 : 1, first = me === 'w' ? 6 : 1, lastRank = me === 'w' ? 0 : 7, one = r + dir;
        if (inb(one, c) && !b[one * 8 + c]) {
          add(sq, one * 8 + c, { promo: one === lastRank });
          if (r === first && !b[(r + 2 * dir) * 8 + c]) add(sq, (r + 2 * dir) * 8 + c, { double: true });
        }
        for (const dc of [-1, 1]) {
          if (!inb(one, c + dc)) continue;
          const to = one * 8 + c + dc;
          if (b[to] && b[to][0] === them) add(sq, to, { promo: one === lastRank });
          else if (to === s.ep) add(sq, to, { ep: true });
        }
      } else if (t === 'N' || t === 'K') {
        for (const [dr, dc] of t === 'N' ? KN : ALL) {
          if (!inb(r + dr, c + dc)) continue;
          const to = (r + dr) * 8 + c + dc;
          if (!b[to] || b[to][0] === them) add(sq, to);
        }
      } else {
        for (const [dr, dc] of t === 'B' ? DI : t === 'R' ? OR : ALL) {
          let rr = r + dr, cc = c + dc;
          while (inb(rr, cc)) { const to = rr * 8 + cc; if (b[to]) { if (b[to][0] === them) add(sq, to); break; } add(sq, to); rr += dr; cc += dc; }
        }
      }
    }
    // castling: king and rook unmoved, squares between empty, king not in, through or into check
    const home = me === 'w' ? 60 : 4, K = me === 'w' ? 'K' : 'k', Q = me === 'w' ? 'Q' : 'q';
    if (b[home] === me + 'K' && !attacked(b, home, them)) {
      if (s.cr.includes(K) && b[home + 3] === me + 'R' && !b[home + 1] && !b[home + 2] && !attacked(b, home + 1, them) && !attacked(b, home + 2, them)) add(home, home + 2, { castle: 'K' });
      if (s.cr.includes(Q) && b[home - 4] === me + 'R' && !b[home - 1] && !b[home - 2] && !b[home - 3] && !attacked(b, home - 1, them) && !attacked(b, home - 2, them)) add(home, home - 2, { castle: 'Q' });
    }
    return out;
  }
  function make(s, m, promoTo = 'Q') {
    const b = s.b.slice(), p = b[m.from], cap = b[m.to] || (m.ep ? opp(s.turn) + 'P' : null);
    b[m.to] = m.promo ? p[0] + promoTo : p; b[m.from] = null;
    if (m.ep) b[(m.from >> 3) * 8 + (m.to & 7)] = null;
    if (m.castle) { const rk = m.castle === 'K' ? [m.from + 3, m.from + 1] : [m.from - 4, m.from - 1]; b[rk[1]] = b[rk[0]]; b[rk[0]] = null; }
    let cr = s.cr;
    if (p[1] === 'K') cr = cr.replace(s.turn === 'w' ? /[KQ]/g : /[kq]/g, '');
    for (const [sq, f] of [[63, 'K'], [56, 'Q'], [7, 'k'], [0, 'q']]) if (m.from === sq || m.to === sq) cr = cr.replace(f, '');
    const n = { b, turn: opp(s.turn), cr, ep: m.double ? (m.from + m.to) / 2 : -1, half: p[1] === 'P' || cap ? 0 : s.half + 1, last: [m.from, m.to], cap };
    return n;
  }
  const kingSq = (b, c) => b.indexOf(c + 'K');
  const legal = s => pseudo(s).filter(m => { const n = make(s, m); return !attacked(n.b, kingSq(n.b, s.turn), n.turn); });
  function key(s) { return s.b.map(x => x || '.').join('') + s.turn + s.cr + (s.ep >= 0 ? s.ep : ''); }
  function verdict(s, reps = 1) {
    const moves = legal(s), check = attacked(s.b, kingSq(s.b, s.turn), opp(s.turn));
    if (!moves.length) return check ? { end: 'mate', winner: opp(s.turn), check } : { end: 'stalemate' };
    const rest = s.b.filter(p => p && p[1] !== 'K');
    if (!rest.length || (rest.length === 1 && 'BN'.includes(rest[0][1]))) return { end: 'material' };
    if (s.half >= 100) return { end: 'fifty' };
    if (reps >= 3) return { end: 'repetition' };
    return { check, moves };
  }

  // ---------------------------------------------------------------- screen
  let mode = ctx.store.get('mode', 'face');   // face | pass | fixed
  let stack = ctx.store.get('game', null);
  if (!Array.isArray(stack) || !stack.length) stack = [start()];
  let sel = -1, targets = [], busy = false;
  const D = ctx.duo(root);
  const cb = document.createElement('div'); cb.className = 'cb'; D.board.append(cb);
  cb.innerHTML = Array.from({ length: 64 }, (_, i) => `<div class="sq ${((i >> 3) + (i & 7)) % 2 ? 'd' : 'l'}" data-i="${i}"></div>`).join('');
  const cells = [...cb.children];
  const save = () => ctx.store.set('game', stack.slice(-300));
  const NAMES = { w: 'White', b: 'Black' };
  const repsOf = s => { const k = key(s); return stack.filter(x => key(x) === k).length; };
  function draw() {
    const s = stack[stack.length - 1], v = verdict(s, repsOf(s));
    const turned = mode === 'pass' && s.turn === 'b';
    cb.classList.toggle('turned', turned);
    root.firstChild.classList.toggle('pass', mode === 'pass');
    const ck = v.check ? kingSq(s.b, s.turn) : -1;
    cells.forEach((el, i) => {
      const p = s.b[i];
      el.className = 'sq ' + (((i >> 3) + (i & 7)) % 2 ? 'd' : 'l') + (s.last && s.last.includes(i) ? ' last' : '') + (i === sel ? ' sel' : '') + (i === ck ? ' chk' : '') + (targets.some(m => m.to === i) ? (p || targets.some(m => m.to === i && m.ep) ? ' ring' : ' dot') : '');
      const showF = (turned ? (i >> 3) === 0 : (i >> 3) === 7), showR = (turned ? (i & 7) === 7 : (i & 7) === 0);
      const coords = mode === 'face' ? '' : (showF ? `<span class="coord f">${'abcdefgh'[i & 7]}</span>` : '') + (showR ? `<span class="coord r">${8 - (i >> 3)}</span>` : '');
      el.innerHTML = (p ? `<img src="pieces/${p}.svg" alt="" class="${mode === 'face' && p[0] === 'b' ? 'flip' : ''}">` : '') + coords;
    });
    // status lines: bottom is White's side, top is Black's
    if (v.end) {
      const why = { mate: 'Checkmate', stalemate: 'Stalemate: a draw', material: 'Draw: not enough pieces to mate', fifty: 'Draw: 50 moves without a capture or pawn move', repetition: 'Draw: the same position three times' }[v.end];
      if (v.end === 'mate') { const w = NAMES[v.winner] + ' wins'; D.say(`${why}! ${w}`, `${why}! ${w}`, v.winner === 'w' ? 'win1' : 'win2', '#f0f0f0', '#222'); }
      else D.say(why, why, 'draw');
      return;
    }
    const chk = v.check ? ' · Check!' : '';
    if (mode === 'pass') D.say(NAMES[s.turn] + ' to move' + chk, '', s.turn === 'w' ? 1 : 0);
    else D.say(s.turn === 'w' ? 'Your move' + chk : 'Black to move', s.turn === 'b' ? 'Your move' + chk : 'White to move', s.turn === 'w' ? 1 : 2, '#4b5563', '#111827');
  }
  cb.addEventListener('click', async e => {
    const el = e.target.closest('.sq'); if (!el || busy) return;
    const i = +el.dataset.i, s = stack[stack.length - 1], v = verdict(s, repsOf(s));
    if (v.end) return;
    const m = targets.find(t => t.to === i);
    if (sel >= 0 && m) {
      let promo = 'Q';
      if (m.promo) {
        busy = true;
        promo = await ctx.ask('Promote the pawn to', [['Queen', 'Q'], ['Rook', 'R'], ['Bishop', 'B'], ['Knight', 'N']].map(([label, value]) => ({ label, value })));
        busy = false;
        if (!promo) { sel = -1; targets = []; draw(); return; }
      }
      const n = make(s, m, promo);
      stack.push(n); sel = -1; targets = [];
      ctx.beep(n.cap ? 300 : 440, .05); ctx.buzz(n.cap ? 30 : 12);
      const nv = verdict(n, repsOf(n)); if (nv.check || nv.end) ctx.buzz([0, 40, 60, 40]);
      save(); draw(); return;
    }
    if (s.b[i] && s.b[i][0] === s.turn && i !== sel) { sel = i; targets = v.moves.filter(t => t.from === i); }
    else { sel = -1; targets = []; }
    draw();
  });
  ctx.actions([
    { icon: TB.ICONS.undo, title: 'Undo', onClick: () => { if (stack.length > 1) { stack.pop(); sel = -1; targets = []; save(); draw(); } } },
    { icon: TB.ICONS.settings, title: 'How you sit', onClick: async () => {
      const v = await ctx.ask('How are you sitting?', [
        { label: 'Face to face', sub: 'Phone flat between you. Black’s pieces face the top player.', value: 'face', on: mode === 'face' },
        { label: 'Pass the phone', sub: 'The board turns around after every move.', value: 'pass', on: mode === 'pass' },
        { label: 'Side by side', sub: 'White at the bottom, nothing turns.', value: 'fixed', on: mode === 'fixed' },
      ]);
      if (v) { mode = v; ctx.store.set('mode', mode); draw(); } } },
    { icon: TB.ICONS.newGame, title: 'New game', onClick: async () => {
      if (stack.length === 1 || await ctx.ask('Start a new game?', [{ label: 'New game', value: 1 }, { label: 'Keep playing', value: 0 }])) { stack = [start()]; sel = -1; targets = []; save(); draw(); } } },
  ]);
  // let tests reach the rules (and a future computer opponent)
  TB.chessRules = { start, legal, make, verdict, key };
  draw();
});
