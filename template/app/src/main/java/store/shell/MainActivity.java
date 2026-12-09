package store.shell;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Insets;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraManager;
import android.os.BatteryManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.content.ComponentName;
import android.content.pm.ResolveInfo;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.drawable.AdaptiveIconDrawable;
import android.graphics.drawable.Drawable;
import android.provider.Settings;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.MimeTypeMap;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.ByteArrayOutputStream;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Hosts the app's web content (assets/www) in a WebView.
 *
 * Content is served from https://appassets.androidplatform.net/ (a host reserved
 * for exactly this purpose) instead of file://, so the app gets a stable secure
 * origin: localStorage, IndexedDB, ES modules and fetch() of bundled files all work.
 * Links to any other host open in the system browser.
 */
public class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String START_URL = "https://" + HOST + "/index.html";

    private WebView web;
    private FrameLayout root;
    private boolean immersive;   // genie.fullscreen(true): system bars hidden, content under the cutout too
    private boolean hideStatus;  // genie.statusBar(false): only the status bar hidden, navigation kept
    private boolean underStatus; // genie.underStatusBar(true): page reaches the top edge, status bar drawn over it
    private volatile int insetTop; // height of the status bar area the page is under, in CSS px
    private int cutoutMode;
    private int barColor;          // colour behind the status bar: the page's own colour at the top edge
    private int navColor;          // and behind the navigation bar, from the bottom edge
    private boolean barColorSet;   // the page chose it with genie.barColor(), so stop guessing

    /** Finds the colours at the top and bottom edges of the page (a theme-color meta wins for the top) and hands
     *  them to the bars, so the status and navigation bars look like part of the app. */
    private static final String BAR_JS = "(function(){if(!window.genie||!genie._autoBarColor)return;"
            + "function bg(el){for(;el&&el.nodeType===1;el=el.parentElement){var v=getComputedStyle(el).backgroundColor;"
            + "if(v&&v!=='transparent'&&!/,\\s*0\\)$/.test(v))return v;}"
            + "var d=getComputedStyle(document.body||document.documentElement).backgroundColor;return d&&d!=='transparent'&&!/,\\s*0\\)$/.test(d)?d:'';}"
            + "function at(y){var w=innerWidth,xs=[w/2,8,w-8];for(var i=0;i<xs.length;i++){var e=document.elementFromPoint(xs[i],y);"
            + "if(e&&e.tagName!=='CANVAS'){var c=bg(e);if(c)return c;}}return bg(document.body);}"
            + "function pick(){var top='',ms=document.querySelectorAll('meta[name=theme-color]');"
            + "for(var i=0;i<ms.length;i++){var m=ms[i];if(!m.media||matchMedia(m.media).matches){top=m.content;break;}}"
            + "if(!top)top=at(1);var bot=at(innerHeight-2)||top;if(top)genie._autoBarColor(String(top),String(bot));}"
            + "pick();setTimeout(pick,300);setTimeout(pick,1500);"
            + "if(!window.__genieBar){window.__genieBar=1;var q=matchMedia('(prefers-color-scheme: dark)');"
            + "if(q.addEventListener)q.addEventListener('change',function(){setTimeout(pick,60);});"
            + "addEventListener('hashchange',function(){setTimeout(pick,120);});"
            + "document.addEventListener('visibilitychange',function(){if(!document.hidden)setTimeout(pick,60);});}})();";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        root = new FrameLayout(this);
        cutoutMode = getWindow().getAttributes().layoutInDisplayCutoutMode;
        barColor = navColor = getColor(R.color.app_background);
        root.setBackgroundColor(barColor);
        web = new WebView(this);
        web.setBackgroundColor(getColor(R.color.app_background));
        root.addView(web, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));

        // Android 15+ draws apps edge-to-edge; keep content clear of the system bars and keyboard
        // (except where the app asked to use that space: genie.fullscreen / genie.statusBar).
        if (Build.VERSION.SDK_INT >= 30) {
            root.setOnApplyWindowInsetsListener((v, insets) -> {
                if (Build.VERSION.SDK_INT < 35 && !immersive && !hideStatus && !underStatus) {   // the window fits the bars itself
                    v.setPadding(0, 0, 0, 0);
                    return insets;
                }
                Insets i = insets.getInsets(
                        android.view.WindowInsets.Type.systemBars()
                                | android.view.WindowInsets.Type.displayCutout()
                                | android.view.WindowInsets.Type.ime());
                if (immersive) v.setPadding(0, 0, 0, 0);
                else v.setPadding(i.left, hideStatus || underStatus ? 0 : i.top, i.right, i.bottom);
                int top = underStatus && !immersive ? Math.round(i.top / getResources().getDisplayMetrics().density) : 0;
                if (top != insetTop) { insetTop = top; dispatch("genie:insets"); }
                return android.view.WindowInsets.CONSUMED;
            });
        }
        setContentView(root);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setTextZoom(100);

        // window.genie: lets the app check for its own updates and open its page in the store.
        web.addJavascriptInterface(new GenieBridge(), "genie");

        // Needed for alert()/confirm()/prompt() to show dialogs at all, and for <input type="file">.
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, android.webkit.ValueCallback<Uri[]> callback,
                                             FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                try {
                    startActivityForResult(params.createIntent(), PICK_FILE);
                } catch (ActivityNotFoundException e) {
                    fileCallback = null;
                    callback.onReceiveValue(null);
                    return false;
                }
                return true;
            }

            // getUserMedia({audio}) for apps with `microphone: true` (RECORD_AUDIO in the manifest).
            // Only audio is ever granted; without the manifest permission the request is simply denied.
            @Override
            public void onPermissionRequest(android.webkit.PermissionRequest request) {
                runOnUiThread(() -> {
                    boolean audio = false;
                    for (String r : request.getResources())
                        if (android.webkit.PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r)) audio = true;
                    if (!audio) { request.deny(); return; }
                    if (checkSelfPermission("android.permission.RECORD_AUDIO") == PackageManager.PERMISSION_GRANTED) {
                        request.grant(new String[]{android.webkit.PermissionRequest.RESOURCE_AUDIO_CAPTURE});
                        return;
                    }
                    if (micRequest != null) micRequest.deny();
                    micRequest = request;
                    requestPermissions(new String[]{"android.permission.RECORD_AUDIO"}, MIC);
                });
            }

            @Override
            public void onPermissionRequestCanceled(android.webkit.PermissionRequest request) {
                if (micRequest == request) micRequest = null;
            }
        });

        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (!HOST.equals(url.getHost())) return null;
                String path = url.getPath();
                if (BuildConfig.LAUNCHER && path != null && path.startsWith("/__icon/")) {
                    return serveIcon(path.substring("/__icon/".length()).replace(".png", ""));
                }
                return serveAsset(path);
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                view.evaluateJavascript(BAR_JS, null);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (HOST.equals(url.getHost())) return false;
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, url));
                } catch (ActivityNotFoundException ignored) {
                }
                return true;
            }
        });

        clockIntent(getIntent());
        if (savedInstanceState != null) {
            web.restoreState(savedInstanceState);
        } else {
            web.loadUrl(START_URL);
        }
    }

    private WebResourceResponse serveAsset(String path) {
        if (path == null || path.isEmpty() || path.endsWith("/")) {
            path = (path == null ? "/" : path) + "index.html";
        }
        if (path.contains("..")) return notFound();
        try {
            InputStream in = getAssets().open("www" + path);
            WebResourceResponse r = new WebResourceResponse(mimeType(path), "utf-8", in);
            r.setResponseHeaders(Collections.singletonMap("Cache-Control", "no-cache"));
            return r;
        } catch (IOException e) {
            return notFound();
        }
    }

    private static WebResourceResponse notFound() {
        return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found",
                Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
    }

    private static String mimeType(String path) {
        String ext = MimeTypeMap.getFileExtensionFromUrl(path).toLowerCase();
        switch (ext) {
            case "html": case "htm": return "text/html";
            case "js": case "mjs": return "text/javascript";
            case "css": return "text/css";
            case "json": case "webmanifest": return "application/json";
            case "svg": return "image/svg+xml";
            case "wasm": return "application/wasm";
        }
        String t = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
        return t != null ? t : "application/octet-stream";
    }

    // ------------------------------------------------------------ launcher support

    private final Map<String, byte[]> iconCache = new HashMap<>();

    /** Icon of an installed app as PNG, full-bleed (adaptive icons unmasked) so the page can shape it. */
    private WebResourceResponse serveIcon(String pkg) {
        byte[] png;
        synchronized (iconCache) {
            png = iconCache.get(pkg);
        }
        if (png == null) {
            try {
                Drawable d = getPackageManager().getApplicationIcon(pkg);
                int size = 192;
                Bitmap bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
                Canvas c = new Canvas(bmp);
                if (d instanceof AdaptiveIconDrawable) {
                    AdaptiveIconDrawable a = (AdaptiveIconDrawable) d;
                    int inset = size / 4; // layers are 108dp, the visible part 72dp
                    for (Drawable layer : new Drawable[]{a.getBackground(), a.getForeground()}) {
                        if (layer == null) continue;
                        layer.setBounds(-inset, -inset, size + inset, size + inset);
                        layer.draw(c);
                    }
                } else {
                    d.setBounds(0, 0, size, size);
                    d.draw(c);
                }
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                bmp.compress(Bitmap.CompressFormat.PNG, 100, out);
                png = out.toByteArray();
                synchronized (iconCache) {
                    iconCache.put(pkg, png);
                }
            } catch (PackageManager.NameNotFoundException | RuntimeException e) {
                return notFound();
            }
        }
        return new WebResourceResponse("image/png", null, new ByteArrayInputStream(png));
    }

    private void dispatch(String event) {
        if (web != null) web.evaluateJavascript("window.dispatchEvent(new Event('" + event + "'))", null);
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) web.onResume();
        dispatch("genie:resume");
        checkForUpdate(0);
    }

    /** The newest version Genie knows of for this app, or -1. Asking also lets Genie refresh its list if it is stale. */
    private long queryLatest() {
        if (BuildConfig.STORE_ID.isEmpty()) return -1;
        Uri uri = Uri.parse("content://" + BuildConfig.STORE_ID + ".versions/");
        try (Cursor c = getContentResolver().query(uri, null, null, null, null)) {
            if (c != null && c.moveToFirst()) return c.getLong(0);
        } catch (RuntimeException ignored) {
        }
        return -1;
    }

    private long announced = -1;
    private int checkRound;

    /**
     * On opening: ask Genie now (which starts a quick refresh of its list if needed), then a few
     * more times over the next 15 seconds. When a newer version turns up, the page gets genie:update.
     */
    private void checkForUpdate(int attempt) {
        if (BuildConfig.STORE_ID.isEmpty()) return;
        if (attempt == 0) checkRound++;
        final int round = checkRound;
        new Thread(() -> {
            long latest = queryLatest();
            long mine;
            try {
                mine = getPackageManager().getPackageInfo(getPackageName(), 0).getLongVersionCode();
            } catch (PackageManager.NameNotFoundException e) {
                return;
            }
            runOnUiThread(() -> {
                if (round != checkRound || isFinishing()) return;   // reopened meanwhile: a newer round runs
                if (latest > mine && latest != announced) { announced = latest; dispatch("genie:update"); }
                if (attempt < 3 && web != null) web.postDelayed(() -> checkForUpdate(attempt + 1), 5000);
            });
        }).start();
    }

    @Override
    protected void onPause() {
        super.onPause();
        if (web != null) web.onPause(); // stop animations and timers while not on screen
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (clockIntent(intent)) return;
        dispatch("genie:home"); // Home pressed while already home
    }

    // ------------------------------------------------------------ clock apps (app.yml: alarms: true)

    private volatile String lastIntent = "";

    /**
     * An alarm going off (from Alarms' notification) or another app asking the clock for something
     * (set an alarm or timer, show alarms). Shows the app over the lock screen for an alarm and tells
     * the page: genie:alarm (then genie.ringing()) or genie:intent (then genie.clockIntent()).
     */
    private boolean clockIntent(Intent intent) {
        if (!BuildConfig.ALARMS || intent == null) return false;
        if (intent.hasExtra(Alarms.EXTRA_ID)) {
            intent.removeExtra(Alarms.EXTRA_ID);
            overLock(true);
            dispatch("genie:alarm");
            return true;
        }
        String a = intent.getAction();
        if (a == null || !a.startsWith("android.intent.action.") || Intent.ACTION_MAIN.equals(a)) return false;
        try {
            JSONObject o = new JSONObject().put("action", a.substring("android.intent.action.".length()));
            Bundle x = intent.getExtras();
            if (x != null) {
                for (String k : new String[]{"android.intent.extra.alarm.HOUR", "android.intent.extra.alarm.MINUTES",
                        "android.intent.extra.alarm.LENGTH"}) {
                    if (x.containsKey(k)) o.put(k.substring(k.lastIndexOf('.') + 1).toLowerCase(), x.getInt(k));
                }
                String msg = x.getString("android.intent.extra.alarm.MESSAGE");
                if (msg != null) o.put("message", msg);
                o.put("skipUi", x.getBoolean("android.intent.extra.alarm.SKIP_UI", false));
                java.util.ArrayList<Integer> days = x.getIntegerArrayList("android.intent.extra.alarm.DAYS");
                if (days != null) o.put("days", new JSONArray(days));   // Calendar.SUNDAY = 1 … SATURDAY = 7
            }
            lastIntent = o.toString();
        } catch (org.json.JSONException e) {
            return false;
        }
        dispatch("genie:intent");
        return true;
    }

    private void overLock(boolean on) {
        setShowWhenLocked(on);
        setTurnScreenOn(on);
    }

    /**
     * Exposed to JavaScript as window.genie. Works offline: the newest version comes from
     * the store app's last sync, via its content provider.
     */
    private final class GenieBridge {
        @JavascriptInterface
        public long versionCode() {
            return self().getLongVersionCode();
        }

        @JavascriptInterface
        public String versionName() {
            return self().versionName;
        }

        /** Keep the screen from sleeping while this app is in front (e.g. while casting a game). */
        @JavascriptInterface
        public void keepScreenOn(boolean on) {
            runOnUiThread(() -> {
                if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            });
        }

        /** Home-screen clock widget (app.yml: widget: clock): its colours, theme and format, as JSON
         *  {light:{bg,fg}, dark:{bg,fg}, theme: light|dark|system|sleep, bed, wake, h24, date}. */
        @JavascriptInterface
        public void widget(String json) {
            ClockWidget.configure(MainActivity.this, json);
        }

        /** Focus the page and raise the soft keyboard (e.g. to start typing straight away on open). */
        @JavascriptInterface
        public void showKeyboard() {
            runOnUiThread(() -> {
                web.requestFocus();
                android.view.inputmethod.InputMethodManager imm =
                        getSystemService(android.view.inputmethod.InputMethodManager.class);
                if (imm != null) imm.showSoftInput(web, 0);
            });
        }

        /** True fullscreen: hides the status and navigation bars (a swipe from the edge shows them briefly). */
        @JavascriptInterface
        public void fullscreen(boolean on) {
            runOnUiThread(() -> { immersive = on; applyBars(); });
        }

        /** Let the page reach the top edge with the status bar drawn over it (transparent, light icons). */
        @JavascriptInterface
        public void underStatusBar(boolean on) {
            runOnUiThread(() -> { underStatus = on; applyBars(); });
        }

        /** How far down the status bar reaches over the page, in CSS px (0 unless underStatusBar is on). */
        @JavascriptInterface
        public int insetTop() {
            return insetTop;
        }

        /** The colour behind the status and navigation bars ("#rrggbb" or "rgb(...)"); the icons turn dark or
         *  light to suit it. Normally picked up from the page's background; call this if the page changes theme. */
        @JavascriptInterface
        public void barColor(String css) {
            Integer c = parseColor(css);
            if (c == null) return;
            runOnUiThread(() -> { barColorSet = true; barColor = navColor = c; applyBars(); });
        }

        @JavascriptInterface
        public void _autoBarColor(String top, String bottom) {
            Integer c = parseColor(top), n = parseColor(bottom);
            if (c == null) return;
            int nav = n == null ? c : n;
            runOnUiThread(() -> { if (!barColorSet && (c != barColor || nav != navColor)) { barColor = c; navColor = nav; applyBars(); } });
        }

        /** Hide (false) or show (true) just the status bar; the navigation buttons stay. The page then reaches the top edge. */
        @JavascriptInterface
        public void statusBar(boolean visible) {
            runOnUiThread(() -> { hideStatus = !visible; applyBars(); });
        }

        /** Screen brightness for this window only, 0..1; a negative value returns to the system setting. */
        @JavascriptInterface
        public void setBrightness(float level) {
            runOnUiThread(() -> {
                WindowManager.LayoutParams lp = getWindow().getAttributes();
                lp.screenBrightness = level < 0 ? WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE : Math.min(1f, level);
                getWindow().setAttributes(lp);
            });
        }

        /** Battery charge in percent (0-100), or -1 if unknown. */
        @JavascriptInterface
        public int battery() {
            BatteryManager bm = getSystemService(BatteryManager.class);
            int v = bm == null ? -1 : bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY);
            return v < 0 || v > 100 ? -1 : v;
        }

        @JavascriptInterface
        public boolean charging() {
            BatteryManager bm = getSystemService(BatteryManager.class);
            return bm != null && bm.isCharging();
        }

        /** The flashlight: 0 = none, 1 = on/off only, n > 1 = dimmable in n steps (Android 13+). */
        @JavascriptInterface
        public int torchLevels() {
            return torchCamera() == null ? 0 : torchMax;
        }

        /** Sets the flashlight: 0 is off, 1..torchLevels() is on at that strength. False if it failed. */
        @JavascriptInterface
        public boolean torch(int level) {
            String id = torchCamera();
            if (id == null) return false;
            try {
                CameraManager cm = getSystemService(CameraManager.class);
                if (level > 0 && torchMax > 1 && Build.VERSION.SDK_INT >= 33) {
                    cm.turnOnTorchWithStrengthLevel(id, Math.min(level, torchMax));
                } else {
                    cm.setTorchMode(id, level > 0);
                }
                torchOn = level > 0;
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        /** Newest version the store knows of, or -1 if the store isn't installed or hasn't synced. */
        @JavascriptInterface
        public long latestVersionCode() {
            return queryLatest();
        }

        @JavascriptInterface
        public boolean updateAvailable() {
            return latestVersionCode() > versionCode();
        }

        /** Opens Genie's main list, nothing else. False if no store. */
        @JavascriptInterface
        public boolean openStore() {
            try {
                startActivity(new Intent(Intent.ACTION_MAIN)
                        .setClassName(BuildConfig.STORE_ID, "store.genie.MainActivity")
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                return true;
            } catch (RuntimeException e) {
                return false;
            }
        }

        /** Opens Genie on this app's page (its details, with an Update button if there is one). */
        @JavascriptInterface
        public boolean openInStore() {
            try {
                Intent i = new Intent(Intent.ACTION_MAIN)
                        .setClassName(BuildConfig.STORE_ID, "store.genie.MainActivity")
                        .putExtra("app_id", getPackageName())
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(i);
                return true;
            } catch (RuntimeException e) {
                return false;
            }
        }

        /**
         * Presses a media key for whichever app last played (Spotify, a podcast app…): "play", "pause",
         * "toggle", "next", "previous". Lets a page start or stop that app's music without leaving the page.
         */
        @JavascriptInterface
        public boolean mediaKey(String key) {
            int code;
            switch (key == null ? "" : key) {
                case "play": code = android.view.KeyEvent.KEYCODE_MEDIA_PLAY; break;
                case "pause": code = android.view.KeyEvent.KEYCODE_MEDIA_PAUSE; break;
                case "toggle": code = android.view.KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE; break;
                case "next": code = android.view.KeyEvent.KEYCODE_MEDIA_NEXT; break;
                case "previous": code = android.view.KeyEvent.KEYCODE_MEDIA_PREVIOUS; break;
                default: return false;
            }
            try {
                android.media.AudioManager am = getSystemService(android.media.AudioManager.class);
                am.dispatchMediaKeyEvent(new android.view.KeyEvent(android.view.KeyEvent.ACTION_DOWN, code));
                am.dispatchMediaKeyEvent(new android.view.KeyEvent(android.view.KeyEvent.ACTION_UP, code));
                return true;
            } catch (RuntimeException e) {
                return false;
            }
        }

        /** False if the app may not use the network (GrapheneOS lets the owner switch it off per app). */
        @JavascriptInterface
        public boolean networkAllowed() {
            return checkSelfPermission(android.Manifest.permission.INTERNET) == PackageManager.PERMISSION_GRANTED;
        }

        /** Opens this app's page in Android's settings (permissions such as Network, notifications…). */
        @JavascriptInterface
        public void openAppSettings() {
            runOnUiThread(() -> startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    Uri.parse("package:" + getPackageName())).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)));
        }

        // ---- clock apps only (app.yml: alarms: true) ----

        /** Hands over the upcoming alarm moments, JSON [{id, at (epoch ms), label}]. False if the system refused. */
        @JavascriptInterface
        public boolean setAlarms(String json) {
            return BuildConfig.ALARMS && Alarms.set(MainActivity.this, json);
        }

        /** The alarm going off right now, JSON {id, at}, or "" if none. */
        @JavascriptInterface
        public String ringing() {
            if (!BuildConfig.ALARMS) return "";
            android.content.SharedPreferences p = Alarms.prefs(MainActivity.this);
            String id = p.getString("ringing", null);
            if (id == null) return "";
            try {
                return new JSONObject().put("id", id).put("at", p.getLong("ringingAt", 0)).toString();
            } catch (org.json.JSONException e) {
                return "";
            }
        }

        /** The alarm was dismissed or snoozed: clears it, removes the notification, the lock screen comes back. */
        @JavascriptInterface
        public void alarmDone() {
            if (!BuildConfig.ALARMS) return;
            Alarms.done(MainActivity.this);
            runOnUiThread(() -> overLock(false));
        }

        /** What alarms need, JSON {notifications, fullScreen, exact}: true when allowed. */
        @JavascriptInterface
        public String alarmAccess() {
            try {
                android.app.NotificationManager nm = getSystemService(android.app.NotificationManager.class);
                android.app.AlarmManager am = getSystemService(android.app.AlarmManager.class);
                return new JSONObject()
                        .put("notifications", nm.areNotificationsEnabled())
                        .put("fullScreen", Build.VERSION.SDK_INT < 34 || nm.canUseFullScreenIntent())
                        .put("exact", Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms())
                        .toString();
            } catch (Exception e) {
                return "{}";
            }
        }

        /** Asks for (or opens the settings page of) one of alarmAccess()'s keys. */
        @JavascriptInterface
        public void fixAlarmAccess(String which) {
            if (!BuildConfig.ALARMS) return;
            runOnUiThread(() -> {
                Uri pkg = Uri.parse("package:" + getPackageName());
                try {
                    if ("notifications".equals(which)) {
                        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission("android.permission.POST_NOTIFICATIONS")
                                != PackageManager.PERMISSION_GRANTED && !askedNotifications) {
                            askedNotifications = true;
                            requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 42);
                        } else {
                            startActivity(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                                    .putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName()));
                        }
                    } else if ("fullScreen".equals(which) && Build.VERSION.SDK_INT >= 34) {
                        startActivity(new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, pkg));
                    } else if ("exact".equals(which) && Build.VERSION.SDK_INT >= 31) {
                        startActivity(new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, pkg));
                    }
                } catch (RuntimeException e) {
                    startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, pkg));
                }
            });
        }

        /** What another app asked for (set alarm/timer, show alarms), JSON {action, hour, minutes, length, message, days, skipUi}, once. */
        @JavascriptInterface
        public String clockIntent() {
            String s = lastIntent;
            lastIntent = "";
            return s;
        }

        /** Vibrates for ms milliseconds (clock apps only). */
        @JavascriptInterface
        public boolean vibrate(int ms) {
            if (!BuildConfig.ALARMS) return false;
            try {
                android.os.Vibrator v = getSystemService(android.os.Vibrator.class);
                if (v == null || !v.hasVibrator()) return false;
                v.vibrate(android.os.VibrationEffect.createOneShot(Math.max(1, Math.min(ms, 5000)),
                        android.os.VibrationEffect.DEFAULT_AMPLITUDE));
                return true;
            } catch (RuntimeException e) {
                return false;
            }
        }

        /** Media volume (what the page's audio plays at), 0..1. */
        @JavascriptInterface
        public float volume() {
            android.media.AudioManager am = getSystemService(android.media.AudioManager.class);
            int max = am.getStreamMaxVolume(android.media.AudioManager.STREAM_MUSIC);
            return max <= 0 ? 0 : am.getStreamVolume(android.media.AudioManager.STREAM_MUSIC) / (float) max;
        }

        /** Sets the media volume, 0..1 (e.g. so an alarm is heard even if media was muted at night). */
        @JavascriptInterface
        public void setVolume(float level) {
            try {
                android.media.AudioManager am = getSystemService(android.media.AudioManager.class);
                int max = am.getStreamMaxVolume(android.media.AudioManager.STREAM_MUSIC);
                am.setStreamVolume(android.media.AudioManager.STREAM_MUSIC,
                        Math.round(Math.max(0f, Math.min(1f, level)) * max), 0);
            } catch (RuntimeException ignored) {   // e.g. Do Not Disturb policy
            }
        }

        // ---- launcher apps only (app.yml: launcher: true) ----

        /** JSON array of launchable apps: [{pkg, activity, label}], excluding this one. */
        @JavascriptInterface
        public String listApps() {
            JSONArray arr = new JSONArray();
            if (!BuildConfig.LAUNCHER) return arr.toString();
            PackageManager pm = getPackageManager();
            Intent main = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
            List<ResolveInfo> found = pm.queryIntentActivities(main, 0);
            for (ResolveInfo ri : found) {
                if (getPackageName().equals(ri.activityInfo.packageName)) continue;
                try {
                    arr.put(new JSONObject()
                            .put("pkg", ri.activityInfo.packageName)
                            .put("activity", ri.activityInfo.name)
                            .put("label", String.valueOf(ri.loadLabel(pm))));
                } catch (org.json.JSONException ignored) {
                }
            }
            synchronized (iconCache) {
                iconCache.clear(); // icons may have changed with app updates
            }
            return arr.toString();
        }

        /** URL the page can use in <img src> for an app's icon. */
        @JavascriptInterface
        public String iconUrl(String pkg) {
            return "/__icon/" + pkg + ".png";
        }

        @JavascriptInterface
        public boolean launch(String pkg, String activity) {
            if (!BuildConfig.LAUNCHER) return false;
            try {
                startActivity(new Intent(Intent.ACTION_MAIN)
                        .addCategory(Intent.CATEGORY_LAUNCHER)
                        .setComponent(new ComponentName(pkg, activity))
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED));
                return true;
            } catch (RuntimeException e) {
                return false;
            }
        }

        /** Opens Android's App info page (uninstall, permissions, storage…). */
        @JavascriptInterface
        public void appInfo(String pkg) {
            if (!BuildConfig.LAUNCHER) return;
            startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + pkg))
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        }

        /** Pulls down the notification shade (launchers only). Uses a non-public call most
         *  launchers rely on; returns false if the system refuses, so the page can fall back. */
        @JavascriptInterface
        public boolean expandNotifications() {
            if (!BuildConfig.LAUNCHER) return false;
            try {
                Object sb = getSystemService("statusbar");
                Class.forName("android.app.StatusBarManager").getMethod("expandNotificationsPanel").invoke(sb);
                return true;
            } catch (Exception | LinkageError e) {
                return false;
            }
        }

        /** Opens the system's "choose default home app" settings. */
        @JavascriptInterface
        public void homeSettings() {
            if (!BuildConfig.LAUNCHER) return;
            startActivity(new Intent(Settings.ACTION_HOME_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        }

        private PackageInfo self() {
            try {
                return getPackageManager().getPackageInfo(getPackageName(), 0);
            } catch (PackageManager.NameNotFoundException e) {
                throw new IllegalStateException(e);
            }
        }
    }

    // ------------------------------------------------------------ fullscreen

    @SuppressWarnings("deprecation")
    private void applyBars() {
        boolean any = immersive || hideStatus || underStatus;
        android.view.Window w = getWindow();
        WindowManager.LayoutParams lp = w.getAttributes();
        lp.layoutInDisplayCutoutMode = any && Build.VERSION.SDK_INT >= 30
                ? WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
                : any ? WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES : cutoutMode;
        w.setAttributes(lp);
        if (Build.VERSION.SDK_INT >= 30) {
            if (Build.VERSION.SDK_INT < 35) {
                w.setDecorFitsSystemWindows(!any);
                w.setStatusBarColor(underStatus ? android.graphics.Color.TRANSPARENT : barColor);
                w.setNavigationBarColor(navColor);
            }
            android.view.WindowInsetsController c = w.getInsetsController();
            if (c != null) {
                c.setSystemBarsBehavior(android.view.WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                int lightStatus = android.view.WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS;
                int lightNav = android.view.WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                // a light background needs dark icons
                c.setSystemBarsAppearance((isLight(barColor) && !underStatus ? lightStatus : 0) | (isLight(navColor) ? lightNav : 0),
                        lightStatus | lightNav);
                if (immersive) {
                    c.hide(android.view.WindowInsets.Type.systemBars());
                } else {
                    c.show(android.view.WindowInsets.Type.navigationBars());
                    if (hideStatus) c.hide(android.view.WindowInsets.Type.statusBars());
                    else c.show(android.view.WindowInsets.Type.statusBars());
                }
            }
        } else {
            w.getDecorView().setSystemUiVisibility(immersive
                    ? android.view.View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | android.view.View.SYSTEM_UI_FLAG_FULLSCREEN
                      | android.view.View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | android.view.View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                      | android.view.View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | android.view.View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                    : hideStatus ? android.view.View.SYSTEM_UI_FLAG_FULLSCREEN : 0);
        }
        root.setBackground(new android.graphics.drawable.GradientDrawable(   // status colour at the top, nav colour at the bottom
                android.graphics.drawable.GradientDrawable.Orientation.TOP_BOTTOM, new int[] { barColor, barColor, navColor, navColor }));
        root.requestApplyInsets();
    }

    private static boolean isLight(int c) {
        int r = (c >> 16) & 255, g = (c >> 8) & 255, b = c & 255;
        return 0.299 * r + 0.587 * g + 0.114 * b > 150;
    }

    /** "#rgb", "#rrggbb", "rgb(r, g, b)" or "rgba(r, g, b, a)" to an opaque colour; null if it can't tell. */
    private static Integer parseColor(String css) {
        if (css == null) return null;
        String s = css.trim().toLowerCase(java.util.Locale.ROOT);
        try {
            if (s.startsWith("#")) {
                String h = s.substring(1);
                if (h.length() == 3 || h.length() == 4)
                    h = "" + h.charAt(0) + h.charAt(0) + h.charAt(1) + h.charAt(1) + h.charAt(2) + h.charAt(2);
                if (h.length() == 8) h = h.substring(0, 6);
                if (h.length() != 6) return null;
                return 0xff000000 | Integer.parseInt(h, 16);
            }
            if (s.startsWith("rgb")) {
                String[] p = s.substring(s.indexOf('(') + 1, s.indexOf(')')).split("[,\\s/]+");
                int r = Math.round(Float.parseFloat(p[0])), g = Math.round(Float.parseFloat(p[1])), b = Math.round(Float.parseFloat(p[2]));
                return 0xff000000 | (Math.max(0, Math.min(255, r)) << 16) | (Math.max(0, Math.min(255, g)) << 8) | Math.max(0, Math.min(255, b));
            }
        } catch (RuntimeException e) {
            return null;
        }
        return null;
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus && (immersive || hideStatus || underStatus)) applyBars();   // e.g. after a dialog or coming back to the app
    }

    // ------------------------------------------------------------ flashlight

    private String torchId;
    private int torchMax = 1;
    private boolean torchSearched, torchOn;

    /** The back camera with a flash, found once. No permission is needed to switch its torch. */
    private synchronized String torchCamera() {
        if (torchSearched) return torchId;
        torchSearched = true;
        try {
            CameraManager cm = getSystemService(CameraManager.class);
            for (String id : cm.getCameraIdList()) {
                CameraCharacteristics c = cm.getCameraCharacteristics(id);
                if (!Boolean.TRUE.equals(c.get(CameraCharacteristics.FLASH_INFO_AVAILABLE))) continue;
                Integer facing = c.get(CameraCharacteristics.LENS_FACING);
                if (torchId != null && (facing == null || facing != CameraCharacteristics.LENS_FACING_BACK)) continue;
                torchId = id;
                torchMax = 1;
                if (Build.VERSION.SDK_INT >= 33) {
                    Integer max = c.get(CameraCharacteristics.FLASH_INFO_STRENGTH_MAXIMUM_LEVEL);
                    if (max != null && max > 1) torchMax = max;
                }
                if (facing != null && facing == CameraCharacteristics.LENS_FACING_BACK) break;
            }
        } catch (Exception e) {
            torchId = null;
        }
        return torchId;
    }

    @Override
    protected void onDestroy() {
        if (torchOn && torchId != null) {
            try {
                getSystemService(CameraManager.class).setTorchMode(torchId, false);
            } catch (Exception ignored) {
            }
        }
        super.onDestroy();
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        web.saveState(outState);
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (web.canGoBack()) {
            web.goBack();
        } else if (BuildConfig.LAUNCHER) {
            dispatch("genie:back"); // a home screen never closes on Back
        } else {
            super.onBackPressed();
        }
    }

    private static final int PICK_FILE = 41;
    private static final int MIC = 43;
    private android.webkit.PermissionRequest micRequest;

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {
        if (requestCode == MIC && micRequest != null) {
            if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED)
                micRequest.grant(new String[]{android.webkit.PermissionRequest.RESOURCE_AUDIO_CAPTURE});
            else micRequest.deny();
            micRequest = null;
            return;
        }
        super.onRequestPermissionsResult(requestCode, permissions, results);
    }
    private boolean askedNotifications;
    private android.webkit.ValueCallback<Uri[]> fileCallback;

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == PICK_FILE && fileCallback != null) {
            fileCallback.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultCode, data));
            fileCallback = null;
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }
}
