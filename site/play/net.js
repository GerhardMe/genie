// Connections between the screen (host) and the phones (controllers).
//
// Real use: WebRTC data channels through PeerJS. The free public PeerJS server only introduces
// the phones to the screen; after that, everything goes directly between the devices.
// Local testing (?local in the URL, or a file:// page): a BroadcastChannel between browser tabs.
'use strict';

const Net = (() => {
  const PREFIX = 'genie-party-';
  const local = location.protocol === 'file:' || new URLSearchParams(location.search).has('local');

  // ---------------------------------------------------------------- local (tabs in one browser)
  function localHost(code, h) {
    const ch = new BroadcastChannel(PREFIX + code), conns = new Map();
    ch.onmessage = ({ data: m }) => {
      if (m.to !== 'host') return;
      let c = conns.get(m.from);
      if (m.type === 'hello' && !c) {
        c = { id: m.from, send: d => ch.postMessage({ to: m.from, type: 'data', data: d }) };
        conns.set(m.from, c);
        ch.postMessage({ to: m.from, type: 'welcome' });
        h.onJoin(c);
      } else if (m.type === 'data' && c) h.onData(c, m.data);
      else if (m.type === 'bye' && c) { conns.delete(m.from); h.onLeave(c); }
    };
    setTimeout(() => h.onReady && h.onReady(code), 0);
    return { close() { ch.close(); } };
  }
  function localJoin(code, h) {
    const ch = new BroadcastChannel(PREFIX + code), me = 'c' + Math.random().toString(36).slice(2, 9);
    let open = false;
    ch.onmessage = ({ data: m }) => {
      if (m.to !== me) return;
      if (m.type === 'welcome' && !open) { open = true; h.onOpen(); }
      if (m.type === 'data') h.onData(m.data);
    };
    const hello = () => { if (!open) { ch.postMessage({ to: 'host', from: me, type: 'hello' }); setTimeout(hello, 500); } };
    hello();
    addEventListener('pagehide', () => ch.postMessage({ to: 'host', from: me, type: 'bye' }));
    return { send: d => ch.postMessage({ to: 'host', from: me, type: 'data', data: d }) };
  }

  // ---------------------------------------------------------------- PeerJS (real devices)
  function peerHost(code, h) {
    let peer;
    const start = c => {
      peer = new Peer(PREFIX + c.toLowerCase(), { debug: 0 });
      peer.on('open', () => h.onReady && h.onReady(c));
      peer.on('error', e => {
        if (e.type === 'unavailable-id') { peer.destroy(); code = h.newCode(); start(code); }   // code taken: pick another
        else if (h.onError) h.onError(e);
      });
      peer.on('disconnected', () => { try { peer.reconnect(); } catch (e) {} });   // keep the room findable
      peer.on('connection', dc => {
        const c = { id: dc.peer, send: d => { if (dc.open) dc.send(d); } };
        dc.on('open', () => h.onJoin(c));
        dc.on('data', d => h.onData(c, d));
        dc.on('close', () => h.onLeave(c));
        dc.on('error', () => h.onLeave(c));
      });
    };
    start(code);
    return { close() { peer && peer.destroy(); } };
  }
  function peerJoin(code, h) {
    const peer = new Peer({ debug: 0 });
    let dc = null;
    peer.on('open', () => {
      dc = peer.connect(PREFIX + code.toLowerCase(), { reliable: true, serialization: 'json' });
      dc.on('open', () => h.onOpen());
      dc.on('data', d => h.onData(d));
      dc.on('close', () => h.onClose && h.onClose());
    });
    peer.on('error', e => h.onError && h.onError(e));
    return { send: d => { if (dc && dc.open) dc.send(d); } };
  }

  return {
    local,
    host: (code, h) => local ? localHost(code, h) : peerHost(code, h),
    join: (code, h) => local ? localJoin(code, h) : peerJoin(code, h),
  };
})();
