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
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
APPS = ROOT / "apps"
TEMPLATE = ROOT / "template"
WORK = ROOT / "build"
SITE = ROOT / "_site"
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
        meta.setdefault("internet", False)
        meta.setdefault("icon", meta["name"][:1].upper())
        app_id = meta.get("id", "")
        if not ID_RE.match(app_id):
            raise SystemExit(f"{yml}: 'id' must be a package name like com.example.app, got {app_id!r}")
        if app_id in seen:
            raise SystemExit(f"{yml}: duplicate id {app_id}")
        seen.add(app_id)
        if not (folder / "web" / "index.html").is_file():
            raise SystemExit(f"{folder}: missing web/index.html")
        meta["versionCode"], meta["versionName"] = version_for(folder)
        apps.append(meta)
    return apps


def version_for(folder: Path) -> tuple[int, str]:
    """Version = time of the last commit touching the app (or the shared template).

    Monotonic without anyone bumping numbers by hand: every change to an app, or to
    the shell all apps share, becomes an update on the phone.
    """
    paths = [str(folder.relative_to(ROOT)), "template"]
    try:
        out = subprocess.run(["git", "log", "-1", "--format=%ct", "--", *paths],
                             cwd=ROOT, capture_output=True, text=True, check=True).stdout.strip()
        ts = int(out) if out else 0
    except (subprocess.CalledProcessError, FileNotFoundError):
        ts = 0
    if ts == 0:  # uncommitted / no git: use now
        ts = int(dt.datetime.now(dt.timezone.utc).timestamp())
    when = dt.datetime.fromtimestamp(ts, dt.timezone.utc)
    return ts // 60, when.strftime("%Y.%m.%d-%H%M")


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


def make_icons(meta: dict, res: Path) -> Image.Image:
    """Write an adaptive launcher icon into res/ and return a 512px store icon."""
    custom = meta["folder"] / "icon.png"
    color = hex_rgb(meta["color"])
    (res / "mipmap-anydpi-v26").mkdir(parents=True, exist_ok=True)
    (res / "mipmap-xxxhdpi").mkdir(parents=True, exist_ok=True)
    (res / "values").mkdir(parents=True, exist_ok=True)

    if custom.is_file():
        src = Image.open(custom).convert("RGBA")
        fg = src.resize((432, 432), Image.LANCZOS)
        monochrome = ""
        store_icon = src.resize((512, 512), Image.LANCZOS)
    else:
        fg = Image.new("RGBA", (432, 432), (0, 0, 0, 0))
        draw_glyph(fg, meta["icon"], 150 if len(meta["icon"]) > 1 else 190, (255, 255, 255, 255))
        monochrome = '\n    <monochrome android:drawable="@mipmap/ic_launcher_foreground"/>'
        store_icon = Image.new("RGBA", (512, 512), (0, 0, 0, 0))
        ImageDraw.Draw(store_icon).rounded_rectangle((0, 0, 511, 511), radius=112, fill=color + (255,))
        draw_glyph(store_icon, meta["icon"], 200 if len(meta["icon"]) > 1 else 260, (255, 255, 255, 255))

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


def prepare_input(meta: dict) -> Image.Image:
    inp = TEMPLATE / "app" / "build-input"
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
    perm = '\n    <uses-permission android:name="android.permission.INTERNET" />' if meta["internet"] else ""
    (inp / "AndroidManifest.xml").write_text(textwrap.dedent("""\
        <?xml version="1.0" encoding="utf-8"?>
        <manifest xmlns:android="http://schemas.android.com/apk/res/android">PERMISSIONS
            <application
                android:label="@string/app_name"
                android:icon="@mipmap/ic_launcher"
                android:theme="@style/ShellTheme"
                android:allowBackup="true"
                android:supportsRtl="true">
                <activity
                    android:name="store.shell.MainActivity"
                    android:exported="true"
                    android:configChanges="orientation|screenSize|screenLayout|smallestScreenSize|keyboardHidden|keyboard"
                    android:windowSoftInputMode="adjustResize">
                    <intent-filter>
                        <action android:name="android.intent.action.MAIN" />
                        <category android:name="android.intent.category.LAUNCHER" />
                    </intent-filter>
                </activity>
            </application>
        </manifest>
        """).replace("PERMISSIONS", perm))
    shutil.copytree(meta["folder"] / "web", inp / "assets" / "www")
    return store_icon


def build_apk(meta: dict) -> Path:
    run(["gradle", "--console=plain", "-p", str(TEMPLATE), ":app:assembleRelease",
         f"-PappId={meta['id']}",
         f"-PversionCode={meta['versionCode']}",
         f"-PversionName={meta['versionName']}"])
    out = TEMPLATE / "app" / "build" / "outputs" / "apk" / "release"
    apks = [p for p in out.glob("*.apk") if "unsigned" not in p.name]
    if not apks:
        raise RuntimeError(f"no signed APK produced in {out} (is KEYSTORE_PATH set?)")
    return apks[0]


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
        "UPDATED": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d %H:%M UTC"),
    }
    for k, v in values.items():
        tpl = tpl.replace("{{" + k + "}}", v)
    (SITE / "index.html").write_text(tpl)
    (SITE / "store.json").write_text(json.dumps({
        "name": store["name"], "repo": repo_link, "fingerprint": fingerprint,
        "apps": [{"id": a["id"], "name": a["name"], "versionCode": a["versionCode"],
                  "versionName": a["versionName"]} for a in apps],
    }, indent=2))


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

    store_icon = make_icons({"folder": ROOT, "color": store.get("color", "#4f46e5"),
                             "icon": store.get("icon", store["name"][:1].upper())},
                            WORK / "store-icon-res")
    store_icon.save(SITE / "icon.png")
    store_icon.save(FDROID / "repo" / "icons" / "icon.png")

    built, failed = [], []
    for meta in apps:
        log(f"\n=== {meta['name']} ({meta['id']}) v{meta['versionName']} [{meta['versionCode']}] ===")
        try:
            icon = prepare_input(meta)
            icon.save(SITE / "icons" / f"{meta['id']}.png")
            if not SKIP_ANDROID:
                apk = build_apk(meta)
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

    render_site(store, built, fingerprint)

    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    lines = [f"## {store['name']}: {len(built)} published, {len(failed)} failed", "",
             f"Repo: {store['repo_url']}", f"Fingerprint: `{fingerprint}`", ""]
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
