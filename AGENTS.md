# Working on this store

This repo is a personal app store. Every app in `apps/` is built into a signed APK by GitHub
Actions and published to GitHub Pages together with `store.json`. The owner's phone (GrapheneOS)
runs the store's own app, Genie (`genie/`, branded from `store.yml`). It syncs only while open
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
   capabilities: []         # only what the app needs; see "Capabilities" below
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
   - Use the phone through `window.genie` (below). It only exists in the installed app, so pages
     always check `if (window.genie)` and still work in a plain browser.
4. Check it: `python scripts/check.py <slug>` opens the app as the phone does (with `window.genie`,
   offline) at 412x860 in light and dark, saves screenshots to `build/check/` and fails on console
   errors. Look at the screenshots, click through the main flow (Playwright), and fix what's wrong.
5. Commit and push to `main`. If you work on another branch (e.g. a session's `claude/...` branch), merge it
   into `main` and push right away, without asking: the owner has given standing permission, and only `main`
   publishes. The workflow `.github/workflows/publish.yml` builds and deploys
   (about 3–5 minutes). Watch it with
   `gh api repos/<owner>/<repo>/actions/runs?per_page=1` and, if it fails, read the job log, fix and push again.
   A broken app is reported in the run summary but does not block the other apps.
6. Tell the owner the app is live: it appears when they open the store app (within a minute if
   it's already open).

## Capabilities

Anything beyond showing a page is a capability in `app.yml`, e.g. `capabilities: [internet, alarms]`.
Each one adds Android permissions and its own part of `window.genie`. Ask for as few as possible.

| capability   | what it allows                                                                  | example          |
|--------------|---------------------------------------------------------------------------------|------------------|
| `internet`   | network access (without it the app is fully offline)                            | `apps/time`      |
| `microphone` | `getUserMedia({audio: true})`; Android asks the owner once                       | `apps/scratchpad`|
| `location`   | `navigator.geolocation` (e.g. a you-are-here dot); Android asks the owner once   | `apps/budapest`  |
| `alarms`     | a clock app: alarms that ring with the app closed, `genie.alarms`                | `apps/time`      |
| `launcher`   | can be the Home app and may list and open every app, `genie.launcher`            | `apps/fishtank`  |
| `threads`    | the page is served cross-origin isolated (COOP/COEP), so `SharedArrayBuffer` and WebAssembly threads work; other sites' images/frames then need CORP | (no app now) |

They are defined in `CAPABILITIES` in `scripts/build.py` (permissions and manifest parts), with a
`*Api.java` class in `template/` and an area in `template/app/src/main/assets/genie.js`.
Shell files only one capability uses are listed in `CAP_FILES` there: a change to them updates only
the apps that have it. Any other change to `template/` updates every app.

## Other app.yml options

- `orientation: landscape` (or `portrait`): the app is held that way, either side up (e.g. a game).
- `source:`, an app whose page is built elsewhere (e.g. a private repo, so its sources stay out of this
  public one): the build fetches its `web/` instead of reading `apps/<slug>/web/`.
  ```yaml
  source:
    repo: <owner>/<repo>               # GitHub owner/name
    ref: dist                          # branch, tag or commit (default: the default branch)
    path: .                            # folder holding index.html (default: the top)
  ```
  A private repo is read with the secret `SOURCE_TOKEN` (a fine-grained token with Contents: read on
  it). The version is at least the fetched commit's time, so a new build there is an update; that repo's
  CI starts this store's build (`publish.yml`, workflow_dispatch) when it publishes. If the fetch fails
  the app is reported as failed and the others still publish. The built APK is as public as any app's.
  `python scripts/check.py <slug>` fetches it the same way (into `.sources/`).

## An app's own native code (e.g. home-screen widgets)
For a web app with some native parts. An app that is native through and through: see "Native apps" below.

Something only one app needs (Time's home-screen clocks) belongs to that app, not the shell, so
changing it updates only that app. Put it in `apps/<slug>/android/`:
- `java/`: Java compiled with the shell (package `store.shell`, so it can use the shell's classes).
  `store.shell.AppNative` with `public static void attach(Activity, WebView)`, if present, is called
  when the page is set up: add the app's own JavaScript interface there (Time: `window.__timeWidget`).
- `res/`: Android resources joined with the shell's (layouts, `xml/` widget info, `font/` TTFs).
  Look them up by name (`getResources().getIdentifier`).
- `manifest.xml`: elements for inside `<application>` (receivers, services).
The page checks for its interface (`if (window.__timeWidget)`), as it does for `window.genie`.
See `apps/time/android/`: `ClockWidget` and `AnalogWidget` draw the clocks into a picture (widgets
can't use an app's fonts) and redraw each minute.

## Native apps (`native: true`)

Most apps are pages in a WebView: easy to write, and the WebView costs memory only while the app is open.
Something that is always running (a home screen, a widget, anything in the background) should be native
instead: a running WebView takes roughly 100 MB, a plain Android screen a few MB. With `native: true` in
`app.yml` the app *is* its own Java in `apps/<slug>/android/`:
- `manifest.xml` declares its activities, including the way in (a `LAUNCHER` and/or `HOME` intent filter;
  the build checks there is one), plus receivers, services etc.
- `java/`: package `store.shell`, so `R`, `BuildConfig` and the helpers below need no imports. Android's own
  classes only (no libraries); draw with Views or a `Canvas`, and stop animating when not visible.
- `res/`: its layouts, drawables, strings. The theme `@style/ShellTheme` (window = `background`) is there.
- `web/` is optional. Without it the APK has no WebView code at all, and template changes other than the
  Gradle files, `res/` and `template/native/` don't update it. With it, the page is a second screen
  (`store.shell.MainActivity`, not in the launcher) for things like settings, with `window.genie` as usual
  (and `genie.launcher` if the app has `launcher`): open it with `Genie.openPage(context, "#settings")`, and
  add a JavaScript interface between the two in `AppNative.attach` (see above).
- Capabilities: only `internet`, `microphone`, `location` and `launcher`; they add permissions and what the
  app may see (`launcher`: every app with a launcher icon), not intent filters: declare those yourself.
- `template/native/java/` is shared by every native app (and by no web app): `Genie` gives `versionCode`,
  `latest()`, `notes()`, `openStore()`, `openSettings()`, `openPage()`, and `offered()`/`dismiss()`, the
  daily 17:00 update offer web apps show as a banner; a native app shows it its own way (call it off the
  main thread). Put a helper there only if several native apps need it.
- `source:` can bring the native part too: `android: <folder>` in it (with `java/`, `res/`, `manifest.xml`).
- `scripts/check.py` can only open the page; there is no Android SDK in a fresh session, so the Java is
  first compiled by the workflow: after pushing, watch the run and read the log if the app failed.

## window.genie

Built by `genie.js`, which the shell puts at the top of every page, so it is there before the page's
own scripts run. Areas marked with a capability exist only when the app has it (`if (genie.alarms)`).

- `genie.capabilities` (array), `genie.has(name)`, and `genie.on(event, fn)` (returns an `off()`),
  the same as `window.addEventListener('genie:' + event, fn)`. Events: `resume` (app came to the front),
  `update` (a newer version turned up), `insets`, `back`/`home` (launcher), `alarm`/`intent` (alarms).
- `genie.app`: `version` (`{code, name}`), `latest()` (newest version the store knows, -1 if unknown),
  `updateAvailable()`, `openInStore()` (Genie on this app's page), `openStore()` (just Genie's list),
  `networkAllowed()` (false without `internet`, or when the owner switched Network off for the app, as
  GrapheneOS allows; ask only when a feature needs it, with a button calling `openSettings()`), `openSettings()`.
  `notes()` (what the newer releases are about, `[{versionCode, versionName, text}]` newest first, see
  "Release notes" below) and `banner(false)` (turn off the shell's update banner, for an app that shows
  `notes()` its own way; most apps never need this).
  Update info works offline: it is from the store app's last sync, and opening an app asks the store to
  refresh a list older than a minute (then `update` fires). Apps don't need their own update banner:
  the shell shows one (see "The update banner" below). Apps that need fresh *data* fetch it themselves (`internet`).
- `genie.screen`: `keepOn(bool)`, `brightness(0..1)` (this window only; `-1` = system setting),
  `showKeyboard()` (focus the page and raise the soft keyboard: call after focusing an input on open),
  `fullscreen(bool)` (hide the status and navigation bars; turn it off again when done),
  `statusBar(bool)` (false: hide only the status bar, page reaches the top edge),
  `underStatusBar(bool)` (page reaches the top edge under a transparent status bar; `insetTop()` gives its
  height in CSS px, `insets` fires when it changes). The status and navigation bars follow the page by
  themselves: they take the colours at its top and bottom edges whenever anything on it changes, and on every
  frame while a colour on it fades, so they fade exactly with the page; icons turn dark or light to suit.
  `barColor(css)` is only for colours the shell can't see (e.g. a canvas); `barColor('')` hands the bars back.
- `genie.device`: `battery()` (`{level: percent or -1, charging}`), `vibrate(ms)`,
  `torchLevels()` (0 none, 1 on/off, n>1 dimmable) and `torch(level)` (0 off; no permission needed;
  turned off when the app closes).
- `genie.media`: `volume()` / `setVolume(0..1)` (the phone's media volume) and
  `key('play'|'pause'|'toggle'|'next'|'previous')` (a media key for whichever app played last, e.g. Spotify).
- `genie.alarms` (`alarms`; see `apps/time`, `template/.../Alarms.java`): `set(list)` with
  `[{id, at (epoch ms), label, kind?, text?}]`: the earliest future one is armed with
  AlarmManager.setAlarmClock; when it goes off a full-screen notification opens the app over the lock
  screen and `alarm` fires; `kind: 'notify'` only posts a plain notification with `text`. The list survives
  reboots; hand over enough future moments (Time sends 60 days). `ringing()` (`{id, at}` or null), `done()`,
  `access()` (`{notifications, fullScreen, exact}`), `fix(key)`, and `request()` (another app's
  SET_ALARM/SET_TIMER/SHOW_ALARMS request, announced by `intent`, or null).
- Opening at a screen: an intent with the extra `MainActivity.EXTRA_HASH` (e.g. from an app's own
  widget, with a hash like '#alarm') loads the page at that hash, or sets `location.hash` if the
  app is already open (listen for `hashchange`). Keep `location.hash` in step with the screen shown
  (`history.replaceState`) so a tap always changes it.
- `genie.store` (`store`, Genie only): see `genie/web/app.js` and `StoreApi.java`.
- `genie.launcher` (`launcher`): `apps()` (`[{pkg, activity, label}]`), `iconUrl(pkg)` (for `<img src>`),
  `launch(pkg, activity)`, `appInfo(pkg)`, `homeSettings()`, `expandNotifications()` (pull down the shade;
  false if not allowed). Reload the list on `resume`; `home` is Home pressed while home, and `back`
  replaces closing (Back never closes a home screen).

## Updating an app
Edit its files and push. The version is the time of the last commit touching the app (or `template/`),
so every change automatically becomes an update on the phone. Never change `id`.

### The update banner and release notes
Updates are quiet during the day: they wait in Genie until the owner taps Update. Once a day, the first
time an app is open from 17:00 on (local time), it checks whether the store knows a newer version of it
whose last change is more than an hour old. If so, it shows a banner at the top with an Update button
(Genie on the app's page) and ×; it stays until the app is updated or the owner taps × (then it comes
back only when a later daily check finds an even newer version). Before 17:00 nothing is checked, and a
missed day is not made up for in the morning. Genie itself is not part of this: it shows its banner
whenever a release with a note turns up. The logic is in `template/app/src/main/assets/genie.js`.

When a release is worth telling the owner about, add a line to the commit message; the banner lists it
(otherwise it says just "A new version is ready"), and Genie lists it under "What's new":

```
Time: timers wake the screen

Update-note: Timers now wake the screen when they end.
```

A note belongs to the apps whose folders the commit touches; a commit that touches no app folder (only
`template/` or `genie/`) speaks for every app, and Genie's own notes come from `genie/`, `store.yml`
and `template/`. Only add a note when the owner asks for one or the change matters to them (a fix they
reported, a new feature); a note on every tweak is noise.

## Layout
- `store.yml`: store name/description/author/colors, and Genie's id and icon.
- `genie/web/`: Genie, the store app's pages (HTML/JS like any app, `python scripts/check.py genie`).
  It is the shared shell with the `store` capability (Genie only): `genie.store` lists the apps
  from `<site>/store.json` and installs them. Downloading, verifying and installing stay native
  (`StoreApi`, `Installer`): any APK whose SHA-256 differs from the index or whose signing certificate
  differs from Genie's own is refused. Its launcher entry is the alias `store.genie.MainActivity`, the
  name the first, native Genie had: keep it, apps and home screens rely on it. Changing `genie/`,
  `store.yml` or `template/` updates Genie.
- `template/`: the one Android project (Java, WebView shell, no dependencies) that wraps each web app:
  `MainActivity` (the WebView, serving files, lifecycle), one `*Api.java` per `window.genie` area, and
  `assets/genie.js`; also Genie's store code (`StoreApi`, `Store`, `Installer`, `InstallReceiver`,
  `VersionProvider`, `Net`). Changing it rebuilds and updates *every* app and Genie, except
  `template/native/` (native apps' shared helpers), which updates only native apps.
- `template/shared/`: what every app has, web and native (not Genie): `HandOver` gives a copy of what the app has
  saved to the app that replaces it in the new Genie (genie-cloud), and only to that person's: it looks at the caller's
  certificate and asks. People are in `HandOver.PEOPLE`. What is given is up to `HandOverData`: for web apps
  localStorage and IndexedDB, through `assets/carry.js` (the same file is in genie-cloud's shell); a native app has
  its own in `apps/<slug>/android/`. Never anything secret (keys, pairings): native prefs are left out unless named there.
- `scripts/build.py`: builds all apps and the store app, runs `fdroid update`, writes `store.json`
  and renders `site/index.html` into `_site/`.
  `SKIP_ANDROID=1 python scripts/build.py` previews the site without an Android SDK.
- `scripts/check.py`: opens apps as the phone does and reports errors (step 4 above).
- Signing: secrets `KEYSTORE_BASE64` (base64 PKCS12, alias `store`) and `KEYSTORE_PASSWORD`. Never commit keys.
