'use strict';
const $ = id => document.getElementById(id);
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch { return d; } };
const MIN = 60000;

const prefs = read('prefs', { mins: 60, qs: 20, sound: true });
// The test under way or just finished. Times are measured against the clock, so closing the app
// doesn't stop it. marks: working time (ms) at which each question was finished.
// { dur, qs, start, paused: ms spent paused, pausedAt, marks, buzzed, end }
let test = read('test', null);
let audio = null, armed = 0;

const save = () => { localStorage.setItem('prefs', JSON.stringify(prefs)); localStorage.setItem('test', JSON.stringify(test)); };
const used = () => Math.min(test.dur, Math.max(0, (test.pausedAt || Date.now()) - test.start - test.paused));
const two = n => String(n).padStart(2, '0');
function clock(ms, up) {
  const s = (up ? Math.ceil : Math.floor)(ms / 1000), h = Math.floor(s / 3600);
  return (h ? h + ':' + two(Math.floor(s / 60) % 60) : Math.floor(s / 60)) + ':' + two(s % 60);
}
const length = m => m < 60 ? m + ' min' : Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + m % 60 : '');
const buzz = ms => { if (window.genie) genie.device.vibrate(ms); else if (navigator.vibrate) navigator.vibrate(ms); };

// Sound may only start after a touch, so every touch readies it.
addEventListener('pointerdown', () => {
  if (!prefs.sound) return;
  audio = audio || new AudioContext();
  if (audio.state === 'suspended') audio.resume();
});
function chime() {
  if (!prefs.sound || !audio) return;
  for (let i = 0; i < 3; i++) {
    const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + i * 0.6;
    o.frequency.value = 660;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.4, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
    o.connect(g).connect(audio.destination);
    o.start(t); o.stop(t + 0.55);
  }
}

/* setup */
function drawSetup() {
  $('mins').textContent = length(prefs.mins);
  $('qs').textContent = prefs.qs || 'None';
  $('each').textContent = prefs.qs ? clock(prefs.mins * MIN / prefs.qs) + ' for each question' : 'Just a countdown, without pace';
  $('sound').checked = prefs.sound;
}
function setup(key, by, min, max) {
  prefs[key] = Math.min(max, Math.max(min, prefs[key] + by));
  save(); drawSetup();
}
// Tap for one step, hold to keep going.
function hold(id, step) {
  let timer;
  const stop = () => clearTimeout(timer);
  $(id).addEventListener('pointerdown', () => {
    stop();
    const again = () => { step(); timer = setTimeout(again, 80); };
    step(); timer = setTimeout(again, 450);
  });
  for (const e of ['pointerup', 'pointercancel', 'pointerleave']) $(id).addEventListener(e, stop);
  $(id).addEventListener('click', e => { if (e.detail === 0) step(); });   // keyboard, screen reader
  $(id).addEventListener('contextmenu', e => e.preventDefault());
}
hold('mMinus', () => setup('mins', prefs.mins > 10 ? -5 : -1, 1, 480));
hold('mPlus', () => setup('mins', prefs.mins >= 10 ? 5 : 1, 1, 480));
hold('qMinus', () => setup('qs', -1, 0, 200));
hold('qPlus', () => setup('qs', 1, 0, 200));
for (const m of [30, 45, 60, 90, 120]) {
  const b = document.createElement('button');
  b.textContent = m; b.setAttribute('aria-label', m + ' minutes');
  b.onclick = () => { prefs.mins = m; save(); drawSetup(); };
  $('chips').append(b);
}
$('sound').onchange = e => { prefs.sound = e.target.checked; save(); };
$('start').onclick = () => {
  test = { dur: prefs.mins * MIN, qs: prefs.qs, start: Date.now(), paused: 0, pausedAt: 0, marks: [], buzzed: 0, end: 0 };
  save(); show();
};

/* the test */
function tick() {
  if (!test || test.end) return;
  const t = used(), left = test.dur - t;
  if (left <= 0) return finish(true);
  // Halfway, and five minutes left (for tests long enough to need it).
  const stage = test.dur > 10 * MIN && left <= 5 * MIN ? 2 : t >= test.dur / 2 ? 1 : 0;
  if (stage > test.buzzed) { test.buzzed = stage; save(); buzz(stage === 2 ? 600 : 250); }

  $('clock').textContent = clock(left, true);
  $('clock').classList.toggle('long', left > 60 * MIN - 1000);
  $('clock').classList.toggle('late', left <= 5 * MIN && test.dur > 10 * MIN);
  $('ends').textContent = test.pausedAt ? 'Paused'
    : 'Ends at ' + new Date(Date.now() + left).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  $('fill').style.width = 100 * t / test.dur + '%';
  $('pause').textContent = test.pausedAt ? 'Resume' : 'Pause';
  if (armed && Date.now() > armed) armed = 0;
  $('finish').textContent = armed ? 'Tap again' : 'Finish';

  $('pace').hidden = $('next').hidden = $('undo').hidden = !test.qs;
  if (!test.qs) return;
  const n = test.marks.length, per = test.dur / test.qs, review = n >= test.qs;
  $('undo').disabled = !n;
  $('next').disabled = review || !!test.pausedAt;
  $('next').textContent = review ? 'All answered' : n === test.qs - 1 ? 'Last question done' : 'Next question';
  $('question').textContent = review ? 'Time to check your answers' : `Question ${n + 1} of ${test.qs}`;
  // On pace while inside this question's share of the time.
  const late = t - (n + 1) * per, early = n * per - t;
  $('status').textContent = review ? '' : late > 0 ? clock(late) + ' behind' : early > 0 ? clock(early) + ' ahead' : 'On pace';
  $('status').classList.toggle('late', !review && late > 0);
  $('left').textContent = review ? '' : clock(left / (test.qs - n)) + ' for each question left';
}
$('next').onclick = () => { if (test.marks.length < test.qs) { test.marks.push(used()); save(); tick(); } };
$('undo').onclick = () => { test.marks.pop(); save(); tick(); };
$('pause').onclick = () => {
  if (test.pausedAt) { test.paused += Date.now() - test.pausedAt; test.pausedAt = 0; }
  else test.pausedAt = Date.now();
  save(); keepOn(); tick();
};
$('finish').onclick = () => {
  if (armed && Date.now() <= armed) return finish(false);
  armed = Date.now() + 3000; tick();
};
function finish(timeUp) {
  test.used = used(); test.timeUp = timeUp; test.end = Date.now();
  save();
  if (timeUp) { buzz(1500); chime(); }
  show();
}

/* afterwards */
function drawDone() {
  const n = test.marks.length;
  $('title').textContent = test.timeUp ? 'Time’s up' : 'Finished';
  $('sum').textContent = `Used ${clock(test.used)} of ${clock(test.dur)}` + (test.qs ? `, ${n} of ${test.qs} questions done` : '');
  const times = test.marks.map((m, i) => m - (i ? test.marks[i - 1] : 0));
  const rows = times.map((ms, i) => ['Q' + (i + 1), ms]);
  const rest = test.used - (n ? test.marks[n - 1] : 0);
  if (test.qs && rest >= 1000) rows.push([n < test.qs ? 'Q' + (n + 1) : 'Check', rest]);
  const max = Math.max(1, ...rows.map(r => r[1]));
  $('list').replaceChildren(...rows.map(([name, ms]) => {
    const li = document.createElement('li'), a = document.createElement('span'), bar = document.createElement('div'),
          i = document.createElement('i'), b = document.createElement('span');
    a.textContent = name; b.textContent = clock(ms);
    bar.className = 'bar'; i.style.width = 100 * ms / max + '%'; bar.append(i);
    li.append(a, bar, b);
    return li;
  }));
}
$('again').onclick = () => { test = null; save(); show(); };

function keepOn() { if (window.genie) genie.screen.keepOn(!!test && !test.end && !test.pausedAt); }
function show() {
  armed = 0;
  $('setup').hidden = !!test;
  $('run').hidden = !test || !!test.end;
  $('done').hidden = !test || !test.end;
  scrollTo(0, 0);
  keepOn();
  if (!test) drawSetup(); else if (test.end) drawDone(); else tick();
}
setInterval(tick, 200);
document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
show();
