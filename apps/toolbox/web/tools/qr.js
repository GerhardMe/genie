// QR code maker: text and links, Wi-Fi networks and contacts. Uses ../qrcode.js (MIT, Kazuhiko Arase).
TB.css('qr', `
  .qr-wrap { flex: 1; overflow-y: auto; padding-bottom: 16px; }
  .qr-seg { display: flex; gap: 6px; padding: 0 14px 8px; }
  .qr-seg .chip { flex: 1; }
  .qr-form { padding: 0 14px; display: flex; flex-direction: column; gap: 8px; }
  .qr-form textarea, .qr-form input, .qr-form select { width: 100%; border: 1px solid var(--line); border-radius: 12px; background: var(--card); color: var(--ink); font: inherit; padding: 12px; outline: none; }
  .qr-form textarea:focus, .qr-form input:focus { border-color: var(--accent); }
  .qr-form textarea { min-height: 88px; resize: none; }
  .qr-form input, .qr-form select { height: 50px; }
  .qr-form label { display: flex; align-items: center; gap: 8px; color: var(--muted); font-size: 14px; }
  .qr-form label input { width: 20px; height: 20px; }
  .qr-box { margin: 14px auto 6px; width: min(78vw, 46vh); aspect-ratio: 1; background: #fff; border-radius: 16px; padding: 10px; display: grid; place-items: center; border: 0; }
  .qr-box svg { width: 100%; height: 100%; display: block; }
  .qr-box .empty { color: #8a877e; font-size: 14px; text-align: center; padding: 20px; }
  .qr-note { text-align: center; color: var(--muted); font-size: 12px; padding: 0 16px; }
  .qr-big { position: fixed; inset: 0; background: #fff; z-index: 20; display: grid; place-items: center; padding: 6vmin; }
  .qr-big svg { width: 100%; height: 100%; max-width: 92vmin; max-height: 92vmin; }
  .qr-big p { position: absolute; bottom: calc(20px + env(safe-area-inset-bottom)); left: 0; right: 0; text-align: center; color: #555; font-size: 14px; margin: 0; padding: 0 20px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
`);
TB.def('qr', (root, ctx) => {
  root.innerHTML = '<p class="qr-note" style="padding:20px">Loading…</p>';
  let alive = true, big = null;
  const ready = window.qrcode ? Promise.resolve() : new Promise(ok => { const s = document.createElement('script'); s.src = 'qrcode.js'; s.onload = ok; document.head.append(s); });
  ready.then(() => { if (alive) start(); });

  function start() {
    qrcode.stringToBytes = qrcode.stringToBytesFuncs['UTF-8'];
    let mode = ctx.store.get('mode', 'text');
    root.innerHTML = `<div class="qr-wrap">
      <div class="qr-seg"><button class="chip" data-m="text">Text / link</button><button class="chip" data-m="wifi">Wi-Fi</button><button class="chip" data-m="contact">Contact</button></div>
      <div class="qr-form" data-f="text"><textarea name="text" placeholder="Type or paste text or a link"></textarea></div>
      <div class="qr-form" data-f="wifi">
        <input name="ssid" placeholder="Network name" autocomplete="off">
        <input name="pass" placeholder="Password" autocomplete="off">
        <select name="sec"><option value="WPA">WPA / WPA2 / WPA3</option><option value="WEP">WEP</option><option value="nopass">No password</option></select>
        <label><input type="checkbox" name="hidden"> Hidden network</label>
      </div>
      <div class="qr-form" data-f="contact">
        <input name="name" placeholder="Name" autocomplete="off">
        <input name="tel" placeholder="Phone" inputmode="tel" autocomplete="off">
        <input name="mail" placeholder="Email" inputmode="email" autocomplete="off">
      </div>
      <button class="qr-box" aria-label="Show large"></button>
      <div class="qr-note"></div></div>`;
    const f = n => root.querySelector(`[name="${n}"]`), box = root.querySelector('.qr-box');
    const saved = ctx.store.get('fields', {});
    for (const n of ['text', 'ssid', 'pass', 'sec', 'name', 'tel', 'mail']) if (saved[n] != null) f(n).value = saved[n];
    f('hidden').checked = !!saved.hidden;
    const wEsc = v => v.replace(/([\;,:"])/g, '\\$1'), vEsc = v => v.replace(/([\;,])/g, '\\$1');
    function payload() {
      if (mode === 'text') return f('text').value;
      if (mode === 'wifi') {
        const ssid = f('ssid').value, sec = f('sec').value; if (!ssid) return '';
        return `WIFI:T:${sec};S:${wEsc(ssid)};${sec !== 'nopass' ? 'P:' + wEsc(f('pass').value) + ';' : ''}${f('hidden').checked ? 'H:true;' : ''};`;
      }
      const n = f('name').value.trim(), t = f('tel').value.trim(), m = f('mail').value.trim();
      if (!n && !t && !m) return '';
      return ['BEGIN:VCARD', 'VERSION:3.0', `N:${vEsc(n)};;;;`, `FN:${vEsc(n)}`, t && `TEL:${vEsc(t)}`, m && `EMAIL:${vEsc(m)}`, 'END:VCARD'].filter(Boolean).join('\n');
    }
    function svgFor(text) { const c = qrcode(0, text.length > 600 ? 'L' : 'M'); c.addData(text); c.make(); return c.createSvgTag({ cellSize: 4, margin: 2, scalable: true }); }
    function draw() {
      for (const b of root.querySelectorAll('.qr-seg .chip')) b.classList.toggle('on', b.dataset.m === mode);
      for (const el of root.querySelectorAll('.qr-form')) el.hidden = el.dataset.f !== mode;
      f('pass').disabled = f('sec').value === 'nopass';
      const s = { hidden: f('hidden').checked }; for (const n of ['text', 'ssid', 'pass', 'sec', 'name', 'tel', 'mail']) s[n] = f(n).value; ctx.store.set('fields', s);
      const text = payload(), note = root.querySelector('.qr-note');
      if (!text) { box.innerHTML = `<span class="empty">${mode === 'wifi' ? 'Enter the network name' : mode === 'contact' ? 'Enter a name, phone or email' : 'Type something to make a code'}</span>`; note.textContent = ''; return; }
      try { box.innerHTML = svgFor(text); note.textContent = (mode === 'wifi' ? 'Scan with the camera to join the network. ' : '') + 'Tap the code to show it large.'; }
      catch (e) { box.innerHTML = '<span class="empty">Too long for a QR code. Try shorter text.</span>'; note.textContent = ''; }
    }
    root.querySelector('.qr-seg').onclick = e => { const b = e.target.closest('.chip'); if (b) { mode = b.dataset.m; ctx.store.set('mode', mode); draw(); } };
    root.addEventListener('input', draw); root.addEventListener('change', draw);
    box.onclick = () => {
      if (!box.querySelector('svg')) return;
      big = document.createElement('div'); big.className = 'qr-big';
      big.innerHTML = box.innerHTML + `<p>${ctx.esc(mode === 'wifi' ? 'Wi-Fi: ' + f('ssid').value : mode === 'contact' ? 'Contact' : f('text').value.slice(0, 80))}</p>`;
      big.onclick = () => history.back();
      document.body.append(big); ctx.awake(true);
      history.pushState({ qrBig: 1 }, '');   // Back closes the big code
    };
    draw();
  }
  function closeBig() { if (big) { big.remove(); big = null; ctx.awake(false); } }
  addEventListener('popstate', closeBig);
  return () => { alive = false; removeEventListener('popstate', closeBig); closeBig(); };
});
