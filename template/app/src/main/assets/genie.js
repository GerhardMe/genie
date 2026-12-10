// window.genie: what an app can ask of the phone. Added by the shell to the top of every page.
//
// The shell exposes one native object per area (window.__genie_<area>); this file turns them
// into the API pages use, with real types (arrays and objects instead of JSON strings).
// Areas behind a capability (app.yml `capabilities:`) exist only when the app has it, so a page
// tests `if (genie.alarms)`. Outside the installed app (a plain browser) there is no window.genie.
// The reference is AGENTS.md → "window.genie".
(function () {
  'use strict';
  var N = function (area) { return window['__genie_' + area]; };
  var app = N('app');
  if (!app || window.genie) return;
  var parse = function (s) { try { return s ? JSON.parse(s) : null; } catch (e) { return null; } };
  var caps = parse(app.capabilities()) || [];

  var genie = {
    /** Capabilities from app.yml, e.g. ['internet', 'alarms']. */
    capabilities: caps,
    has: function (c) { return caps.indexOf(c) >= 0; },
    /** genie.on('resume', fn): resume, update, insets, back, home, alarm, intent. Returns an off() function. */
    on: function (event, fn) {
      addEventListener('genie:' + event, fn);
      return function () { removeEventListener('genie:' + event, fn); };
    },

    app: {
      version: { code: app.versionCode(), name: app.versionName() },
      /** Newest version code the store knows of (from its last sync; works offline), or -1. */
      latest: function () { return app.latest(); },
      updateAvailable: function () { return app.latest() > genie.app.version.code; },
      /** What the newer releases are about: [{versionCode, versionName, text}], newest first; [] if none said. */
      notes: function () { return parse(app.notes()) || []; },
      /** The update banner (on by default; shown after the daily 17:00 check finds an update). false: the app shows its own. */
      banner: function (on) { bannerOn = on !== false; showBanner(); },
      openInStore: function () { return app.openStore(true); },
      openStore: function () { return app.openStore(false); },
      networkAllowed: function () { return app.networkAllowed(); },
      openSettings: function () { app.openSettings(); },
    },
  };

  var s = N('screen');
  genie.screen = {
    keepOn: function (on) { s.keepOn(!!on); },
    /** 0..1 for this window only; -1 returns to the system setting. */
    brightness: function (level) { s.brightness(+level); },
    showKeyboard: function () { s.showKeyboard(); },
    fullscreen: function (on) { full = !!on; s.fullscreen(full); showBanner(); },
    statusBar: function (visible) { s.statusBar(!!visible); },
    underStatusBar: function (on) { s.underStatusBar(!!on); },
    insetTop: function () { return s.insetTop(); },
    /** Only for colours the shell can't see (the bars normally follow the page); '' gives them back to the page. */
    barColor: function (css) { s.barColor(css ? String(css) : ''); if (!css) { sent = ''; changed(); } },
  };

  var d = N('device');
  genie.device = {
    battery: function () { return { level: d.battery(), charging: d.charging() }; },
    vibrate: function (ms) { return d.vibrate(Math.round(ms) || 1); },
    torchLevels: function () { return d.torchLevels(); },
    torch: function (level) { return d.torch(Math.round(+level) || 0); },
  };

  var m = N('media');
  genie.media = {
    volume: function () { return m.volume(); },
    setVolume: function (v) { m.setVolume(+v); },
    /** 'play' | 'pause' | 'toggle' | 'next' | 'previous', for whichever app played last. */
    key: function (name) { return m.key(String(name)); },
  };

  var al = N('alarms');
  if (al) genie.alarms = {
    /** [{id, at (epoch ms), label, kind?: 'notify', text?}]; the earliest future one is armed. */
    set: function (list) { return al.set(JSON.stringify(list || [])); },
    ringing: function () { return parse(al.ringing()); },
    done: function () { al.done(); },
    access: function () { return parse(al.access()) || {}; },
    fix: function (key) { al.fix(String(key)); },
    /** Another app's SET_ALARM / SET_TIMER / SHOW_ALARMS request, once, or null. */
    request: function () { return parse(al.request()); },
  };

  var l = N('launcher');
  if (l) genie.launcher = {
    apps: function () { return parse(l.apps()) || []; },
    iconUrl: function (pkg) { return '/__icon/' + pkg + '.png'; },
    launch: function (pkg, activity) { return l.launch(pkg, activity); },
    appInfo: function (pkg) { l.appInfo(pkg); },
    homeSettings: function () { l.homeSettings(); },
    expandNotifications: function () { return l.expandNotifications(); },
  };

  var st = N('store');
  if (st) genie.store = {
    /** {id (Genie's), name, description, loading, error, checked, self, apps: [{id, name, summary, description, versionName,
     *  versionCode, size, internet, capabilities, installed (-1 = not), busy, error, icon}]}. Re-read on 'store'. */
    state: function () { return parse(st.state()) || { apps: [] }; },
    refresh: function () { st.refresh(); },
    /** Install or update (Genie's own id updates Genie). '' = started, else 'network' or 'permission'. */
    install: function (id) { return st.install(String(id)); },
    open: function (id) { return st.open(String(id)); },
    uninstall: function (id) { st.uninstall(String(id)); },
    /** The app another app asked to show (genie.app.openInStore), once, or null. Fires 'open'. */
    pending: function () { return st.pending() || null; },
    /** null when online, else {problem, title, message}. */
    network: function () { return parse(st.network()); },
    networkSettings: function (which) { st.networkSettings(which === 'roaming' ? 'roaming' : 'internet'); },
    allowInstalls: function () { st.allowInstalls(); },
  };

  window.genie = Object.freeze(genie);

  // ---- the update banner
  // Apps: once a day, at 17:00 (or the first time the app is open after it), the app looks whether the
  // store knows a newer version of it whose last change is more than an hour old. If so, it shows a
  // banner at the top until the app is updated or the owner taps × (then it stays away until a later
  // daily check finds a newer version). Notes of the newer releases (commits with "Update-note: …")
  // are listed in it. Genie keeps the older rule: a banner whenever a release with a note turns up.
  // Hidden while the app is fullscreen (e.g. an alarm ringing).
  var bannerOn = true, full = false, host = null;
  var CHECK_HOUR = 17, SETTLE = 3600000, HOUR_MS = 3600000;
  var store = function (k, v) {
    try { if (v === undefined) return +localStorage.getItem('genie.banner.' + k) || 0; localStorage.setItem('genie.banner.' + k, v); } catch (e) { return 0; }
  };
  // Today's check moment (17:00, epoch ms), or 0 before it: the check is never made up for in the morning.
  function slot(now) {
    var d = new Date(now); d.setHours(CHECK_HOUR, 0, 0, 0);
    return d.getTime() <= now ? d.getTime() : 0;
  }
  // The version the banner offers (0: none). Decided once a day, by the first look from 17:00 on; the
  // store's sync that opening an app starts may still correct it during the first half minute.
  function offered() {
    var now = Date.now(), s = slot(now), mine = genie.app.version.code;
    var fresh = store('checkedAt') > now - 30000 && store('checkedAt') <= now;
    if (s && (store('slot') !== s || fresh)) {
      var latest = genie.app.latest();                                  // version code = commit time in minutes
      var found = latest > mine && now - latest * 60000 >= SETTLE ? latest : 0;
      if (store('slot') !== s) store('checkedAt', now);
      store('slot', s); store('found', found);
    }
    var f = store('found');
    return f > mine ? f : 0;
  }
  function wanted() {
    if (!bannerOn || full) return null;
    var notes = genie.app.notes();
    if (genie.has('store')) {
      var top = notes.length ? notes[0].versionCode : 0;
      return top ? { version: top, notes: notes } : null;
    }
    var v = offered();
    if (!v) return null;
    return { version: v, notes: notes.filter(function (n) { return n.versionCode <= v; }) };
  }
  function showBanner() {
    var w = wanted();
    if (!w || store('dismissed') >= w.version) { if (host) host.hidden = true; return; }
    if (!host) {
      host = document.createElement('genie-update');
      var root = host.attachShadow({ mode: 'open' });
      root.innerHTML = '<style>' +
        ':host{all:initial;position:fixed;z-index:2147483647;left:12px;right:12px;display:block}' +
        ':host([hidden]){display:none}' +
        '.b{display:flex;gap:10px;align-items:flex-start;max-width:520px;margin:0 auto;padding:12px 8px 12px 16px;border-radius:14px;' +
        'font:14px/1.4 system-ui,sans-serif;color:#1f2328;background:rgba(255,255,255,.97);box-shadow:0 4px 24px rgba(0,0,0,.18);' +
        'border:1px solid rgba(0,0,0,.08)}' +
        '@media (prefers-color-scheme:dark){.b{color:#e6e8eb;background:rgba(32,35,40,.97);border-color:rgba(255,255,255,.1)}}' +
        '.t{flex:1;min-width:0}.h{font-weight:600}.n{opacity:.8;margin-top:2px}.n div+div{margin-top:4px}' +
        'button{font:inherit;color:inherit;border:0;background:none;cursor:pointer;min-height:40px}' +
        '.u{font-weight:600;padding:0 14px;border-radius:20px;background:rgba(127,127,127,.16)}' +
        '.x{width:40px;font-size:20px;opacity:.6}</style>' +
        '<div class="b" role="status"><div class="t"><div class="h">Update available</div><div class="n"></div></div>' +
        '<button class="u">Update</button><button class="x" aria-label="Not now">×</button></div>';
      root.querySelector('.u').onclick = function () { genie.app.openInStore(); };
      root.querySelector('.x').onclick = function () { store('dismissed', host.dataset.newest); host.hidden = true; };
      document.documentElement.appendChild(host);
    }
    var list = host.shadowRoot.querySelector('.n');
    list.textContent = '';
    var texts = w.notes.slice(0, 3).map(function (n) { return n.text; });
    if (!texts.length) texts = ['A new version is ready.'];
    texts.forEach(function (t) { var d = document.createElement('div'); d.textContent = t; list.appendChild(d); });
    host.dataset.newest = w.version;
    host.style.top = (10 + genie.screen.insetTop()) + 'px';
    host.hidden = false;
  }
  // While the app stays open across 17:00, check then too (timers pause in the background; resume covers that).
  var timer = 0;
  function schedule() {
    clearTimeout(timer);
    var t = new Date(); t.setHours(CHECK_HOUR, 0, 0, 0);
    var next = t.getTime() > Date.now() ? t.getTime() : t.getTime() + 24 * HOUR_MS;
    timer = setTimeout(function () { showBanner(); schedule(); }, Math.min(next - Date.now() + 1000, 6 * HOUR_MS));
  }
  // After the page's own scripts (which may turn it off), and again when the app comes back or the store learns more.
  addEventListener('DOMContentLoaded', function () { setTimeout(showBanner, 0); schedule(); });
  addEventListener('genie:update', showBanner);
  addEventListener('genie:resume', function () { showBanner(); schedule(); });
  addEventListener('genie:insets', function () { if (host && !host.hidden) showBanner(); });

  // The system bars take the colours at the page's top and bottom edges (a theme-color meta wins for the
  // top), so they look like part of the app, and they simply follow the page: when anything on it changes,
  // the edges are read again, and on every frame while a colour on the page fades, so the bars fade with it
  // exactly (same speed, same curve). genie.screen.barColor(css) overrides this; barColor('') gives it back.
  function shows(v) { return !!v && v !== 'transparent' && !/^rgba\(.*,\s*0\)$/.test(v); }   // rgb(0, 0, 0) shows
  function bg(el) {
    for (; el && el.nodeType === 1; el = el.parentElement) {
      var v = getComputedStyle(el).backgroundColor;
      if (shows(v)) return v;
    }
    var b = getComputedStyle(document.body || document.documentElement).backgroundColor;
    return shows(b) ? b : '';
  }
  function at(y) {
    var xs = [innerWidth / 2, 8, innerWidth - 8];
    for (var i = 0; i < xs.length; i++) {
      var e = document.elementFromPoint(xs[i], y);
      if (e && e.tagName !== 'CANVAS') { var c = bg(e); if (c) return c; }
    }
    return document.body ? bg(document.body) : '';
  }
  var sent = '';
  function pick() {
    var top = '', ms = document.querySelectorAll('meta[name=theme-color]');
    for (var i = 0; i < ms.length; i++) if (!ms[i].media || matchMedia(ms[i].media).matches) { top = ms[i].content; break; }
    if (!top) top = at(1);
    var bot = at(innerHeight - 2) || top;
    if (top && top + bot !== sent) { sent = top + bot; s.autoBarColor(String(top), String(bot)); }
  }
  // Is a colour fading anywhere on the page (a background or an opacity transition)?
  function fading() {
    try {
      var an = document.getAnimations();
      for (var i = 0; i < an.length; i++) {
        var p = an[i].transitionProperty;
        if ((p === 'background-color' || p === 'opacity') && an[i].playState === 'running') return true;
      }
    } catch (e) {}
    return false;
  }
  var ticking = false;
  function tick() { pick(); if (fading()) requestAnimationFrame(tick); else ticking = false; }
  function changed() { if (!ticking && document.body) { ticking = true; requestAnimationFrame(tick); } }
  new MutationObserver(changed).observe(document.documentElement,
    { attributes: true, attributeFilter: ['class', 'style', 'hidden'], childList: true, subtree: true });
  addEventListener('transitionrun', changed);
  addEventListener('load', changed);
  addEventListener('hashchange', changed);
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', changed);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) { sent = ''; changed(); } });
})();
