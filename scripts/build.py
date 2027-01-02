#!/usr/bin/env python3
"""Build every app in apps/, turn them into a signed F-Droid repo, and render the website.

Output: _site/              -> published to GitHub Pages
          index.html        -> landing page (add-repo button, QR code, app list)
          repo/             -> the F-Droid repository the store app reads

Environment:
  SITE_URL            public base URL of the site (default: derived from GITHUB_REPOSITORY)
  KEYSTORE_PATH       PKCS12 keystore used to sign the APKs and the repo index
  KEYSTORE_PASSWORD   its password (store and key)
  KEY_ALIAS           key alias inside the keystore (default: store)
  ONLY_APPS           optional comma-separated app folder names to build (debugging)
  SKIP_ANDROID=1      skip Gradle and fdroid (lets you preview the site without an SDK)
"""
from __future__ import annotations

import datetime as dt
import hashlib
import html
import json
import os
import re
import shutil
import subprocess
import sys
import textwrap
from pathlib import Path
from xml.sax.saxutils import escape as xml_escape

import yaml
from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parent.parent
APPS = ROOT / "apps"
TEMPLATE = ROOT / "template"
GENIE = ROOT / "genie"   # the store app: its pages (genie/web) on the shared shell, branded from store.yml
WORK = ROOT / "build"
SITE = ROOT / "_site"
SOURCES = ROOT / ".sources"   # apps whose web/ comes from another repo (`source:` in app.yml), fetched here
FDROID = WORK / "fdroid"

ID_RE = re.compile(r"^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$")
SKIP_ANDROID = os.environ.get("SKIP_ANDROID") == "1"


def log(msg: str) -> None:
    print(msg, flush=True)


def run(cmd: list[str], **kw) -> subprocess.CompletedProcess:
    log("$ " + " ".join(cmd))
    return subprocess.run(cmd, check=True, **kw)


# ---------------------------------------------------------------- store config

def load_store() -> dict:
    store = yaml.safe_load((ROOT / "store.yml").read_text()) or {}
    gh_repo = os.environ.get("GITHUB_REPOSITORY", "")
    owner, _, repo = gh_repo.partition("/")
    store.setdefault("name", "My Store")
    store.setdefault("description", "A personal app store.")
    store.setdefault("author", owner or "me")
    store.setdefault("license", "MIT")
    site = os.environ.get("SITE_URL") or store.get("site_url")
    if not site:
        if not owner:
            site = "http://localhost:8000/"
        elif repo.lower() == f"{owner.lower()}.github.io":
            site = f"https://{owner.lower()}.github.io/"
        else:
            site = f"https://{owner.lower()}.github.io/{repo}/"
    store["site_url"] = site.rstrip("/") + "/"
    store["repo_url"] = store["site_url"] + "repo"
    store["source_url"] = f"https://github.com/{gh_repo}" if gh_repo else ""
    store.setdefault("id", "")
    if not ID_RE.match(store["id"]):
        raise SystemExit(f"store.yml: 'id' must be a package name like com.example.store, got {store['id']!r}")
    store.setdefault("color", "#4f46e5")
    store.setdefault("icon", store["name"][:1].upper())
    store["folder"] = ROOT
    store["apk_name"] = re.sub(r"[^a-z0-9]+", "-", store["name"].lower()).strip("-") + ".apk"
    store["versionCode"], store["versionName"] = version_for(GENIE, ["store.yml", *shell_paths(["store"])])
    return store


# ---------------------------------------------------------------- apps

def load_apps() -> list[dict]:
    only = {a.strip() for a in os.environ.get("ONLY_APPS", "").split(",") if a.strip()}
    apps, seen = [], set()
    for yml in sorted(APPS.glob("*/app.yml")):
        folder = yml.parent
        if only and folder.name not in only:
            continue
        meta = yaml.safe_load(yml.read_text()) or {}
        meta["folder"] = folder
        meta["slug"] = folder.name
        meta.setdefault("name", folder.name.replace("-", " ").title())
        meta.setdefault("summary", "")
        meta.setdefault("description", meta["summary"])
        meta.setdefault("categories", ["Other"])
        meta.setdefault("color", "#4f46e5")
        meta.setdefault("background", "#121212")
        old = [k for k in ("internet", "microphone", "alarms", "launcher", "widget") if k in meta]
        if old:
            raise SystemExit(f"{yml}: {', '.join(old)} moved into `capabilities: [...]`")
        meta["capabilities"] = list(meta.get("capabilities") or [])
        unknown = [c for c in meta["capabilities"] if c not in CAPABILITIES or c in APP_ONLY]
        if unknown:
            raise SystemExit(f"{yml}: unknown capabilities {unknown}; known: {', '.join(set(CAPABILITIES) - APP_ONLY)}")
        meta["internet"] = "internet" in meta["capabilities"]
        meta.setdefault("icon", meta["name"][:1].upper())
        if meta.get("orientation") not in (None, "landscape", "portrait"):
            raise SystemExit(f"{yml}: orientation must be landscape or portrait, got {meta['orientation']!r}")
        app_id = meta.get("id", "")
        if not ID_RE.match(app_id):
            raise SystemExit(f"{yml}: 'id' must be a package name like com.example.app, got {app_id!r}")
        if app_id in seen or app_id == (yaml.safe_load((ROOT / "store.yml").read_text()) or {}).get("id"):
            raise SystemExit(f"{yml}: duplicate id {app_id}")
        seen.add(app_id)
        meta["native"] = bool(meta.get("native"))
        if meta["native"]:
            wrong = [c for c in meta["capabilities"] if c not in NATIVE_CAPS]
            if wrong:
                raise SystemExit(f"{yml}: a native app can't have {wrong} (it may have {', '.join(sorted(NATIVE_CAPS))})")
        fetched = 0
        meta["web"], meta["android"] = folder / "web", folder / "android"
        if meta.get("source"):
            try:
                web, fetched, android = fetch_source(meta)
                meta["web"] = web
                if android:
                    meta["android"] = android
            except SourceError as e:   # reported as this app's failure; the others still publish
                meta["source_error"] = str(e)
        if not (meta["web"] / "index.html").is_file():
            if not meta["native"] and not meta.get("source_error"):
                raise SystemExit(f"{folder}: missing web/index.html")
            meta["web"] = None   # a native app without a page: no WebView shell at all
        if meta["native"] and not meta.get("source_error"):
            check_native(meta, yml)
        meta["shared"] = shared_paths(meta)
        meta["versionCode"], meta["versionName"] = version_for(folder, meta["shared"], fetched)
        apps.append(meta)
    return apps


# Parts of the shell that only apps with a capability use: a change to one updates only those apps
# (and only they show its note). Everything else in template/ is every app's.
SHELL = "template/app/src/main/java/store/shell/"
CAP_FILES = {
    "alarms": ["Alarms.java", "AlarmsApi.java"],
    "launcher": ["LauncherApi.java"],
    "store": ["StoreApi.java", "Store.java", "Installer.java", "InstallReceiver.java", "VersionProvider.java", "Net.java"],
}


# What native apps share (template/native/java, e.g. Genie.java): only they use it, so a change there
# updates only them. Web apps' shell is template/ without it.
NATIVE_DIR = "template/native"
# What every app has, native or not: HandOver, which gives what an app has saved to the one that replaces it.
SHARED_DIR = "template/shared"
# A native app without a page is built from the template without the web shell (WebView, genie.js,
# the *Api classes): these are the only parts of template/ it uses, so the web shell's changes don't update it.
NATIVE_SHELL = ["template/build.gradle.kts", "template/settings.gradle.kts", "template/gradle.properties",
                "template/app/build.gradle.kts", "template/app/src/main/res", NATIVE_DIR, SHARED_DIR]
# What a native app may ask for: these only add permissions and what the app may see; its own code does the rest.
NATIVE_CAPS = {"internet", "microphone", "location", "launcher"}


def shell_paths(caps: list[str], native: bool = False) -> list[str]:
    """The web shell as git pathspecs for an app with these capabilities: template/ without the others'
    parts (and without the native apps' part, unless it is a native app with a page)."""
    out = ["template", *[f":(exclude){SHELL}{f}" for c, fs in CAP_FILES.items() if c not in caps for f in fs]]
    return out if native else [*out, f":(exclude){NATIVE_DIR}"]


def shared_paths(meta: dict) -> list[str]:
    """The parts of template/ an app is built from, as git pathspecs: a change to them updates it."""
    if not meta.get("native"):
        return shell_paths(meta["capabilities"])
    return shell_paths(meta["capabilities"], native=True) if meta.get("web") else list(NATIVE_SHELL)


def in_paths(path: str, specs: list[str]) -> bool:
    """Whether a file is matched by pathspecs like those above (folders or files, and :(exclude)s)."""
    under = lambda f, d: f == d or f.startswith(d.rstrip("/") + "/")
    inc = [s for s in specs if not s.startswith(":(")]
    exc = [s.split(")", 1)[1] for s in specs if s.startswith(":(exclude)")]
    return any(under(path, d) for d in inc) and not any(under(path, d) for d in exc)


def version_for(folder: Path, shared: list[str] | None = None, newer: int = 0) -> tuple[int, str]:
    """Version = time of the last commit touching the app (or the shared template).

    Monotonic without anyone bumping numbers by hand: every change to an app, or to
    the shell all apps share, becomes an update on the phone. `newer`: the time of the
    commit an app's fetched web/ comes from (`source:`), when that is later.
    """
    paths = [str(folder.relative_to(ROOT)), *(shared if shared is not None else ["template"])]
    try:
        out = subprocess.run(["git", "log", "-1", "--format=%ct", "--", *paths],
                             cwd=ROOT, capture_output=True, text=True, check=True).stdout.strip()
        ts = int(out) if out else 0
    except (subprocess.CalledProcessError, FileNotFoundError):
        ts = 0
    if ts == 0:  # uncommitted / no git: use now
        ts = int(dt.datetime.now(dt.timezone.utc).timestamp())
    ts = max(ts, newer)
    when = dt.datetime.fromtimestamp(ts, dt.timezone.utc)
    return ts // 60, when.strftime("%Y.%m.%d-%H%M")


# ---------------------------------------------------------------- apps from other repos
# An app's web/ may come from another repo (e.g. a private one whose sources should stay out of
# this public store): `source:` in app.yml names it, and the build fetches it instead of reading
# apps/<slug>/web/. Only the built page is fetched; the APK and site stay as public as any app's.
#
#   source:
#     repo: owner/name     # GitHub repo
#     ref: dist            # branch, tag or commit (default: the default branch)
#     path: .              # the folder in it that holds index.html (default: the top)
#     android: android     # native apps: the folder in it with java/, res/, manifest.xml (default: apps/<slug>/android)
#
# A private repo is read with the token in SOURCE_TOKEN (the workflow's secret); without it, git's own
# credentials. The app's version is also at least the time of the fetched commit, so a new build
# there is an update on the phone.

class SourceError(Exception):
    pass


def fetch_source(meta: dict) -> tuple[Path, int, Path | None]:
    """Fetch an app's `source:` into .sources/<slug>/: its web folder, its commit's time and its android folder.
    A native app's page is optional (the web folder may then have no index.html)."""
    src = meta["source"]
    if isinstance(src, str):
        src = {"repo": src}
    repo, ref, sub = src.get("repo", ""), str(src.get("ref", "HEAD")), str(src.get("path", "."))
    if not re.fullmatch(r"[\w.-]+/[\w.-]+", repo):
        raise SourceError(f"source.repo must be owner/name, got {repo!r}")
    token = os.environ.get("SOURCE_TOKEN", "")
    url = f"https://{'x-access-token:' + token + '@' if token else ''}github.com/{repo}"
    dest = SOURCES / meta["slug"]
    shutil.rmtree(dest, ignore_errors=True)
    dest.mkdir(parents=True)
    git = lambda *a: subprocess.run(["git", "-C", str(dest), *a], capture_output=True, text=True,
                                    env={**os.environ, "GIT_TERMINAL_PROMPT": "0"})
    git("init", "-q")
    got = git("fetch", "-q", "--depth", "1", url, ref)
    if got.returncode != 0:
        err = got.stderr.replace(token, "***") if token else got.stderr
        hint = "" if token else " (a private repo needs the SOURCE_TOKEN secret)"
        raise SourceError(f"could not fetch {repo}@{ref}{hint}: {err.strip().splitlines()[-1] if err.strip() else 'git failed'}")
    git("-c", "advice.detachedHead=false", "checkout", "-q", "FETCH_HEAD")
    when = git("log", "-1", "--format=%ct", "FETCH_HEAD").stdout.strip()
    shutil.rmtree(dest / ".git", ignore_errors=True)
    when = int(when) if when.isdigit() else 0
    inside = lambda f: dest.resolve() in [f, *f.parents]
    web = (dest / sub).resolve()
    if not inside(web) or (not meta.get("native") and not (web / "index.html").is_file()):
        raise SourceError(f"{repo}@{ref}: no index.html in {sub!r}")
    android = None
    if src.get("android"):
        android = (dest / str(src["android"])).resolve()
        if not inside(android) or not android.is_dir():
            raise SourceError(f"{repo}@{ref}: no folder {src['android']!r}")
    return web, when, android


# ---------------------------------------------------------------- release notes
# A release may tell its users what changed: a line `Update-note: <text>` in the commit message.
# The shell's update banner (see genie.js; apps check once a day from 17:00) lists the notes of the
# releases newer than the installed one, and Genie lists them under "What's new".
# A note belongs to the apps whose folders the commit touches; a commit touching no app folder
# (the shell, Genie) speaks for every app. Genie's own notes come from commits touching genie/,
# store.yml or template/.

NOTE_RE = re.compile(r"^Update-note:[ \t]*(.+?)[ \t]*$", re.M | re.I)
MAX_NOTES = 10


def release_notes() -> list[tuple[int, str, set[str]]]:
    """Every commit with an Update-note, newest first: (commit time, note, files it touched)."""
    try:
        out = subprocess.run(["git", "log", "--format=%x1e%ct%x1f%B%x1f", "--name-only"],
                             cwd=ROOT, capture_output=True, text=True, check=True).stdout
    except (subprocess.CalledProcessError, FileNotFoundError):
        return []
    notes = []
    for rec in out.split("\x1e")[1:]:
        ts, body, files = (rec.split("\x1f") + ["", ""])[:3]
        found = NOTE_RE.findall(body)
        if found:
            notes.append((int(ts), " ".join(found), {f for f in files.split("\n") if f.strip()}))
    return notes


def notes_for(notes: list, folder: str, shared: list[str]) -> list[dict]:
    """The notes that speak for one app (folder like "apps/time") as [{versionCode, versionName, text}]:
    its own, and those of the shared parts it is built from (`shared`: pathspecs, see shared_paths)."""
    out = []
    in_dir = lambda f, d: f == d or f.startswith(d + "/")
    for ts, text, files in notes:
        mine = any(in_dir(f, folder) for f in files)
        general = (any(in_paths(f, shared) for f in files)
                   and not any(f.startswith("apps/") for f in files))
        if mine or general:
            when = dt.datetime.fromtimestamp(ts, dt.timezone.utc)
            out.append({"versionCode": ts // 60, "versionName": when.strftime("%Y.%m.%d-%H%M"), "text": text})
    return out[:MAX_NOTES]


# ---------------------------------------------------------------- icons

def hex_rgb(c: str) -> tuple[int, int, int]:
    c = c.lstrip("#")
    if len(c) == 3:
        c = "".join(ch * 2 for ch in c)
    return tuple(int(c[i:i + 2], 16) for i in (0, 2, 4))  # type: ignore[return-value]


def font(size: int) -> ImageFont.ImageFont:
    for f in ("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
              "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf"):
        if Path(f).exists():
            return ImageFont.truetype(f, size)
    return ImageFont.load_default(size=size)


def draw_glyph(img: Image.Image, text: str, size: int, fill) -> None:
    d = ImageDraw.Draw(img)
    f = font(size)
    w, h = img.size
    d.text((w / 2, h / 2), text, font=f, fill=fill, anchor="mm")


def struck(img: Image.Image, color=None) -> Image.Image:
    """The artwork (432px layer) with a line through it, and a little room along the line: this Genie and its apps are
    being replaced by the new one. The line is in template/shared, so a change to it updates every app."""
    line = Image.open(ROOT / SHARED_DIR / "line.png").convert("RGBA")
    room = line.getchannel("A").filter(ImageFilter.MaxFilter(21)).filter(ImageFilter.GaussianBlur(1))
    out = img.copy()
    out.putalpha(ImageChops.subtract(img.getchannel("A"), room))
    if color:   # themed icons have one colour
        line = Image.merge("RGBA", [Image.new("L", line.size, c) for c in color] + [line.getchannel("A")])
    return Image.alpha_composite(out, line)


def make_icons(meta: dict, res: Path) -> Image.Image:
    """Write an adaptive launcher icon into res/ and return a 512px store icon."""
    custom = meta["folder"] / "icon.png"
    color = hex_rgb(meta["color"])
    (res / "mipmap-anydpi-v26").mkdir(parents=True, exist_ok=True)
    (res / "mipmap-xxxhdpi").mkdir(parents=True, exist_ok=True)
    (res / "values").mkdir(parents=True, exist_ok=True)

    layered = meta.get("icon_foreground")
    if layered:
        # Proper adaptive icon: 108dp layers, artwork kept inside the central 66dp safe zone.
        base = meta["folder"]
        fg = struck(Image.open(base / layered).convert("RGBA").resize((432, 432), Image.LANCZOS))
        bg_file = meta.get("icon_background")
        bg = (Image.open(base / bg_file).convert("RGBA").resize((432, 432), Image.LANCZOS) if bg_file
              else Image.new("RGBA", (432, 432), color + (255,)))
        bg.save(res / "mipmap-xxxhdpi" / "ic_launcher_background.png")
        fg.save(res / "mipmap-xxxhdpi" / "ic_launcher_foreground.png")
        mono_file = meta.get("icon_monochrome")
        if mono_file:  # dedicated themed-icon layer; otherwise the foreground's silhouette is used
            struck(Image.open(base / mono_file).convert("RGBA").resize((432, 432), Image.LANCZOS), (255, 255, 255)).save(
                res / "mipmap-xxxhdpi" / "ic_launcher_monochrome.png")
        full = Image.alpha_composite(bg, fg).crop((50, 50, 382, 382)).resize((512, 512), Image.LANCZOS)
        mask = Image.new("L", (512, 512), 0)
        ImageDraw.Draw(mask).rectangle((0, 0, 511, 511), fill=255)  # square; pages round it by 2px
        store_icon = Image.new("RGBA", (512, 512), (0, 0, 0, 0))
        store_icon.paste(full, (0, 0), mask)
        store_icon.resize((192, 192), Image.LANCZOS).save(res / "mipmap-xxxhdpi" / "ic_launcher.png")
        background = "@mipmap/ic_launcher_background" if bg_file else "@color/ic_launcher_background"
        (res / "mipmap-anydpi-v26" / "ic_launcher.xml").write_text(textwrap.dedent("""\
            <?xml version="1.0" encoding="utf-8"?>
            <adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
                <background android:drawable="BACKGROUND"/>
                <foreground android:drawable="@mipmap/ic_launcher_foreground"/>
                <monochrome android:drawable="MONOCHROME"/>
            </adaptive-icon>
            """).replace("BACKGROUND", background).replace(
            "MONOCHROME", "@mipmap/ic_launcher_monochrome" if mono_file else "@mipmap/ic_launcher_foreground"))
        return store_icon

    if custom.is_file():
        src = Image.open(custom).convert("RGBA")
        fg = struck(src.resize((432, 432), Image.LANCZOS))
        monochrome = ""
        store_icon = fg.resize((512, 512), Image.LANCZOS)
    else:
        fg = Image.new("RGBA", (432, 432), (0, 0, 0, 0))
        draw_glyph(fg, meta["icon"], 150 if len(meta["icon"]) > 1 else 190, (255, 255, 255, 255))
        fg = struck(fg)
        monochrome = '\n    <monochrome android:drawable="@mipmap/ic_launcher_foreground"/>'
        store_icon = Image.alpha_composite(Image.new("RGBA", (432, 432), color + (255,)), fg).crop((50, 50, 382, 382)).resize((512, 512), Image.LANCZOS)

    fg.save(res / "mipmap-xxxhdpi" / "ic_launcher_foreground.png")
    store_icon.resize((192, 192), Image.LANCZOS).save(res / "mipmap-xxxhdpi" / "ic_launcher.png")
    (res / "mipmap-anydpi-v26" / "ic_launcher.xml").write_text(textwrap.dedent("""\
        <?xml version="1.0" encoding="utf-8"?>
        <adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
            <background android:drawable="@color/ic_launcher_background"/>
            <foreground android:drawable="@mipmap/ic_launcher_foreground"/>MONOCHROME
        </adaptive-icon>
        """).replace("MONOCHROME", monochrome))
    return store_icon


# ---------------------------------------------------------------- android build

def android_string(s: str) -> str:
    s = xml_escape(s).replace("\\", "\\\\").replace("'", "\\'").replace('"', '\\"')
    return ("\\" + s) if s.startswith(("@", "?")) else s


# ---------------------------------------------------------------- capabilities
# What an app may do beyond showing a page, from app.yml `capabilities: [...]`. Each one adds
# permissions and manifest parts here, and its genie.* area in the shell (MainActivity.can()).
# Adding a capability: one entry here, its *Api.java class in template/, its area in genie.js.

CAPABILITIES = {
    # Network access (fetch, the system browser opens links either way).
    "internet": {
        "permissions": ["INTERNET"],
    },
    # getUserMedia({audio: true}); Android asks the owner once.
    "microphone": {
        "permissions": ["RECORD_AUDIO", "MODIFY_AUDIO_SETTINGS"],
    },
    # navigator.geolocation (e.g. a "you are here" dot); Android asks the owner once, only while in use.
    "location": {
        "permissions": ["ACCESS_FINE_LOCATION", "ACCESS_COARSE_LOCATION"],
    },
    # A clock app: alarms that ring with the app closed (Alarms.java, genie.alarms), and the
    # answer to other apps' "set an alarm / timer" requests, so it can be the phone's clock app.
    "alarms": {
        "permissions": ['SCHEDULE_EXACT_ALARM" android:maxSdkVersion="32', "USE_EXACT_ALARM", "USE_FULL_SCREEN_INTENT",
                        "POST_NOTIFICATIONS", "RECEIVE_BOOT_COMPLETED"],
        "activity_attrs": {"launchMode": "singleTask"},
        "activity": """
            <intent-filter>
                <action android:name="android.intent.action.SET_ALARM" />
                <action android:name="android.intent.action.SHOW_ALARMS" />
                <action android:name="android.intent.action.SET_TIMER" />
                <action android:name="android.intent.action.SHOW_TIMERS" />
                <category android:name="android.intent.category.DEFAULT" />
            </intent-filter>""",
        "application": """
        <receiver android:name="store.shell.Alarms" android:exported="false">
            <intent-filter>
                <action android:name="android.intent.action.BOOT_COMPLETED" />
                <action android:name="android.intent.action.TIME_SET" />
                <action android:name="android.intent.action.TIMEZONE_CHANGED" />
                <action android:name="android.intent.action.MY_PACKAGE_REPLACED" />
            </intent-filter>
        </receiver>""",
    },
    # A home screen: can be the Home app and may list and open every app (genie.launcher).
    "launcher": {
        "permissions": ["EXPAND_STATUS_BAR"],
        "queries": """
        <intent>
            <action android:name="android.intent.action.MAIN" />
            <category android:name="android.intent.category.LAUNCHER" />
        </intent>""",
        "activity_attrs": {"launchMode": "singleTask", "stateNotNeeded": "true", "clearTaskOnLaunch": "true"},
        "activity": """
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.HOME" />
                <category android:name="android.intent.category.DEFAULT" />
            </intent-filter>""",
    },
    # Threads in the page (SharedArrayBuffer, e.g. WebAssembly built with pthreads): its files are served
    # cross-origin isolated (COOP/COEP headers, MainActivity.serve). Such a page can't show other sites'
    # images or frames unless they allow it (Cross-Origin-Resource-Policy).
    "threads": {},
    # Genie itself (not for apps): downloads, verifies and installs the store's apps (StoreApi, Installer),
    # and answers apps' "is there a newer me?" (VersionProvider). Its launcher entry is the alias
    # store.genie.MainActivity, the name the first, native Genie had: home-screen icons and apps'
    # genie.app.openInStore() keep working across the switch.
    "store": {
        "permissions": ["INTERNET", "ACCESS_NETWORK_STATE", "REQUEST_INSTALL_PACKAGES", "REQUEST_DELETE_PACKAGES",
                        # updates of apps Genie installed need no confirmation (Android 12+), and other
                        # installers must ask before replacing them (Android 14+)
                        "UPDATE_PACKAGES_WITHOUT_USER_ACTION", "ENFORCE_UPDATE_OWNERSHIP"],
        "queries": """
        <intent>
            <action android:name="android.intent.action.MAIN" />
            <category android:name="android.intent.category.LAUNCHER" />
        </intent>""",
        "activity_attrs": {"launchMode": "singleTask"},
        "entry_alias": "store.genie.MainActivity",
        "application": """
        <receiver android:name="store.shell.InstallReceiver" android:exported="false" />
        <provider
            android:name="store.shell.VersionProvider"
            android:authorities="${applicationId}.versions"
            android:exported="true" />""",
    },
}
# Every app but Genie, which has nothing to give (template/shared). HandOver itself looks at who asks; the file is only for who Android lets read it.
HAND_OVER = """
        <!-- Gives a copy of what the app has saved to the app of the new Genie that replaces it, after asking the person. -->
        <activity
            android:name="store.shell.HandOver"
            android:exported="true"
            android:theme="@android:style/Theme.Translucent.NoTitleBar"
            android:excludeFromRecents="true"
            android:configChanges="orientation|screenSize|screenLayout|smallestScreenSize|keyboardHidden|keyboard|uiMode" />
        <provider
            android:name="store.shell.HandOverFile"
            android:authorities="${applicationId}.handover"
            android:exported="false"
            android:grantUriPermissions="true" />"""
BASE_PERMISSIONS = ["VIBRATE"]   # every app: genie.device.vibrate
APP_ONLY = {"store"}             # capabilities apps can't ask for


def manifest(meta: dict, store: dict) -> str:
    caps = [CAPABILITIES[c] for c in meta["capabilities"]]
    perms = dict.fromkeys(BASE_PERMISSIONS + [p for c in caps for p in c.get("permissions", [])])
    attrs = {k: v for c in caps for k, v in c.get("activity_attrs", {}).items()}
    if meta.get("orientation"):   # app.yml `orientation: landscape | portrait`: held that way (either side up)
        attrs["screenOrientation"] = {"landscape": "sensorLandscape", "portrait": "sensorPortrait"}[meta["orientation"]]
    part = lambda key: "".join(c.get(key, "") for c in caps)
    own = meta.get("android", meta["folder"] / "android") / "manifest.xml"   # the app's own receivers etc., if any
    own_xml = textwrap.indent("\n" + own.read_text().strip(), " " * 8) if own.is_file() else ""
    if meta.get("native"):
        if "launcher" in meta["capabilities"]:   # a native home screen may also ask to uninstall apps (Android asks the owner)
            perms["REQUEST_DELETE_PACKAGES"] = None
        return native_manifest(meta, store, perms, part("queries"), attrs, own_xml)
    launcher_entry = """
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>"""
    alias = next((c["entry_alias"] for c in caps if "entry_alias" in c), None)
    if alias:   # the launcher entry is an alias (a fixed name other apps can rely on)
        alias_xml = f"""
        <activity-alias
            android:name="{alias}"
            android:targetActivity="store.shell.MainActivity"
            android:exported="true">{launcher_entry}
        </activity-alias>"""
        launcher_entry = ""
    return textwrap.dedent("""\
        <?xml version="1.0" encoding="utf-8"?>
        <manifest xmlns:android="http://schemas.android.com/apk/res/android">
        """) + "".join(f'    <uses-permission android:name="android.permission.{p}" />\n' for p in perms) + f"""\
    <!-- Lets the app see the store app, for genie.app update checks. -->
    <queries>
        <package android:name="{store["id"]}" />{part("queries")}
    </queries>
    <application
        android:label="@string/app_name"
        android:icon="@mipmap/ic_launcher"
        android:theme="@style/ShellTheme"
        android:allowBackup="true"
        android:supportsRtl="true">
        <activity
            android:name="store.shell.MainActivity"
            android:exported="true"
{"".join(f'            android:{k}="{v}"{chr(10)}' for k, v in attrs.items())}\
            android:configChanges="orientation|screenSize|screenLayout|smallestScreenSize|keyboardHidden|keyboard"
            android:windowSoftInputMode="adjustResize">{launcher_entry}{part("activity")}
        </activity>{alias_xml if alias else ""}{part("application")}{own_xml}{"" if "store" in meta["capabilities"] else HAND_OVER}
    </application>
</manifest>
"""


def native_manifest(meta: dict, store: dict, perms: dict, queries: str, attrs: dict, own_xml: str) -> str:
    """A native app's manifest: its own activities (android/manifest.xml) are the app, with its
    capabilities' permissions and what they may see. Its page, if it has one, is a second screen
    (store.shell.MainActivity, opened by the app's own code, not from the launcher)."""
    attrs = {k: v for k, v in attrs.items() if k == "screenOrientation"}
    page = f"""
        <!-- The app's page (web/): opened by the app's own code, e.g. for its settings. -->
        <activity
            android:name="store.shell.MainActivity"
            android:exported="false"
{"".join(f'            android:{k}="{v}"{chr(10)}' for k, v in attrs.items())}\
            android:configChanges="orientation|screenSize|screenLayout|smallestScreenSize|keyboardHidden|keyboard"
            android:windowSoftInputMode="adjustResize" />""" if meta.get("web") else ""
    return textwrap.dedent("""\
        <?xml version="1.0" encoding="utf-8"?>
        <manifest xmlns:android="http://schemas.android.com/apk/res/android">
        """) + "".join(f'    <uses-permission android:name="android.permission.{p}" />\n' for p in perms) + f"""\
    <!-- Lets the app see the store app, for update checks (Genie.java). -->
    <queries>
        <package android:name="{store["id"]}" />{queries}
    </queries>
    <application
        android:label="@string/app_name"
        android:icon="@mipmap/ic_launcher"
        android:theme="@style/ShellTheme"
        android:allowBackup="true"
        android:supportsRtl="true">{own_xml}{page}{HAND_OVER}
    </application>
</manifest>
"""


def check_native(meta: dict, yml: Path) -> None:
    """A native app brings its own code and its own way in (an activity the launcher or Home opens)."""
    android = meta["android"]
    if not (android / "java").is_dir() or not (android / "manifest.xml").is_file():
        raise SystemExit(f"{yml}: a native app needs android/java/ and android/manifest.xml")
    own = (android / "manifest.xml").read_text()
    if "android.intent.category.LAUNCHER" not in own and "android.intent.category.HOME" not in own:
        raise SystemExit(f"{yml}: android/manifest.xml declares no activity the launcher (or Home) opens")


def project_for(meta: dict) -> Path:
    """The Gradle project an app is built in: the template, or for a native app without a page a copy of
    it without the web shell (no WebView code, genie.js or *Api classes in its APK)."""
    if not meta.get("native") or meta.get("web"):
        return TEMPLATE
    dest = WORK / "native-shell"
    if not dest.is_dir():
        shutil.copytree(TEMPLATE, dest, ignore=shutil.ignore_patterns("build", "build-input", ".gradle", "native", "shared"))
        shutil.rmtree(dest / "app" / "src" / "main" / "java")
        shutil.rmtree(dest / "app" / "src" / "main" / "assets")
    return dest


def prepare_input(meta: dict, store: dict) -> Image.Image:
    inp = project_for(meta) / "app" / "build-input"
    shutil.rmtree(inp, ignore_errors=True)
    res = inp / "res"
    store_icon = make_icons(meta, res)
    (res / "values" / "generated.xml").write_text(textwrap.dedent(f"""\
        <?xml version="1.0" encoding="utf-8"?>
        <resources>
            <string name="app_name">{android_string(meta["name"])}</string>
            <color name="ic_launcher_background">{meta["color"]}</color>
            <color name="app_background">{meta["background"]}</color>
        </resources>
        """))
    if meta.get("background_dark"):
        (res / "values-night").mkdir(parents=True, exist_ok=True)
        (res / "values-night" / "generated.xml").write_text(textwrap.dedent(f"""\
            <?xml version="1.0" encoding="utf-8"?>
            <resources>
                <color name="app_background">{meta["background_dark"]}</color>
            </resources>
            """))
    (inp / "AndroidManifest.xml").write_text(manifest(meta, store))
    for cap in meta["capabilities"]:
        if "setup" in CAPABILITIES[cap]:
            CAPABILITIES[cap]["setup"](meta, res)
    if meta.get("web"):
        shutil.copytree(meta["web"], inp / "assets" / "www")
    # The app's own native part, if any (apps/<slug>/android/): java/ is compiled with the shell,
    # res/ joins its resources; manifest.xml (inside <application>) is added by manifest().
    native = meta.get("android", meta["folder"] / "android")
    if (native / "java").is_dir():
        shutil.copytree(native / "java", inp / "java")
    shutil.copytree(ROOT / SHARED_DIR / "java", inp / "java", dirs_exist_ok=True)   # what every app has (HandOver.java)
    if meta.get("native"):   # what native apps share (template/native/java: Genie.java)
        shutil.copytree(ROOT / NATIVE_DIR / "java", inp / "java", dirs_exist_ok=True)
    if (native / "res").is_dir():
        shutil.copytree(native / "res", res, dirs_exist_ok=True)
    return store_icon


def build_apk(meta: dict, store: dict) -> Path:
    project = project_for(meta)
    run(["gradle", "--console=plain", "-p", str(project), ":app:assembleRelease",
         f"-PappId={meta['id']}",
         f"-PversionCode={meta['versionCode']}",
         f"-PversionName={meta['versionName']}",
         f"-PstoreId={store['id']}",
         f"-PsiteUrl={store['site_url']}",
         f"-Pcapabilities={','.join(meta['capabilities'])}"])
    out = project / "app" / "build" / "outputs" / "apk" / "release"
    apks = [p for p in out.glob("*.apk") if "unsigned" not in p.name]
    if not apks:
        raise RuntimeError(f"no signed APK produced in {out} (is KEYSTORE_PATH set?)")
    return apks[0]


def genie_meta(store: dict) -> dict:
    """Genie as an app of the shared shell: store.yml's name, icon and id, pages from genie/web."""
    meta = {k: store[k] for k in ("id", "name", "color", "icon", "versionCode", "versionName", "folder")}
    meta.update({k: store[k] for k in ("icon_foreground", "icon_background", "icon_monochrome") if k in store})
    meta.update(slug="genie", web=GENIE / "web", capabilities=["store"], internet=True, native=False,
                background="#F6F7F8", background_dark="#101216")
    return meta


def brand_css(store: dict) -> str:
    """store.yml's accent colours for Genie's pages (genie/web/brand.css is written at build time)."""
    accent = store.get("accent", store["color"])
    r, g, b = hex_rgb(accent)
    on_accent = "#1F2328" if (0.299 * r + 0.587 * g + 0.114 * b) > 160 else "#FFFFFF"
    if store.get("accent_dark"):
        accent_dark = store["accent_dark"]
    else:  # lighten so it stays readable on a dark background
        accent_dark = "#" + "".join(f"{round(c + (255 - c) * 0.35):02X}" for c in (r, g, b))
    return (f":root {{ --accent: {accent}; --accent-ink: {on_accent}; }}\n"
            f"@media (prefers-color-scheme: dark) {{ :root {{ --accent: {accent_dark}; --accent-ink: #101216; }} }}\n")


def build_store_app(store: dict) -> Path:
    """Build Genie, the branded store app: the shared shell with the store capability."""
    meta = genie_meta(store)
    prepare_input(meta, store)
    www = TEMPLATE / "app" / "build-input" / "assets" / "www"
    (www / "brand.css").write_text(brand_css(store))
    (www / "starred.js").write_text(f"window.STARRED = {json.dumps(starred_ids(store))};\n")
    return build_apk(meta, store)


def starred_ids(store: dict) -> list[str]:
    """store.yml's `starred` app folders, as package names (Genie stars them and lists them first)."""
    ids = []
    for slug in store.get("starred") or []:
        yml = APPS / slug / "app.yml"
        if not yml.is_file():
            raise SystemExit(f"store.yml: starred app {slug!r} has no apps/{slug}/app.yml")
        ids.append((yaml.safe_load(yml.read_text()) or {})["id"])
    return ids


def file_info(path: Path) -> dict:
    data = path.read_bytes()
    return {"sha256": hashlib.sha256(data).hexdigest(), "size": len(data)}


# ---------------------------------------------------------------- fdroid repo

def fdroid_metadata(meta: dict, store: dict) -> dict:
    md = {
        "Categories": meta["categories"],
        "License": meta.get("license", store["license"]),
        "AuthorName": store["author"],
        "Name": meta["name"],
        "Summary": meta["summary"][:80],
        "Description": meta["description"].strip() + "\n",
    }
    if store["source_url"]:
        md["SourceCode"] = f"{store['source_url']}/tree/HEAD/apps/{meta['slug']}"
        md["IssueTracker"] = f"{store['source_url']}/issues"
    return md


def write_fdroid_config(store: dict) -> None:
    alias = os.environ.get("KEY_ALIAS", "store")
    cfg = {
        "repo_url": store["repo_url"],
        "repo_name": store["name"],
        "repo_description": store["description"],
        "repo_icon": "icon.png",
        "archive_older": 0,
        "keystore": os.environ["KEYSTORE_PATH"],
        "keystorepass": os.environ["KEYSTORE_PASSWORD"],
        "keypass": os.environ["KEYSTORE_PASSWORD"],
        "repo_keyalias": alias,
        "keydname": f"CN={store['name']}",
    }
    sdk = os.environ.get("ANDROID_HOME") or os.environ.get("ANDROID_SDK_ROOT")
    if sdk:
        cfg["sdk_path"] = sdk
    path = FDROID / "config.yml"
    path.write_text(yaml.safe_dump(cfg, sort_keys=False))
    path.chmod(0o600)


def repo_fingerprint() -> str:
    der = subprocess.run(
        ["keytool", "-exportcert", "-keystore", os.environ["KEYSTORE_PATH"],
         "-storepass", os.environ["KEYSTORE_PASSWORD"], "-alias", os.environ.get("KEY_ALIAS", "store")],
        capture_output=True, check=True).stdout
    return hashlib.sha256(der).hexdigest().upper()


# ---------------------------------------------------------------- website

def qr_svg(data: str) -> str:
    import qrcode
    import qrcode.image.svg
    img = qrcode.make(data, image_factory=qrcode.image.svg.SvgPathImage, box_size=10, border=2)
    svg = img.to_string(encoding="unicode")
    return re.sub(r"^<\?xml[^>]*\?>", "", svg).strip()


def write_index(store: dict, apps: list[dict], store_apk: dict | None) -> None:
    """store.json: what the Genie app reads. Paths are relative to the site root."""
    notes = release_notes()
    entries = []
    for a in apps:
        entry = {
            "id": a["id"], "name": a["name"], "summary": a["summary"],
            "description": a["description"].strip(), "versionCode": a["versionCode"],
            "versionName": a["versionName"], "icon": f"icons/{a['id']}.png",
            "internet": a["internet"], "capabilities": a["capabilities"], "kind": "app", "native": a["native"],
            "notes": notes_for(notes, f"apps/{a['slug']}", a["shared"]),
            "starred": a["slug"] in (store.get("starred") or []),
        }
        if "apk" in a:
            entry.update(apk=a["apk"], sha256=a["sha256"], size=a["size"])
        entries.append(entry)
    if store_apk:
        entries.append({
            "id": store["id"], "name": store["name"], "summary": store["description"],
            "versionCode": store["versionCode"], "versionName": store["versionName"],
            "icon": "icon.png", "kind": "store", **store_apk,
            "notes": notes_for(notes, "genie", ["store.yml", *shell_paths(["store"])]),
        })
    (SITE / "store.json").write_text(json.dumps({
        "name": store["name"], "description": store["description"],
        "updated": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
        "apps": entries,
    }, indent=2, ensure_ascii=False))


def render_site(store: dict, apps: list[dict], fingerprint: str) -> None:
    tpl = (ROOT / "site" / "index.html").read_text()
    repo_link = store["repo_url"] + (f"?fingerprint={fingerprint}" if fingerprint else "")
    deep_link = "fdroidrepos://" + repo_link.split("://", 1)[1]
    cards = []
    for a in apps:
        cards.append(
            f'<li class="app"><img src="icons/{html.escape(a["id"])}.png" alt="" width="56" height="56">'
            f'<div><h3>{html.escape(a["name"])}</h3><p>{html.escape(a["summary"])}</p>'
            f'<small>v{html.escape(a["versionName"])}'
            f'{" · uses internet" if a["internet"] else " · offline"}</small></div></li>')
    values = {
        "STORE_NAME": html.escape(store["name"]),
        "STORE_DESCRIPTION": html.escape(store["description"]),
        "REPO_LINK": html.escape(repo_link),
        "DEEP_LINK": html.escape(deep_link),
        "FINGERPRINT": html.escape(fingerprint or "(unsigned preview)"),
        "QR_SVG": qr_svg(repo_link),
        "APP_LIST": "\n".join(cards) or "<li>No apps yet.</li>",
        "APP_COUNT": str(len(apps)),
        "SOURCE_URL": html.escape(store["source_url"] or "#"),
        "STORE_APK": html.escape(store["apk_name"]),
        "STORE_VERSION": html.escape(store["versionName"]),
        "UPDATED": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d %H:%M UTC"),
    }
    for k, v in values.items():
        tpl = tpl.replace("{{" + k + "}}", v)
    (SITE / "index.html").write_text(tpl)
    # Static extras published as they are (fonts, ...).
    for extra in sorted((ROOT / "site").iterdir()):
        if extra.is_dir():
            shutil.copytree(extra, SITE / extra.name, dirs_exist_ok=True)


# ---------------------------------------------------------------- main

def main() -> int:
    store = load_store()
    apps = load_apps()
    log(f"Store '{store['name']}' at {store['site_url']} with {len(apps)} app(s)")

    shutil.rmtree(SITE, ignore_errors=True)
    shutil.rmtree(WORK, ignore_errors=True)
    (SITE / "icons").mkdir(parents=True)
    (FDROID / "repo" / "icons").mkdir(parents=True)
    (FDROID / "metadata").mkdir(parents=True)

    store_icon = make_icons(store, WORK / "store-icon-res")
    store_icon.save(SITE / "icon.png")
    store_icon.save(FDROID / "repo" / "icons" / "icon.png")

    built, failed = [], []

    log(f"\n=== {store['name']} store app ({store['id']}) v{store['versionName']} ===")
    store_apk = None
    if not SKIP_ANDROID:
        try:
            apk = build_store_app(store)
            name = f"store/{store['id']}_{store['versionCode']}.apk"
            (SITE / "store").mkdir()
            shutil.copy(apk, SITE / name)
            shutil.copy(apk, SITE / store["apk_name"])  # stable download link for the website
            store_apk = {"apk": name, **file_info(apk)}
        except Exception as e:
            log(f"::error title=Store app build failed::{e}")
            failed.append(({"name": store["name"] + " (store app)", "id": store["id"]}, str(e)))
    for meta in apps:
        log(f"\n=== {meta['name']} ({meta['id']}) v{meta['versionName']} [{meta['versionCode']}] ===")
        try:
            if meta.get("source_error"):
                raise SourceError(meta["source_error"])
            icon = prepare_input(meta, store)
            icon.save(SITE / "icons" / f"{meta['id']}.png")
            if not SKIP_ANDROID:
                apk = build_apk(meta, store)
                shutil.copy(apk, FDROID / "repo" / f"{meta['id']}_{meta['versionCode']}.apk")
                (FDROID / "metadata" / f"{meta['id']}.yml").write_text(
                    yaml.safe_dump(fdroid_metadata(meta, store), sort_keys=False, allow_unicode=True))
                md_icon = FDROID / "metadata" / meta["id"] / "en-US"
                md_icon.mkdir(parents=True)
                icon.save(md_icon / "icon.png")
            built.append(meta)
        except Exception as e:  # keep publishing the other apps
            log(f"::error title=Build failed: {meta['slug']}::{e}")
            failed.append((meta, str(e)))

    fingerprint = ""
    if not SKIP_ANDROID:
        write_fdroid_config(store)
        run(["fdroid", "update", "--pretty"], cwd=FDROID)
        fingerprint = repo_fingerprint()
        shutil.copytree(FDROID / "repo", SITE / "repo", dirs_exist_ok=True)
        for meta in built:
            name = f"repo/{meta['id']}_{meta['versionCode']}.apk"
            meta.update(apk=name, **file_info(SITE / name))

    write_index(store, built, store_apk)
    render_site(store, built, fingerprint)

    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    lines = [f"## {store['name']}: {len(built)} published, {len(failed)} failed", "",
             f"Repo: {store['repo_url']}", f"Fingerprint: `{fingerprint}`", ""]
    if store_apk:
        lines.append(f"- ✅ {store['name']} store app `{store['id']}` v{store['versionName']}")
    lines += [f"- ✅ {m['name']} `{m['id']}` v{m['versionName']}" for m in built]
    lines += [f"- ❌ {m['name']} `{m['id']}`: {err}" for m, err in failed]
    log("\n".join(lines))
    if summary:
        with open(summary, "a") as fh:
            fh.write("\n".join(lines) + "\n")
    # A broken app must not take the rest of the store offline; it is reported above.
    return 1 if apps and not built else 0


if __name__ == "__main__":
    sys.exit(main())
