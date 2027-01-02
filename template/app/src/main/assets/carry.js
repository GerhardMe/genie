// What a page has saved (localStorage and IndexedDB), as lines of JSON and back. The same file is in the old Genie, whose apps hand over what
// they have, and in the new one, whose apps take it. So a line written by one can be read by the other.
//   {t:'local', k, s}                 {t:'db', n: name, v: version, stores: [{n, key, auto, idx: [{n, key, u, m}]}]}
//   {t:'bin', i, b}: bytes in base64, number i, in pieces      {t:'row', d: db, s: store, k: key (if it isn't in the value), x: value}
(function () {
  'use strict';
  const PIECE = 3 << 18;   // bytes in a line: 1 MB as text
  const OWN = 'genie.';    // what the shell itself keeps in localStorage (the update banner): it stays where it is
  const asked = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); r.onblocked = () => setTimeout(() => no(new Error('the database is in use')), 5000); });
  const open = (name, version, make) => { const r = indexedDB.open(name, version); if (make) r.onupgradeneeded = () => make(r.result); return asked(r); };
  const base64 = blob => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.slice(r.result.indexOf(',') + 1)); r.onerror = () => no(r.error); r.readAsDataURL(blob); });
  const bytes = text => { const s = atob(text), b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b; };
  const ARRAYS = ['Int8Array', 'Uint8Array', 'Uint8ClampedArray', 'Int16Array', 'Uint16Array', 'Int32Array', 'Uint32Array', 'Float32Array', 'Float64Array', 'BigInt64Array', 'BigUint64Array', 'DataView'];

  /** A value as JSON. What JSON doesn't have is a list that begins with what it is. Its bytes go to `bin`, which gives their number. */
  function pack(v, bin, deep = 0) {
    if (deep > 100) throw new Error('too deep');
    const more = x => pack(x, bin, deep + 1);
    if (v === null || typeof v === 'string' || typeof v === 'boolean') return v;
    if (typeof v === 'number') return Number.isFinite(v) && !Object.is(v, -0) ? v : ['n', Object.is(v, -0) ? '-0' : String(v)];
    if (v === undefined) return ['u'];
    if (typeof v === 'bigint') return ['i', String(v)];
    if (Array.isArray(v)) return ['a', Array.from(v, more)];
    if (v instanceof Date) return ['d', +v];
    if (v instanceof RegExp) return ['r', v.source, v.flags];
    if (v instanceof Map) return ['m', [...v].map(([a, b]) => [more(a), more(b)])];
    if (v instanceof Set) return ['s', [...v].map(more)];
    if (v instanceof File) return ['F', bin(v), v.type, v.name, v.lastModified];
    if (v instanceof Blob) return ['f', bin(v), v.type];
    if (v instanceof ArrayBuffer) return ['b', bin(new Blob([v]))];
    if (ArrayBuffer.isView(v)) return ['t', Object.prototype.toString.call(v).slice(8, -1), bin(new Blob([v]))];
    if (Object.getPrototypeOf(v) === Object.prototype) return ['o', Object.entries(v).map(([k, x]) => [k, more(x)])];
    throw new Error('something of a kind that can’t be copied: ' + Object.prototype.toString.call(v));
  }
  function unpack(v, bin) {
    if (!Array.isArray(v)) { if (v !== null && typeof v === 'object') throw new Error('not a value'); return v; }
    const [kind, a, b, c, d] = v, more = x => unpack(x, bin), pair = ([x, y]) => [more(x), more(y)];
    switch (kind) {
      case 'n': return Number(a);
      case 'u': return undefined;
      case 'i': return BigInt(a);
      case 'a': return a.map(more);
      case 'd': return new Date(a);
      case 'r': return new RegExp(a, b);
      case 'm': return new Map(a.map(pair));
      case 's': return new Set(a.map(more));
      case 'F': return new File(bin(a), String(c), { type: String(b), lastModified: +d });
      case 'f': return new Blob(bin(a), { type: String(b) });
      case 'b': return whole(bin(a)).buffer;
      case 't': { if (!ARRAYS.includes(a)) throw new Error('not a list of numbers'); const all = whole(bin(b)); return new window[a](all.buffer); }
      case 'o': { const o = {}; for (const [k, x] of a) Object.defineProperty(o, String(k), { value: more(x), enumerable: true, configurable: true, writable: true }); return o; }
    }
    throw new Error('not a value');
  }
  function whole(pieces) {
    const all = new Uint8Array(pieces.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of pieces) { all.set(p, at); at += p.length; }
    return all;
  }

  /** Everything the page has saved, always in the same order. `write` gets each line. */
  async function out(write) {
    const keys = [];
    for (let i = 0; i < localStorage.length; i++) keys.push(localStorage.key(i));
    for (const k of keys.sort()) if (!k.startsWith(OWN)) await write(JSON.stringify({ t: 'local', k, s: localStorage.getItem(k) }));
    let bins = 0;
    for (const { name } of (await indexedDB.databases()).sort((a, b) => a.name < b.name ? -1 : 1)) {
      const db = await open(name);
      try {
        const names = [...db.objectStoreNames], of = n => db.transaction(n).objectStore(n);
        await write(JSON.stringify({ t: 'db', n: name, v: db.version, stores: names.map(n => {
          const s = of(n);
          return { n, key: s.keyPath, auto: s.autoIncrement, idx: [...s.indexNames].map(i => { const x = s.index(i); return { n: i, key: x.keyPath, u: x.unique, m: x.multiEntry }; }) };
        }) }));
        for (const n of names) for (const key of await asked(of(n).getAllKeys())) {
          const files = [], bin = blob => { files.push(blob); return bins++; }, inside = of(n).keyPath !== null;
          const first = bins, row = { t: 'row', d: name, s: n, ...(inside ? {} : { k: pack(key, bin) }), x: pack(await asked(of(n).get(key)), bin) };
          for (let f = 0; f < files.length; f++) for (let at = 0; at === 0 || at < files[f].size; at += PIECE)
            await write(JSON.stringify({ t: 'bin', i: first + f, b: await base64(files[f].slice(at, at + PIECE)) }));
          await write(JSON.stringify(row));
        }
      } finally { db.close(); }
    }
  }

  async function empty() {
    for (const k of Object.keys(localStorage)) if (!k.startsWith(OWN)) localStorage.removeItem(k);
    for (const { name } of await indexedDB.databases()) await asked(indexedDB.deleteDatabase(name));
  }

  /** Writes lines into what is empty. `dry`: only looks whether they can all be read. Lines of another kind go to `other`. */
  async function into(lines, { dry = false, other = () => {} } = {}) {
    const text = x => { if (typeof x !== 'string') throw new Error('not a text'); return x; };
    let db = null, stores = null, bins = new Map(), rows = [], held = 0;
    const flush = async () => {
      if (rows.length && !dry) await new Promise((ok, no) => {
        const tx = db.transaction([...new Set(rows.map(r => r.s))], 'readwrite', { durability: 'strict' });
        tx.oncomplete = ok; tx.onabort = tx.onerror = () => no(tx.error || new Error('not written'));
        for (const r of rows) { const s = tx.objectStore(r.s); if ('k' in r) s.put(r.x, r.k); else s.put(r.x); }
      });
      rows = []; held = 0;
    };
    try {
      for await (const line of lines) {
        const l = JSON.parse(line);
        if (l.t === 'local') { text(l.k); text(l.s); if (!dry && !l.k.startsWith(OWN)) localStorage.setItem(l.k, l.s); }
        else if (l.t === 'db') {
          await flush(); db?.close(); db = null; bins.clear();
          stores = new Map(l.stores.map(s => [text(s.n), s]));
          if (!dry) db = await open(text(l.n), l.v, made => { for (const s of l.stores) {
            const o = made.createObjectStore(s.n, { keyPath: s.key, autoIncrement: !!s.auto });
            for (const i of s.idx) o.createIndex(i.n, i.key, { unique: !!i.u, multiEntry: !!i.m });
          } });
        } else if (l.t === 'bin') { const b = bytes(text(l.b)); held += b.length; const all = bins.get(l.i); if (all) all.push(b); else bins.set(l.i, [b]); }
        else if (l.t === 'row') {
          const take = i => { const b = bins.get(i); if (!b) throw new Error('bytes are missing'); return b; };
          if (!stores?.has(l.s)) throw new Error('no such store');
          rows.push({ s: l.s, x: unpack(l.x, take), ...('k' in l ? { k: unpack(l.k, take) } : {}) });
          bins.clear();
          if (rows.length >= 200 || held > 8e6) await flush();
        } else await other(l);
      }
      await flush();
    } finally { db?.close(); }
  }

  /** Whether there is anything. */
  const any = async () => Object.keys(localStorage).some(k => !k.startsWith(OWN)) || (await indexedDB.databases()).length > 0;
  window.Carry = { out, into, empty, any };
})();
