# Working on this store

This repo is a personal app store. Every app in `apps/` is built into a signed APK by GitHub
Actions and published to GitHub Pages together with `store.json`. The owner's phone (GrapheneOS)
runs the store's own app (`store-app/`, branded from `store.yml`). It syncs only while open
(on open, then every minute) and shows Update buttons; it never installs anything until the
owner taps. Nothing runs in the background. The site is also a standard F-Droid repo, so Droid-ify works too.
The typical request is "make me an app that…".

## Adding an app (the usual task)

1. Pick a short folder name: `apps/<slug>/` (lowercase, dashes).
2. Write `apps/<slug>/app.yml`:
   ```yaml
   id: io.github.<owner>.<slug_with_underscores>   # Android package name. NEVER change it once published.
   name: Display Name
   summary: One line, max 80 chars
   description: |
     A few sentences for the store listing.
   categories: [Games]      # e.g. Games, Office, Multimedia, Navigation, Science & Education, Internet, Other
   color: "#hex"            # icon background
   icon: "Ab"               # 1-2 ASCII characters drawn on the icon (no emoji). Or add apps/<slug>/icon.png (512px)
   # icon_foreground: icon/foreground.png   # optional layered icon (432px PNGs, art in the central 66%)
   # icon_background: icon/background.png   # e.g. drawn as SVG and rendered with Playwright
   internet: false          # true adds the INTERNET permission; keep false unless the app needs the network
   launcher: false          # true: can be the Home app and may list/open all apps (see apps/fishtank)
   alarms: false            # true: a clock app; can set alarms that ring with the app closed (see apps/time)
   microphone: false        # true: getUserMedia({audio: true}) works (asks the owner once; see apps/scratchpad)
   # widget: clock          # a resizable home-screen clock (time, plus the date when tall enough; see apps/time)
   # widget_font: widget/font.ttf   # optional static TTF for it (no woff2: Android widgets need TTF/OTF)
   # widget_date_font: widget/date.ttf   # optional separate TTF for the date line
   background: "#121212"    # optional: color shown before the page paints
   ```
3. Write the app in `apps/<slug>/web/` with `index.html` as the entry point. Rules:
   - Plain HTML/CSS/JS, fully self-contained: **no CDNs or remote fonts** (offline apps have no network).
     If a library is essential, vendor the file into `web/`.
   - Mobile-first, `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">`,
     touch-friendly (44px+ targets), supports light and dark via `prefers-color-scheme`.
   - Persist state with `localStorage` / IndexedDB (they survive app restarts and updates).
   - The page is served from `https://appassets.androidplatform.net/`; relative URLs and ES modules work.
     Links to other hosts open in the system browser. `alert/confirm/prompt` work but prefer in-page UI.
   - `window.genie` (only inside the installed app, so always check `if (window.genie)`):
     `versionCode()`, `versionName()`, `latestVersionCode()` (-1 if unknown), `updateAvailable()`,
     `openInStore()` (Genie on this app's page), `openStore()` (just Genie's list), `keepScreenOn(bool)`, `showKeyboard()` (focus the page and raise the soft keyboard: call after focusing an input on open), `fullscreen(bool)` (hide the status and navigation bars; turn it off again when done), `statusBar(bool)` (false: hide only the status bar, page reaches the top edge), `underStatusBar(bool)` (page reaches the top edge under a transparent status bar; `insetTop()` gives its height in CSS px, window event `genie:insets` when it changes), `setBrightness(0..1)` (this window only; `-1` = system setting),
     `barColor(css)` (colour behind the status/navigation bars; normally picked up automatically from the page's top and bottom edges, with icons dark or light to match: only call it if the page changes theme by itself),
     `battery()` (percent, -1 unknown), `charging()`, `torchLevels()` (0 none, 1 on/off, n>1 dimmable)
     and `torch(level)` (0 off; no permission needed; turned off when the app closes). Works offline: "latest" is from the store app's last sync; opening an app also asks the store app to refresh
     a list older than a minute, and the page then gets a `genie:update` window event if a newer version turns up. If the owner wants an
     app to tell them about updates, show an in-app banner that calls `genie.openInStore()`
     e.g. `if (window.genie && genie.updateAvailable()) banner.onclick = () => genie.openInStore();`.
     Apps that need fresh *data* should fetch it themselves (`internet: true`).
   - Every app also gets `networkAllowed()` (false when the owner switched Network off for the app, as GrapheneOS
     allows; ask for it in the page only when a feature needs it, with a button calling `openAppSettings()`),
     and `volume()` / `setVolume(0..1)` (the phone's media volume) and `mediaKey("play"|"pause"|"toggle"|"next"|"previous")`
     (presses a media key for whichever app played last, e.g. Spotify, without leaving the page).
   - Clock apps (`alarms: true`, see `apps/time` and `template/.../Alarms.java`) also get
     `setAlarms(json)` (`[{id, at (epoch ms), label, kind?, text?}]`: the earliest future one is armed with
     AlarmManager.setAlarmClock; when it goes off a full-screen notification opens the app over the lock screen
     and the page gets `genie:alarm`; `kind: "notify"` only posts a plain notification with `text`),
     `ringing()` (JSON `{id, at}` or `""`), `alarmDone()`, `alarmAccess()` (JSON `{notifications, fullScreen, exact}`),
     `fixAlarmAccess(key)`, `vibrate(ms)` and `clockIntent()` (another app's SET_ALARM/SET_TIMER/SHOW_ALARMS request,
     announced by `genie:intent`). The list survives reboots; hand over enough future moments (Time sends 60 days).
   - Apps with `widget: clock` call `genie.widget(json)` (`{light:{bg,fg}, dark:{bg,fg}, theme: "light"|"dark"|"system"|"sleep",
     bed: "23:00", wake: "07:00", h24, date, color}`; `color` "#rrggbb" overrides the theme's text colour) on start and whenever those settings change; the widget is drawn natively
     (TextClock), keeps time by itself, sizes its text to the widget and opens the app when tapped.
   - Launcher apps (`launcher: true`) also get `genie.listApps()` (JSON `[{pkg, activity, label}]`),
     `genie.iconUrl(pkg)` (for `<img src>`), `genie.launch(pkg, activity)`, `genie.appInfo(pkg)`,
     `genie.homeSettings()`, `genie.expandNotifications()` (pull down the shade; false if not allowed), and window events `genie:resume` (reload the app list), `genie:home`
     (Home pressed while home) and `genie:back` (Back never closes a home screen).
4. Check it: render `web/index.html` with Playwright at ~412x860 in light and dark, click through the main
   flow, look at the screenshot, and fix any console errors.
5. Commit and push to `main`. The workflow `.github/workflows/publish.yml` builds and deploys
   (about 3–5 minutes). Watch it with
   `gh api repos/<owner>/<repo>/actions/runs?per_page=1` and, if it fails, read the job log, fix and push again.
   A broken app is reported in the run summary but does not block the other apps.
6. Tell the owner the app is live: it appears when they open the store app (within a minute if
   it's already open).

## Updating an app
Edit its files and push. The version is the time of the last commit touching the app (or `template/`),
so every change automatically becomes an update on the phone. Never change `id`.

## Layout
- `store.yml`: store name/description/author/colors.
- `store-app/`: the store app (Java, no dependencies). Reads `<site>/store.json`, installs via
  PackageInstaller, and refuses any APK whose SHA-256 differs from the index or whose signing
  certificate differs from its own. Changing it rebuilds and updates the store app.
- `template/`: the one Android project (Java, WebView shell, no dependencies) that wraps each web app.
  Changing it rebuilds and updates *every* app.
- `scripts/build.py`: builds all apps and the store app, runs `fdroid update`, writes `store.json`
  and renders `site/index.html` into `_site/`.
  `SKIP_ANDROID=1 python scripts/build.py` previews the site without an Android SDK.
- Signing: secrets `KEYSTORE_BASE64` (base64 PKCS12, alias `store`) and `KEYSTORE_PASSWORD`. Never commit keys.
