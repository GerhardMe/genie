// Touch controls for Displaced on a phone.
//
// The game reads a keyboard and a mouse (through SDL), so this file turns touches into
// the DOM events SDL listens to, and the game needs no changes:
//   - left half: a thumb stick where the thumb lands. Up swims (W), down brakes (S),
//     sideways turns (mouse movement, faster the further out).
//   - right half: drag to look (mouse movement).
//   - the two arm buttons just left of the round panel: hold one and drag to move that
//     arm (left / right mouse button held while moving); let go to drop or throw.
//   - small buttons down the left edge: map (Tab), lamp (L), debug (G).
// The game's eye layout (DISPLACED_LAYOUT=eye) keeps the top for the eye and the
// bottom-right corner for the round panel (about 36% of the width at a phone's
// landscape size): the buttons sit below the eye, clear of both.
//
// SDL's relative mouse mode wants pointer lock, which a WebView does not have: a
// stand-in lock is reported instead, so SDL takes each event's movementX/Y as motion.
(function () {
  'use strict';
  const canvas = document.getElementById('canvas');

  // ── Stand-in pointer lock ─────────────────────────────────────────────────
  let locked = false;
  const lockChanged = () => document.dispatchEvent(new Event('pointerlockchange'));
  Object.defineProperty(Document.prototype, 'pointerLockElement', {
    configurable: true, get() { return locked ? canvas : null; },
  });
  HTMLCanvasElement.prototype.requestPointerLock = function () {
    if (!locked) { locked = true; setTimeout(lockChanged, 0); }
    return Promise.resolve();
  };
  Document.prototype.exitPointerLock = function () {
    if (locked) { locked = false; setTimeout(lockChanged, 0); }
  };
  const ensureLock = () => { if (!locked) canvas.requestPointerLock(); };

  // ── Events for SDL ────────────────────────────────────────────────────────
  const KEYS = {
    KeyW: 87, KeyS: 83, KeyA: 65, KeyD: 68, Tab: 9, KeyL: 76, KeyG: 71, KeyM: 77, Escape: 27,
  };
  const held = new Set();
  function key(code, down) {
    if (down === held.has(code)) return;
    down ? held.add(code) : held.delete(code);
    const e = new KeyboardEvent(down ? 'keydown' : 'keyup',
      { code, key: code.replace(/^Key/, '').toLowerCase(), bubbles: true, cancelable: true });
    Object.defineProperty(e, 'keyCode', { get: () => KEYS[code] || 0 });
    Object.defineProperty(e, 'which', { get: () => KEYS[code] || 0 });
    window.dispatchEvent(e);
  }
  function tapKey(code) { key(code, true); setTimeout(() => key(code, false), 60); }

  let mx = 0, my = 0;                       // motion owed to SDL, sent once a frame
  const centre = () => {
    const r = canvas.getBoundingClientRect();
    return { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
  };
  function mouse(type, button, buttons) {
    canvas.dispatchEvent(new MouseEvent(type, {
      ...centre(), button, buttons, bubbles: true, cancelable: true,
    }));
  }
  let buttonsDown = 0;
  function flushMotion() {
    const dx = Math.round(mx), dy = Math.round(my);
    if (dx || dy) {
      mx -= dx; my -= dy;
      canvas.dispatchEvent(new MouseEvent('mousemove', {
        ...centre(), movementX: dx, movementY: dy, buttons: buttonsDown, bubbles: true,
      }));
    }
  }

  // ── Overlay ───────────────────────────────────────────────────────────────
  const css = document.createElement('style');
  css.textContent = `
    #touch { position: fixed; inset: 0; touch-action: none; user-select: none; -webkit-user-select: none; }
    #touch .stick, #touch .knob { position: absolute; border-radius: 50%; pointer-events: none; display: none; }
    #touch .stick { width: 120px; height: 120px; margin: -60px 0 0 -60px; border: 2px solid rgba(255,255,255,.18); }
    #touch .knob { width: 52px; height: 52px; margin: -26px 0 0 -26px; background: rgba(255,255,255,.18); }
    #touch .arm { position: absolute; right: calc(36% + env(safe-area-inset-right)); width: 64px; height: 64px;
      border-radius: 50%; border: 2px solid rgba(255,255,255,.22); color: rgba(255,255,255,.55);
      font: 600 14px system-ui, sans-serif; display: flex; align-items: center; justify-content: center; }
    #touch .arm.on { background: rgba(255,255,255,.2); color: #fff; }
    #touch .side { position: absolute; top: 38%; left: calc(12px + env(safe-area-inset-left));
      display: flex; flex-direction: column; gap: 8px; }
    #touch .side button { width: 64px; height: 44px; border-radius: 22px; border: 1px solid rgba(255,255,255,.18);
      background: rgba(0,0,0,.25); color: rgba(255,255,255,.6); font: 500 13px system-ui, sans-serif; padding: 0; }
    #touch .side button:active { background: rgba(255,255,255,.2); }
    #rotate { position: fixed; inset: 0; display: none; align-items: center; justify-content: center; background: #0b0d12;
      color: #aab; font: 16px system-ui, sans-serif; text-align: center; padding: 24px; }
    @media (orientation: portrait) { #rotate { display: flex; } }
  `;
  document.head.appendChild(css);
  const pad = document.createElement('div');
  pad.id = 'touch';
  pad.innerHTML = `
    <div class="stick"></div><div class="knob"></div>
    <div class="arm" data-button="0" style="top: 50%">L arm</div>
    <div class="arm" data-button="2" style="top: calc(50% + 80px)">R arm</div>
    <div class="side">
      <button data-key="Tab">Map</button><button data-key="KeyL">Lamp</button><button data-key="KeyG">Debug</button>
    </div>`;
  document.body.appendChild(pad);
  const rotate = document.createElement('div');
  rotate.id = 'rotate';
  rotate.textContent = 'Turn the phone sideways to play';
  document.body.appendChild(rotate);
  const stick = pad.querySelector('.stick'), knob = pad.querySelector('.knob');

  // ── Touches ───────────────────────────────────────────────────────────────
  const STICK_R = 60;        // px: the stick's reach
  const DEAD = 0.25;         // share of the reach that does nothing
  const TURN = 14;           // px of mouse motion a frame at full sideways
  const LOOK = 1.6;          // mouse px per finger px
  const touches = new Map(); // id -> {kind, x, y, ox, oy, button?, el?}

  function setStick(t) {
    const dx = t.x - t.ox, dy = t.y - t.oy, d = Math.hypot(dx, dy);
    const k = d > STICK_R ? STICK_R / d : 1;
    knob.style.left = (t.ox + dx * k) + 'px';
    knob.style.top = (t.oy + dy * k) + 'px';
    const ny = dy * k / STICK_R;
    key('KeyW', ny < -DEAD);
    key('KeyS', ny > DEAD);
  }

  pad.addEventListener('touchstart', e => {
    ensureLock();
    for (const ct of e.changedTouches) {
      const el = ct.target;
      if (el.closest && el.closest('.side button')) { tapKey(el.dataset.key); continue; }
      const t = { x: ct.clientX, y: ct.clientY, ox: ct.clientX, oy: ct.clientY };
      if (el.classList && el.classList.contains('arm')) {
        t.kind = 'arm'; t.button = +el.dataset.button; t.el = el;
        el.classList.add('on');
        buttonsDown |= t.button === 0 ? 1 : 2;
        mouse('mousedown', t.button, buttonsDown);
      } else if (ct.clientX < innerWidth * 0.45 && ![...touches.values()].some(o => o.kind === 'stick')) {
        t.kind = 'stick';
        stick.style.left = knob.style.left = t.ox + 'px';
        stick.style.top = knob.style.top = t.oy + 'px';
        stick.style.display = knob.style.display = 'block';
      } else {
        t.kind = 'look';
      }
      touches.set(ct.identifier, t);
    }
    e.preventDefault();
  }, { passive: false });

  pad.addEventListener('touchmove', e => {
    for (const ct of e.changedTouches) {
      const t = touches.get(ct.identifier);
      if (!t) continue;
      const dx = ct.clientX - t.x, dy = ct.clientY - t.y;
      t.x = ct.clientX; t.y = ct.clientY;
      if (t.kind === 'stick') setStick(t);
      else { mx += dx * LOOK; my += dy * LOOK; }
    }
    e.preventDefault();
  }, { passive: false });

  function end(e) {
    for (const ct of e.changedTouches) {
      const t = touches.get(ct.identifier);
      if (!t) continue;
      touches.delete(ct.identifier);
      if (t.kind === 'stick') {
        key('KeyW', false); key('KeyS', false);
        stick.style.display = knob.style.display = 'none';
      } else if (t.kind === 'arm') {
        t.el.classList.remove('on');
        buttonsDown &= ~(t.button === 0 ? 1 : 2);
        flushMotion();
        mouse('mouseup', t.button, buttonsDown);
      }
    }
    e.preventDefault();
  }
  pad.addEventListener('touchend', end, { passive: false });
  pad.addEventListener('touchcancel', end, { passive: false });

  // Turning from the stick's sideways push, and all motion, once a frame.
  (function frame() {
    for (const t of touches.values()) {
      if (t.kind !== 'stick') continue;
      const nx = Math.max(-1, Math.min(1, (t.x - t.ox) / STICK_R));
      if (Math.abs(nx) > DEAD) mx += Math.sign(nx) * (Math.abs(nx) - DEAD) / (1 - DEAD) * TURN;
    }
    flushMotion();
    requestAnimationFrame(frame);
  })();

  // A desktop browser keeps its own mouse and keyboard: the overlay only takes touches.
  if (!('ontouchstart' in window)) pad.style.pointerEvents = 'none';

  // Leaving the app lets go of everything held.
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) return;
    for (const code of [...held]) key(code, false);
  });
})();
