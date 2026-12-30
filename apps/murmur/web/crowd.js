// The sound itself, on the audio thread: it keeps its own time, so nothing on the page can make it stutter.
// Two outputs: 0 the voices, 1 the noise. A voice is one reader's syllables in shuffled order, each chosen
// to follow on smoothly from the last, in phrases with breaths between them.
const DB = db => 10 ** (db / 20);
const rnd = (a, b) => a + Math.random() * (b - a);
const TALKERS = 28;

class Biquad {   // band-pass
  constructor(f, q) {
    const w = 2 * Math.PI * f / sampleRate, al = Math.sin(w) / (2 * q), a0 = 1 + al;
    this.b = al / a0; this.a1 = -2 * Math.cos(w) / a0; this.a2 = (1 - al) / a0; this.x1 = this.x2 = this.y1 = this.y2 = 0;
  }
  run(x) {
    const y = this.b * (x - this.x2) - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1; this.x1 = x; this.y2 = this.y1; this.y1 = y;
    return y;
  }
}

class Crowd extends AudioWorkletProcessor {
  constructor(o) {
    super();
    const { pcm, rate, speakers } = o.processorOptions;
    Object.assign(this, { pcm, step: rate / sampleRate, rate, speakers });
    this.set = { crowd: .5, far: .4, noise: .5 };
    this.plan = null; this.t = 0; this.at = 0; this.last = 0; this.ended = false;
    this.vGain = this.nGain = this.out = 0; this.outTo = 1;
    this.fade = sampleRate * .018;                              // crossfade between syllables
    this.talkers = Array.from({ length: TALKERS }, (_, i) => this.newTalker({ rest: Math.floor(rnd(0, 2) * sampleRate), on: i < 8 ? 1 : 0 }));
    // Noise with the long-term spectrum of speech. Its bands swell at the pace of syllables, each on its own:
    // speech-like enough to hear words in, with no voice in it.
    const f = [140, 260, 430, 680, 1050, 1650, 2600, 4200, 6400], lev = [-3, 0, 0, -3, -7, -11, -15, -18, -23];
    this.bands = f.map((hz, i) => ({ l: new Biquad(hz, 1.5), r: new Biquad(hz, 1.5), g: DB(lev[i]) / Math.sqrt(hz / 400), m: 1, to: 1, n: 0, c: 0 }));
    this.dl = this.dr = 0; this.dull = 1 - Math.exp(-2 * Math.PI * 1000 / sampleRate);   // speech has little up high
    this.port.onmessage = ({ data }) => {
      if (data.set) Object.assign(this.set, data.set);
      if (data.plan) { this.plan = data.plan; this.t = data.from || 0; this.at = 0; this.ended = false; }
      if (data.stop) this.outTo = 0;
    };
  }

  newTalker(v) {
    const s = this.speakers[Math.floor(Math.random() * this.speakers.length)];
    const pan = rnd(-1, 1), a = (pan + 1) * Math.PI / 4;
    return Object.assign(v, { s, speed: rnd(.9, 1.1) * this.step, l: Math.cos(a), r: Math.sin(a), near: rnd(-9, 2), phrases: Math.ceil(rnd(2, 7)),
      left: 0, cur: null, old: null, lp: 0, lift: 0 });
  }

  // The next syllable: of a few picked at random, the one whose start sounds most like the end of the last,
  // but never the one that really followed.
  pick(v) {
    const ps = v.s.p, last = v.cur && v.cur.p;
    let best = null, score = Infinity;
    for (let k = 0; k < 9; k++) {
      const p = ps[Math.floor(Math.random() * ps.length)];
      if (p === last || last && p[0] === last[0] + last[1]) continue;
      let d = rnd(0, 60);
      if (last) for (let i = 0; i < 8; i++) d += Math.abs(p[2 + i] - last[10 + i]);
      if (d < score) { score = d; best = p; }
    }
    return best || ps[0];
  }

  say(v) {
    v.old = v.cur;
    if (v.left-- <= 0) {                                         // end of a phrase: breathe, sometimes someone else
      v.cur = null;
      v.rest = Math.floor(sampleRate * (Math.random() < .15 ? rnd(1.5, 5) : rnd(.15, .9)));
      if (--v.phrases <= 0) v.fresh = true;
      return;
    }
    const p = this.pick(v);
    v.cur = { p, pos: p[0], end: p[0] + p[1], age: 0 };
  }

  sample(pos) {
    const i = pos | 0, f = pos - i, d = this.pcm;                // cubic, so the voices stay clean between samples
    const a = d[i - 1] || 0, b = d[i] || 0, c = d[i + 1] || 0, e = d[i + 2] || 0;
    return (b + .5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - e + f * (3 * (b - c) + e - a)))) / 32768;
  }

  level() {                                                      // how present the voices are now, 0..1
    const p = this.plan;
    if (!p) return 1;
    while (this.at < p.points.length - 2 && this.t >= p.points[this.at + 1][0]) this.at++;
    const [a, b] = [p.points[this.at], p.points[this.at + 1]];
    return a[1] + (b[1] - a[1]) * Math.min(1, Math.max(0, (this.t - a[0]) / (b[0] - a[0])));
  }

  process(_, [voices, noise]) {
    const [vl, vr] = voices, [nl, nr] = noise, n = vl.length, { crowd, far, noise: bury } = this.set;
    const level = this.level(), p = this.plan;
    // Fewer than three talkers can be followed, too many turn to plain noise: from 3 to all of them.
    const count = 3 + crowd * crowd * (TALKERS - 3);
    const present = level < .01 ? 0 : DB((level - 1) * 34);
    const vTo = present * DB(-3 - bury * bury * 8) / Math.sqrt(count / 6);
    const nTo = bury < .01 ? (p ? DB(-46) : 0) : DB(-36 + 22 * Math.sqrt(bury));
    let whole = this.outTo;
    if (p) whole *= Math.min(1, this.t / p.fadeIn) * Math.min(1, Math.max(0, (p.length - this.t) / p.fadeOut));
    const ease = 1 / (sampleRate * .25), cut = 1 - Math.exp(-2 * Math.PI * (7000 * (1 - far) ** 2 + 900) / sampleRate);

    for (let j = 0; j < TALKERS; j++) {
      const v = this.talkers[j], on = Math.max(0, Math.min(1, count - j));
      if (!on && v.on < .001 || !present && this.vGain < 1e-5) { v.on = on; continue; }
      const g0 = DB(v.near * (.5 + far * .5));
      for (let i = 0; i < n; i++) {
        v.on += (on - v.on) * ease;
        let x = 0;
        if (v.cur) {
          const c = v.cur;
          x = this.sample(c.pos) * Math.min(1, c.age / this.fade);
          c.pos += v.speed; c.age++;
          if (c.pos >= c.end) { this.say(v); if (v.old) v.old.age = 0; }
        } else if (--v.rest <= 0) {
          if (v.fresh) { v.fresh = false; this.newTalker(v); }
          v.left = Math.ceil(rnd(5, 24)); this.say(v);
        }
        if (v.old) {                                             // the last syllable rings on under the new one
          const o = v.old;
          x += this.sample(o.pos) * (1 - o.age / this.fade);
          o.pos += v.speed; o.age++;
          if (o.age >= this.fade) v.old = null;
        }
        v.lp += (x - v.lp) * cut;
        const y = v.lp * g0 * v.on;
        vl[i] += y * v.l; vr[i] += y * v.r;
      }
    }

    for (let i = 0; i < n; i++) {
      this.vGain += (vTo - this.vGain) * ease; this.nGain += (nTo - this.nGain) * ease;
      this.out += (whole - this.out) * ease * 2;
      vl[i] *= this.vGain * this.out; vr[i] *= this.vGain * this.out;
      let a = 0, b = 0;
      const wl = Math.random() * 2 - 1, wr = Math.random() * 2 - 1;
      for (const k of this.bands) {
        if (k.n-- <= 0) { k.n = rnd(.07, .32) * sampleRate; k.to = DB(rnd(-9, 3)); k.c = 6 / k.n; }
        k.m += (k.to - k.m) * k.c;
        a += k.l.run(wl) * k.g * k.m; b += k.r.run(wr * .8 + wl * .2) * k.g * k.m;
      }
      a = this.dl += (a - this.dl) * this.dull; b = this.dr += (b - this.dr) * this.dull;
      nl[i] = a * this.nGain * this.out * 3; nr[i] = b * this.nGain * this.out * 3;
    }

    this.t += n / sampleRate;
    if (this.t - this.last > .5 || this.t < this.last) { this.last = this.t; this.port.postMessage({ t: this.t }); }
    const over = p && this.t >= p.length || !this.outTo && this.out < .0005;
    if (over && !this.ended) { this.ended = true; this.port.postMessage({ end: true, t: this.t }); }
    return !this.ended;
  }
}
registerProcessor('crowd', Crowd);
