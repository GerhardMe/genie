# Genie: wish for an app, get an app

A personal app store for GrapheneOS (or any Android).

Your own app store. Describe an app, have Claude (or anyone) write it into `apps/`, push, and a few
minutes later it shows up in the store app on your phone, ready to install. Updates arrive the same way.

It's a standard **F-Droid repository** hosted for free on **GitHub Pages** and built by **GitHub Actions**.
The phone side uses an existing, well-audited F-Droid client (Droid-ify or F-Droid), so installs, updates
and signature checks are all handled properly. No Google Play, no accounts, no tracking.

```
you ──"make me a tip calculator"──▶ Claude ──push──▶ GitHub Actions ──▶ GitHub Pages ──▶ Droid-ify on your phone
                                      apps/tip-calc/      builds + signs APK       F-Droid repo        pull to refresh, install
```

## Use it on your phone

1. Install **[Droid-ify](https://f-droid.org/packages/com.looker.droidify/)** (or F-Droid). On GrapheneOS,
   download its APK in Vanadium and allow the browser to install it once.
2. Open the store's website (`https://<you>.github.io/<repo>/`) on the phone and tap
   **"Add … to my store app"**. That adds the repo, pinned to the signing key fingerprint.
3. Install apps. When new ones are published, pull down to refresh.

## Apps

Each app is a folder in `apps/`: an `app.yml` with metadata, plus a `web/` folder holding an HTML/JS/CSS app.
A small native Android shell in `template/` (WebView, no dependencies, no network unless the app asks
for it) turns each one into a real installable app with its own icon, name and storage.

See [`CLAUDE.md`](CLAUDE.md) for the exact format. That file is also what Claude reads when you ask it
for a new app.

## Make your own store (fork it)

1. Fork this repo (or use it as a template) and delete the apps you don't want.
2. Edit `store.yml` (name, description, author, color) and change the `id:` prefix of the apps to your own.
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
