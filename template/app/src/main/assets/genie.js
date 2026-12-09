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
    fullscreen: function (on) { s.fullscreen(!!on); },
    statusBar: function (visible) { s.statusBar(!!visible); },
    underStatusBar: function (on) { s.underStatusBar(!!on); },
    insetTop: function () { return s.insetTop(); },
    barColor: function (css) { s.barColor(String(css)); },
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

  var w = N('widget');
  if (w) genie.widget = {
    /** {light:{fg}, dark:{fg}, theme: 'system'|'light'|'dark'|'schedule', schedule:{dark:'23:00', light:'07:00'}, h24, date, color} */
    set: function (config) { w.set(JSON.stringify(config || {})); },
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

  // The system bars take the colours at the page's top and bottom edges (a theme-color meta wins
  // for the top), so they look like part of the app. genie.screen.barColor() overrides this.
  function bg(el) {
    for (; el && el.nodeType === 1; el = el.parentElement) {
      var v = getComputedStyle(el).backgroundColor;
      if (v && v !== 'transparent' && !/,\s*0\)$/.test(v)) return v;
    }
    var b = getComputedStyle(document.body || document.documentElement).backgroundColor;
    return b && b !== 'transparent' && !/,\s*0\)$/.test(b) ? b : '';
  }
  function at(y) {
    var xs = [innerWidth / 2, 8, innerWidth - 8];
    for (var i = 0; i < xs.length; i++) {
      var e = document.elementFromPoint(xs[i], y);
      if (e && e.tagName !== 'CANVAS') { var c = bg(e); if (c) return c; }
    }
    return document.body ? bg(document.body) : '';
  }
  function pick() {
    var top = '', ms = document.querySelectorAll('meta[name=theme-color]');
    for (var i = 0; i < ms.length; i++) if (!ms[i].media || matchMedia(ms[i].media).matches) { top = ms[i].content; break; }
    if (!top) top = at(1);
    var bot = at(innerHeight - 2) || top;
    if (top) s.autoBarColor(String(top), String(bot));
  }
  var later = function (ms) { return function () { setTimeout(pick, ms); }; };
  addEventListener('load', function () { pick(); setTimeout(pick, 300); setTimeout(pick, 1500); });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', later(60));
  addEventListener('hashchange', later(120));
  document.addEventListener('visibilitychange', function () { if (!document.hidden) setTimeout(pick, 60); });
})();
