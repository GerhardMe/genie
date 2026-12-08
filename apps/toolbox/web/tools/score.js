// Score counter: players with big +/- buttons, quick amounts, and a log you can undo.
TB.css('score', `
  .sc { flex: 1; overflow-y: auto; padding: 4px 12px 16px; display: flex; flex-direction: column; gap: 10px; }
  .sc-p { background: var(--card); border-radius: 18px; padding: 10px 12px 12px; border-left: 6px solid var(--c); }
  .sc-top { display: flex; align-items: center; gap: 8px; }
  .sc-name { flex: 1; border: 0; background: none; font: inherit; font-weight: 700; font-size: 17px; color: var(--ink); padding: 6px 0; outline: none; min-width: 0; }
  .sc-del { border: 0; background: none; color: var(--muted); width: 40px; height: 40px; border-radius: 10px; font-size: 20px; }
  .sc-row { display: flex; align-items: center; gap: 8px; margin-top: 4px; }
  .sc-row .pm { width: 64px; height: 64px; border-radius: 16px; border: 0; background: var(--bg); font-size: 30px; font-weight: 700; }
  .sc-row .pm:active { background: var(--c); color: #fff; }
  .sc-pts { flex: 1; text-align: center; font-size: 46px; font-weight: 800; font-variant-numeric: tabular-nums; line-height: 1; }
  .sc-pts.lead { color: var(--c); }
  .sc-quick { display: flex; gap: 6px; margin-top: 8px; }
  .sc-quick button { flex: 1; height: 38px; border: 1px solid var(--line); background: var(--bg); border-radius: 10px; font-weight: 600; font-size: 14px; }
  .sc-add { height: 52px; border: 2px dashed var(--line); background: none; border-radius: 16px; color: var(--muted); font-weight: 600; }
  .sc-log { color: var(--muted); font-size: 13px; text-align: center; min-height: 18px; }
`);
TB.def('score', (root, ctx) => {
  const COLORS = ['#2563eb', '#dc2626', '#16a34a', '#ca8a04', '#9333ea', '#ea580c', '#0891b2', '#db2777'];
  let S = ctx.store.get('state', { players: [{ name: 'Player 1', pts: 0, c: COLORS[0] }, { name: 'Player 2', pts: 0, c: COLORS[1] }], log: [], step: [5, 10] });
  const save = () => ctx.store.set('state', S);
  root.innerHTML = '<div class="sc"></div>';
  const box = root.firstChild;
  function draw() {
    const max = Math.max(...S.players.map(p => p.pts)), lead = S.players.filter(p => p.pts === max).length === 1 && max !== 0;
    box.innerHTML = S.players.map((p, i) => `<div class="sc-p" style="--c:${p.c}" data-i="${i}">
        <div class="sc-top"><input class="sc-name" value="${ctx.esc(p.name)}" maxlength="20" aria-label="Name"><button class="sc-del" data-a="del" aria-label="Remove">×</button></div>
        <div class="sc-row"><button class="pm" data-a="-1">−</button><div class="sc-pts${lead && p.pts === max ? ' lead' : ''}">${p.pts}</div><button class="pm" data-a="1">+</button></div>
        <div class="sc-quick">${[-S.step[1], -S.step[0], S.step[0], S.step[1]].map(v => `<button data-a="${v}">${v > 0 ? '+' + v : '−' + -v}</button>`).join('')}</div>
      </div>`).join('') + (S.players.length < 8 ? '<button class="sc-add">+ Add player</button>' : '') + `<div class="sc-log">${S.log.length ? 'Last: ' + ctx.esc(S.log[S.log.length - 1].name) + ' ' + (S.log[S.log.length - 1].d > 0 ? '+' : '') + S.log[S.log.length - 1].d : ''}</div>`;
  }
  box.onclick = e => {
    if (e.target.closest('.sc-add')) { S.players.push({ name: 'Player ' + (S.players.length + 1), pts: 0, c: COLORS.find(c => !S.players.some(p => p.c === c)) || COLORS[0] }); save(); draw(); return; }
    const b = e.target.closest('button[data-a]'); if (!b) return;
    const i = +b.closest('.sc-p').dataset.i, a = b.dataset.a;
    if (a === 'del') { if (S.players.length > 1) { S.players.splice(i, 1); S.log = []; save(); draw(); } return; }
    const d = +a; S.players[i].pts += d; S.log.push({ i, d, name: S.players[i].name }); S.log = S.log.slice(-200);
    ctx.buzz(8); save(); draw();
  };
  box.addEventListener('input', e => { if (e.target.classList.contains('sc-name')) { S.players[+e.target.closest('.sc-p').dataset.i].name = e.target.value; save(); } });
  ctx.actions([
    { icon: TB.ICONS.undo, title: 'Undo', onClick: () => { const l = S.log.pop(); if (l && S.players[l.i]) { S.players[l.i].pts -= l.d; save(); draw(); } } },
    { icon: TB.ICONS.settings, title: 'Quick amounts', onClick: async () => {
      const v = await ctx.ask('Quick buttons', [[1, 5], [5, 10], [10, 50], [50, 100], [100, 500]].map(s => ({ label: `±${s[0]} and ±${s[1]}`, value: s, on: s[0] === S.step[0] && s[1] === S.step[1] })));
      if (v) { S.step = v; save(); draw(); } } },
    { icon: TB.ICONS.newGame, title: 'Reset scores', onClick: async () => {
      if (await ctx.ask('Reset all scores to 0?', [{ label: 'Reset scores', value: 1 }, { label: 'Cancel', value: 0 }])) { S.players.forEach(p => p.pts = 0); S.log = []; save(); draw(); } } },
  ]);
  draw();
});
