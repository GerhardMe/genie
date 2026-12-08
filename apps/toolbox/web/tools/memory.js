// Memory for two on one screen. Find a pair and you go again.
TB.css('memory', `
  .duo .board { container-type: size; }
  .mm { display: grid; gap: 6px; width: min(100cqw, calc(100cqh * var(--cols) / var(--rows) * .82)); touch-action: manipulation; }
  .mm button { aspect-ratio: 3 / 4; border: 0; border-radius: 10px; padding: 0; perspective: 600px; background: none; }
  .mm .in { position: relative; width: 100%; height: 100%; transition: transform .3s; transform-style: preserve-3d; }
  .mm .up .in { transform: rotateY(180deg); }
  .mm .f, .mm .b { position: absolute; inset: 0; border-radius: 10px; backface-visibility: hidden; display: grid; place-items: center; }
  .mm .b { background: repeating-linear-gradient(45deg, #be185d 0 8px, #db2777 8px 16px); box-shadow: 0 2px 4px rgba(0,0,0,.2); }
  .mm .f { background: var(--card); transform: rotateY(180deg); font-size: min(9cqw, 6cqh); box-shadow: 0 2px 4px rgba(0,0,0,.12); }
  .mm .p1 .f { box-shadow: inset 0 0 0 3px var(--p1); } .mm .p2 .f { box-shadow: inset 0 0 0 3px var(--p2); }
  .mm .done { opacity: .55; }
`);
TB.def('memory', (root, ctx) => {
  const PICS = ['🍎', '🐟', '🌵', '🚲', '⭐', '🎈', '🦊', '🍄', '🌙', '⚓', '🐢', '🍋', '🎸', '🧀', '🐝', '🌈', '🦉', '🍉'];
  const SIZES = { 16: [4, 4], 20: [4, 5], 24: [4, 6], 30: [5, 6], 36: [6, 6] };
  let size = ctx.store.get('size', 20);
  function fresh(first = 1) {
    const pics = PICS.slice().sort(() => Math.random() - .5).slice(0, size / 2), deck = pics.concat(pics);
    for (let i = deck.length - 1; i > 0; i--) { const a = new Uint32Array(1); crypto.getRandomValues(a); const j = a[0] % (i + 1); [deck[i], deck[j]] = [deck[j], deck[i]]; }
    return { deck, owner: Array(deck.length).fill(0), open: [], turn: first, first, score: [0, 0] };
  }
  let S = ctx.store.get('game', null) || fresh();
  if (S.deck.length !== size) S = fresh();
  S.open = [];
  const D = ctx.duo(root);
  const bd = document.createElement('div'); bd.className = 'mm'; D.board.append(bd);
  let lock = false, timer = 0;
  const save = () => ctx.store.set('game', S);
  function draw() {
    const [cols, rows] = SIZES[S.deck.length];
    bd.style.setProperty('--cols', cols); bd.style.setProperty('--rows', rows);
    bd.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
    bd.innerHTML = S.deck.map((p, i) => `<button data-i="${i}" class="${S.owner[i] || S.open.includes(i) ? 'up' : ''} ${S.owner[i] ? 'done p' + S.owner[i] : ''}"><div class="in"><div class="b"></div><div class="f">${p}</div></div></button>`).join('');
    const [a, b] = S.score;
    if (S.owner.every(Boolean)) {
      if (a === b) D.say(`Draw ${a}–${b}`, `Draw ${b}–${a}`, 'draw');
      else D.say(a > b ? `You win! ${a}–${b}` : `They win ${a}–${b}`, b > a ? `You win! ${b}–${a}` : `They win ${b}–${a}`, a > b ? 'win1' : 'win2');
      return;
    }
    D.say(S.turn === 1 ? `Your turn · ${a}–${b} pairs` : `Their turn · ${a}–${b}`, S.turn === 2 ? `Your turn · ${b}–${a} pairs` : `Their turn · ${b}–${a}`, S.turn);
  }
  bd.onclick = e => {
    const b = e.target.closest('button'); if (!b || lock) return;
    const i = +b.dataset.i;
    if (S.owner[i] || S.open.includes(i)) return;
    S.open.push(i); b.classList.add('up'); ctx.buzz(8);
    if (S.open.length < 2) return;
    const [x, y] = S.open;
    if (S.deck[x] === S.deck[y]) {
      S.owner[x] = S.owner[y] = S.turn; S.score[S.turn - 1]++; S.open = [];
      ctx.buzz([0, 20, 40, 20]); ctx.beep(760, .08);
      save(); setTimeout(draw, 350);
    } else {
      lock = true;
      timer = setTimeout(() => { S.open = []; S.turn = 3 - S.turn; lock = false; save(); draw(); }, 1100);
    }
  };
  ctx.actions([
    { icon: TB.ICONS.settings, title: 'Number of cards', onClick: async () => {
      const v = await ctx.ask('Number of cards', Object.keys(SIZES).map(k => ({ label: `${k} cards`, value: +k, on: +k === size })));
      if (v && v !== size) { size = v; ctx.store.set('size', size); S = fresh(); save(); draw(); } } },
    { icon: TB.ICONS.newGame, title: 'New game', onClick: () => { clearTimeout(timer); lock = false; S = fresh(3 - S.first); save(); draw(); } },
  ]);
  draw();
  return () => clearTimeout(timer);
});
