# Genie: wish for an app, get an app

A personal app store for GrapheneOS (or any Android).

## ⬇ [Download Genie (APK)](https://gerhardme.github.io/genie/genie.apk)

Open that link on your Android phone, install the file, and open Genie.
Store page with all apps: **https://gerhardme.github.io/genie/**

Your own app store. Describe an app, have Claude (or anyone) write it into `apps/`, push, and a few
minutes later it shows up in the store app on your phone, ready to install. Updates arrive the same way.

Everything is built by **GitHub Actions** and hosted for free on **GitHub Pages**. On the phone you run
the store's own app, with your name, icon and colors. It shows only your apps, installs and updates them,
and refuses anything not signed with your key. The site is also a standard **F-Droid repository**, so
Droid-ify or F-Droid work too. No Google Play, no accounts, no tracking.

```
you ──"make me a tip calculator"──▶ Claude ──push──▶ GitHub Actions ──▶ GitHub Pages ──▶ Droid-ify on your phone
                                      apps/tip-calc/      builds + signs APK       F-Droid repo        pull to refresh, install
```

## Use it on your phone

1. Open the store's website (`https://<you>.github.io/<repo>/`) on the phone and tap **Download**.
   Open the file and allow the browser to install it (once).
2. Open the store app, allow it to install apps, and install what you like.
3. New apps and updates appear by themselves when you open the store (and every minute while it's
   open). Nothing installs until you tap **Install** or **Update**. Nothing runs in the background:
   no notifications permission, no battery use while closed.
4. Apps can check for their own updates offline through `window.genie` and send you to the store.

## Apps

Each app is a folder in `apps/`: an `app.yml` with metadata, plus a `web/` folder holding an HTML/JS/CSS app.
A small native Android shell in `template/` (WebView, no dependencies, no network unless the app asks
for it) turns each one into a real installable app with its own icon, name and storage.
The store app itself is built the same way: its pages are in `genie/web/`, so you can redesign it
like any other app, while downloading, checking and installing stay in the native shell.

See [`AGENTS.md`](AGENTS.md) for the exact format. That file is also what Claude (or any agent) reads when you ask it
for a new app.

## Make your own store (fork it)

1. Fork this repo (or use it as a template) and delete the apps you don't want.
2. Edit `store.yml` (name, store app `id`, description, author, color) and change the `id:` prefix of the
   apps to your own.
3. **Settings → Pages → Source: GitHub Actions.**
4. Create a signing key and add it as secrets (see below).
5. Push to `main`. The *Build & publish store* workflow publishes the site.

### Signing key

All apps and the repo index are signed with one key. **Keep a backup.** If you lose it, already
installed apps can't be updated and must be reinstalled.

```bash
keytool -genkeypair -keystore store.p12 -storetype PKCS12 -alias store -keyalg RSA -keysize 4096 -validity 36500 -dname "CN=My Store"
```

Add two repository secrets (Settings → Secrets and variables → Actions):
- `KEYSTORE_BASE64`: output of `base64 -w0 store.p12`
- `KEYSTORE_PASSWORD`: the password you chose

## Preview locally

```bash
pip install pyyaml pillow qrcode && SKIP_ANDROID=1 python scripts/build.py && python -m http.server -d _site
```

License: MIT.
