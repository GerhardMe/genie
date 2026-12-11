#!/usr/bin/env python3
"""Open apps the way the phone does and report problems.

Each app is served from https://appassets.androidplatform.net/ with the shell's genie.js added to
the top of every page, on top of a stand-in for the native side (every call is recorded and
answered with a plausible value), so window.genie and the app's capabilities behave as in the
installed app. Renders at 412x860 in light and dark, saves screenshots and fails on console errors.

  python scripts/check.py                 # every app
  python scripts/check.py time toolbox    # some apps
  python scripts/check.py genie           # Genie itself (genie/web, with a sample store)
  A native app (app.yml `native: true`) is checked only through its page, if it has one.
  OUT=/tmp/shots python scripts/check.py  # where screenshots go (default: build/check/)

Needs: pip install playwright pyyaml && playwright install chromium
"""
from __future__ import annotations

import base64
import json
import mimetypes
import os
import re
import sys
from pathlib import Path

import yaml
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))   # build.py, for Genie

ROOT = Path(__file__).resolve().parent.parent
HOST = "https://appassets.androidplatform.net"
GENIE_JS = ROOT / "template" / "app" / "src" / "main" / "assets" / "genie.js"
ICON = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mN89+7dfwAJiAPhP1VDsgAAAABJRU5ErkJggg==")  # 1px grey

# Stand-in for the shell's native objects (MainActivity and the *Api classes). Same method names,
# return values in the same shapes; every call lands in window.__genieCalls.
NATIVE = r"""
(caps => {
  const calls = window.__genieCalls = [];
  const api = (area, methods) => {
    const o = {};
    for (const [name, ret] of Object.entries(methods))
      o[name] = (...args) => { calls.push(area + '.' + name + '(' + args.map(a => JSON.stringify(a)).join(', ') + ')');
                               return typeof ret === 'function' ? ret(...args) : ret; };
    window['__genie_' + area] = o;
    return o;
  };
  api('app', { capabilities: JSON.stringify(caps), versionCode: 1, versionName: 'check', latest: 1, notes: '[]',
               openStore: true, networkAllowed: caps.includes('internet'), openSettings: undefined });
  api('screen', { keepOn: undefined, brightness: undefined, showKeyboard: undefined, fullscreen: undefined,
                  statusBar: undefined, underStatusBar: undefined, insetTop: 0, barColor: undefined, autoBarColor: undefined });
  api('device', { battery: 80, charging: false, vibrate: true, torchLevels: 1, torch: true });
  api('media', { volume: 0.5, setVolume: undefined, key: true });
  if (caps.includes('alarms')) api('alarms', { set: true, ringing: '', done: undefined,
    access: '{"notifications":true,"fullScreen":true,"exact":true}', fix: undefined, request: '' });
  if (caps.includes('launcher')) api('launcher', { apps: JSON.stringify([
      { pkg: 'org.example.mail', activity: 'Main', label: 'Mail' }, { pkg: 'org.example.maps', activity: 'Main', label: 'Maps' }]),
    launch: true, appInfo: undefined, homeSettings: undefined, expandNotifications: false });
  if (caps.includes('store')) {
    // A sample store: tests may replace window.__storeState and dispatch genie:store.
    const app = (id, name, summary, installed, versionCode, extra) => Object.assign({ id: 'org.example.' + id, name, summary,
      description: summary + '. A longer description for the details sheet.', versionName: '2026.12.09-2040', versionCode,
      size: 1834000, internet: false, capabilities: [], installed, busy: null, error: null, icon: '/__store/icon/' + id + '.png',
      notes: versionCode > Math.max(installed, 0) ? [{ versionCode, versionName: '2026.12.09-2040', text: 'What this release is about.' }] : [] }, extra);
    window.__storeState = { id: 'org.example.genie', name: 'Genie', description: 'A personal app store', loading: false, error: null,
      checked: Date.now(), self: app('genie', 'Genie', 'The store', 5, 6),
      apps: [app('time', 'Time', 'A quiet clock', 10, 10), app('toolbox', 'Toolbox', 'Offline tools and games for two', 8, 9),
             app('taters', 'Taters', 'Every way to cook a potato', -1, 3),
             app('fishtank', 'Fishtank', 'A home screen where your apps float as bubbles', 1, 2, { busy: 'Downloading 40%' })] };
    api('store', { state: () => JSON.stringify(window.__storeState), refresh: undefined, install: '', open: true, uninstall: undefined,
                   pending: '', network: '', networkSettings: undefined, allowInstalls: undefined });
  }
})(CAPS);
"""


def with_genie(html: bytes) -> bytes:
    """The shell's MainActivity.withGenie: the genie.js tag right after <head>, else <html> or the doctype."""
    start, at = html[:4096].lower(), 0
    for tag in (b"<head", b"<html", b"<!doctype"):
        m = re.search(re.escape(tag) + rb"[>\s]", start)
        end = start.find(b">", m.start()) if m else -1
        if end >= 0:
            at = end + 1
            break
    return html[:at] + b'<script src="/__genie.js"></script>' + html[at:]


def check(page_factory, app: Path, out: Path) -> list[str]:
    if app.name == "genie":   # the store app: store.yml instead of app.yml, its brand.css from there
        import build
        caps, web, extra = ["store"], ROOT / "genie" / "web", {"/brand.css": build.brand_css(build.load_store()).encode()}
    else:
        meta = yaml.safe_load((app / "app.yml").read_text()) or {}
        caps, web, extra = list(meta.get("capabilities") or []), app / "web", {}
        if meta.get("source"):   # web/ from another repo: fetched as the build does
            import build
            web, _, _ = build.fetch_source({**meta, "slug": app.name})
        if meta.get("native") and not (web / "index.html").is_file():
            print(f"- {app.name}: native, no page to open (its Java is compiled by the build)")
            return []
    # `threads`: served cross-origin isolated, as MainActivity.serve does
    isolated = {"Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "require-corp"} \
        if "threads" in caps else {}
    problems = []
    for scheme in ("light", "dark"):
        page = page_factory(scheme)
        page.add_init_script(NATIVE.replace("CAPS", json.dumps(caps)))

        def serve(route, _request):
            path = route.request.url.split(HOST, 1)[1].split("?")[0].split("#")[0] or "/"
            if path == "/__genie.js":
                return route.fulfill(body=GENIE_JS.read_bytes(), content_type="text/javascript", headers=isolated)
            if path.startswith("/__icon/") and "launcher" in caps or path.startswith("/__store/icon/") and "store" in caps:
                return route.fulfill(body=ICON, content_type="image/png")   # LauncherApi / StoreApi.serveIcon
            if path in extra:
                return route.fulfill(body=extra[path], content_type=mimetypes.guess_type(path)[0])
            if path.endswith("/"):
                path += "index.html"
            f = (web / path.lstrip("/")).resolve()
            if web.resolve() not in f.parents or not f.is_file():
                return route.fulfill(status=404, body="Not Found")
            body = f.read_bytes()
            ctype = mimetypes.guess_type(f.name)[0] or "application/octet-stream"
            if ctype == "text/html":
                body = with_genie(body)
            return route.fulfill(body=body, content_type=ctype, headers=isolated)

        page.route(HOST + "/**", serve)
        page.route(lambda url: not url.startswith(HOST), lambda route: route.abort())   # offline, like the phone
        errors = []
        page.on("console", lambda m: m.type == "error" and errors.append(m.text))
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(HOST + "/index.html")
        page.wait_for_timeout(1200)
        page.evaluate("window.dispatchEvent(new Event('genie:resume'))")
        page.wait_for_timeout(300)
        shot = out / f"{app.name}-{scheme}.png"
        page.screenshot(path=str(shot))
        if not page.evaluate("!!window.genie"):
            errors.append("window.genie is missing")
        calls = page.evaluate("window.__genieCalls.length")
        # Blocked network requests (the app is offline on the phone) are expected, not errors.
        errors = [e for e in errors if "ERR_FAILED" not in e and "net::" not in e]
        problems += [f"{app.name} ({scheme}): {e}" for e in errors]
        print(f"  {app.name:<12} {scheme:<5} {'ok' if not errors else 'ERRORS'}  ({calls} genie calls)  {shot}")
        page.close()
    return problems


def main() -> int:
    names = sys.argv[1:] or ["genie"] + sorted(p.parent.name for p in (ROOT / "apps").glob("*/app.yml"))
    out = Path(os.environ.get("OUT", ROOT / "build" / "check"))
    out.mkdir(parents=True, exist_ok=True)
    problems = []
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        # A fresh context per page: every app has the same origin, so they must not share storage.
        new_page = lambda scheme: browser.new_context(viewport={"width": 412, "height": 860}, device_scale_factor=2,
                                                      color_scheme=scheme, has_touch=True, is_mobile=True).new_page()
        for name in names:
            problems += check(new_page, ROOT / ("genie" if name == "genie" else "apps/" + name), out)
        browser.close()
    for p in problems:
        print("✗", p)
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
