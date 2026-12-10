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
      /** The update banner (on by default; it appears only for releases with a note). false: the app shows its own. */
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
    /** The placed widget's size in dp, {w, h}, or null if none is on the home screen yet. */
    placed: function () { return parse(w.placed()); },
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
  // When a release says what it is about (a commit with "Update-note: …"), every app shows its notes
  // at the top, with Update (opens the store on this app) and × (hidden until a newer note).
  // Releases without a note show nothing. Hidden while the app is fullscreen (e.g. an alarm ringing).
  var bannerOn = true, full = false, host = null;
  var KEY = 'genie.banner.dismissed';
  var dismissed = function (v) { try { if (v === undefined) return +localStorage.getItem(KEY) || 0; localStorage.setItem(KEY, v); } catch (e) { return 0; } };
  function showBanner() {
    var notes = bannerOn && !full ? genie.app.notes() : [];
    var newest = notes.length ? notes[0].versionCode : 0;
    if (!newest || dismissed() >= newest) { if (host) host.hidden = true; return; }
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
      root.querySelector('.x').onclick = function () { dismissed(host.dataset.newest); host.hidden = true; };
      document.documentElement.appendChild(host);
    }
    var list = host.shadowRoot.querySelector('.n');
    list.textContent = '';
    notes.slice(0, 3).forEach(function (n) { var d = document.createElement('div'); d.textContent = n.text; list.appendChild(d); });
    host.dataset.newest = newest;
    host.style.top = (10 + genie.screen.insetTop()) + 'px';
    host.hidden = false;
  }
  // After the page's own scripts (which may turn it off), and again when the app comes back or the store learns more.
  addEventListener('DOMContentLoaded', function () { setTimeout(showBanner, 0); });
  addEventListener('genie:update', showBanner);
  addEventListener('genie:resume', showBanner);
  addEventListener('genie:insets', function () { if (host && !host.hidden) showBanner(); });

  // The system bars take the colours at the page's top and bottom edges (a theme-color meta wins
  // for the top), so they look like part of the app. genie.screen.barColor() overrides this.
  // a colour that shows: not 'transparent' and not rgba(…, 0) (but rgb(0, 0, 0), black, does show)
  function shows(v) { return !!v && v !== 'transparent' && !/^rgba\(.*,\s*0\)$/.test(v); }
  // An element's background colour, or where it is heading: while a CSS transition runs, the computed value
  // is somewhere in between, and the bars should fade to the end colour in step with the page, not chase it.
  function colorOf(el) {
    var v = getComputedStyle(el).backgroundColor;
    try {
      var an = el.getAnimations ? el.getAnimations() : [];
      for (var i = 0; i < an.length; i++) {
        if (an[i].transitionProperty !== 'background-color' || an[i].playState !== 'running') continue;
        var k = an[i].effect.getKeyframes(), end = k[k.length - 1];
        if (end && end.backgroundColor) v = end.backgroundColor;
      }
    } catch (e) {}
    return v;
  }
  function bg(el) {
    for (; el && el.nodeType === 1; el = el.parentElement) {
      var v = colorOf(el);
      if (shows(v)) return v;
    }
    var b = colorOf(document.body || document.documentElement);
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
  // A page that recolours itself (a class or style on <html> or <body>, e.g. its own night theme)
  // gets its bars recoloured too: just after the change, and again when a colour transition is done.
  var soon = 0;
  var changed = function () { clearTimeout(soon); soon = setTimeout(pick, 30); };   // once the transition has begun
  new MutationObserver(changed).observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style'] });
  addEventListener('DOMContentLoaded', function () {
    new MutationObserver(changed).observe(document.body, { attributes: true, attributeFilter: ['class', 'style'] });
  });
  addEventListener('transitionend', function (e) { if (e.target === document.body || e.target === document.documentElement) changed(); });
  addEventListener('hashchange', later(120));
  document.addEventListener('visibilitychange', function () { if (!document.hidden) setTimeout(pick, 60); });
})();
