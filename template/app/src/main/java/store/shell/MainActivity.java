package store.shell;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.MimeTypeMap;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;

/**
 * Hosts the app's web content (assets/www) in a WebView.
 *
 * Content is served from https://appassets.androidplatform.net/ (a host reserved
 * for exactly this purpose) instead of file://, so the app gets a stable secure
 * origin: localStorage, IndexedDB, ES modules and fetch() of bundled files all work.
 * Links to any other host open in the system browser.
 *
 * window.genie is built by assets/genie.js (added to the top of every page) from one native
 * object per area: __genie_app, __genie_screen, … Areas that need a capability (app.yml
 * `capabilities:`) are only added when the app has it, so `if (genie.alarms)` tells the page.
 * Genie itself is this shell too, with the store capability (StoreApi) and its pages in genie/web/.
 */
public class MainActivity extends Activity {
    static final String HOST = "appassets.androidplatform.net";
    private static final String START_URL = "https://" + HOST + "/index.html";
    private static final String GENIE_JS = "/__genie.js";
    private static final byte[] GENIE_TAG = ("<script src=\"" + GENIE_JS + "\"></script>").getBytes(StandardCharsets.UTF_8);

    private static final Set<String> CAPS = new HashSet<>(Arrays.asList(BuildConfig.CAPABILITIES.split(",")));

    /** Whether app.yml lists this capability (internet, microphone, location, alarms, launcher; store for Genie). */
    static boolean can(String capability) {
        return CAPS.contains(capability);
    }

    /** Headers for an app with `threads`: cross-origin isolated, so the page may use SharedArrayBuffer (WebAssembly threads). */
    private static final Map<String, String> ISOLATED = new HashMap<>();
    static {
        ISOLATED.put("Cache-Control", "no-cache");
        ISOLATED.put("Cross-Origin-Opener-Policy", "same-origin");
        ISOLATED.put("Cross-Origin-Embedder-Policy", "require-corp");
    }

    /** Open the page at this hash (e.g. "#alarm"), from a widget tap. */
    static final String EXTRA_HASH = "genie_hash";

    /** True while this app is on screen (the store can then show install confirmations directly). */
    static volatile boolean visible;

    WebView web;
    private FrameLayout root;
    private boolean painted;   // the page has shown its first frame
    private AppApi app;
    private ScreenApi screen;
    private DeviceApi device;
    private AlarmsApi alarms;
    private LauncherApi launcher;
    private StoreApi store;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        root = new FrameLayout(this);
        web = new WebView(this);
        web.setBackgroundColor(getColor(R.color.app_background));
        root.addView(web, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        setContentView(root);

        // Keep the launch screen (or the plain background) until the page has painted, at most 2.5 s:
        // no blank WebView in between, which is what an app looks like while it starts after an update.
        root.getViewTreeObserver().addOnPreDrawListener(new android.view.ViewTreeObserver.OnPreDrawListener() {
            @Override
            public boolean onPreDraw() {
                if (!painted) return false;
                root.getViewTreeObserver().removeOnPreDrawListener(this);
                return true;
            }
        });
        root.postDelayed(() -> { painted = true; root.invalidate(); }, 2500);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setTextZoom(100);
        s.setGeolocationEnabled(can("location"));

        app = new AppApi(this);
        screen = new ScreenApi(this, root);
        device = new DeviceApi(this);
        web.addJavascriptInterface(app, "__genie_app");
        web.addJavascriptInterface(screen, "__genie_screen");
        web.addJavascriptInterface(device, "__genie_device");
        web.addJavascriptInterface(new MediaApi(this), "__genie_media");
        if (can("alarms")) {
            alarms = new AlarmsApi(this);
            web.addJavascriptInterface(alarms, "__genie_alarms");
        }
        if (can("launcher")) {
            launcher = new LauncherApi(this);
            web.addJavascriptInterface(launcher, "__genie_launcher");
        }
        if (can("store")) {
            store = new StoreApi(this);
            web.addJavascriptInterface(store, "__genie_store");
        }

        // The app's own native part (apps/<slug>/android/), if it has one: store.shell.AppNative.attach(activity, web),
        // e.g. Time's home-screen clocks. Looked up by name, as most apps have none.
        try {
            Class.forName("store.shell.AppNative").getMethod("attach", Activity.class, WebView.class).invoke(null, this, web);
        } catch (ClassNotFoundException ignored) {
        } catch (ReflectiveOperationException e) {
            android.util.Log.e("shell", "AppNative.attach", e);
        }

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

            // getUserMedia({audio}) for apps with the microphone capability (RECORD_AUDIO in the manifest).
            // Only audio is ever granted; without the manifest permission the request is simply denied.
            @Override
            public void onPermissionRequest(android.webkit.PermissionRequest request) {
                runOnUiThread(() -> {
                    boolean audio = false;
                    for (String r : request.getResources())
                        if (android.webkit.PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r)) audio = true;
                    if (!audio || !can("microphone")) { request.deny(); return; }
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

            // navigator.geolocation for apps with the location capability (ACCESS_*_LOCATION in the
            // manifest): Android asks the owner once, while the app is in use; never retained by WebView.
            @Override
            public void onGeolocationPermissionsShowPrompt(String origin, android.webkit.GeolocationPermissions.Callback callback) {
                runOnUiThread(() -> {
                    if (!can("location")) { callback.invoke(origin, false, false); return; }
                    if (checkSelfPermission("android.permission.ACCESS_FINE_LOCATION") == PackageManager.PERMISSION_GRANTED
                            || checkSelfPermission("android.permission.ACCESS_COARSE_LOCATION") == PackageManager.PERMISSION_GRANTED) {
                        callback.invoke(origin, true, false);
                        return;
                    }
                    if (geoCallback != null) geoCallback.invoke(geoOrigin, false, false);
                    geoCallback = callback;
                    geoOrigin = origin;
                    requestPermissions(new String[]{"android.permission.ACCESS_FINE_LOCATION",
                            "android.permission.ACCESS_COARSE_LOCATION"}, GEO);
                });
            }

            @Override
            public void onGeolocationPermissionsHidePrompt() {
                geoCallback = null;
            }
        });

        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (!HOST.equals(url.getHost())) return null;
                String path = url.getPath();
                if (GENIE_JS.equals(path)) return serve("genie.js", "text/javascript", false);
                if (launcher != null && path != null && path.startsWith(LauncherApi.ICON_PATH)) {
                    return launcher.serveIcon(path.substring(LauncherApi.ICON_PATH.length()).replace(".png", ""));
                }
                if (store != null && path != null && path.startsWith(StoreApi.ICON_PATH)) {
                    return store.serveIcon(path.substring(StoreApi.ICON_PATH.length()).replace(".png", ""));
                }
                if (path == null || path.isEmpty() || path.endsWith("/")) path = (path == null ? "/" : path) + "index.html";
                if (path.contains("..")) return notFound();
                String type = mimeType(path);
                return serve("www" + path, type, "text/html".equals(type));
            }

            @Override
            public void onPageCommitVisible(WebView view, String url) {
                if (!painted) { painted = true; root.invalidate(); }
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

        if (alarms != null) alarms.handle(getIntent());
        String hash = hash(getIntent());
        if (savedInstanceState != null && hash == null) {
            web.restoreState(savedInstanceState);
        } else {
            web.loadUrl(START_URL + (hash == null ? "" : hash));
        }
    }

    /** The "#…" a widget asked to open at, once; null if none. */
    private static String hash(Intent intent) {
        String h = intent == null ? null : intent.getStringExtra(EXTRA_HASH);
        if (h == null || h.isEmpty()) return null;
        intent.removeExtra(EXTRA_HASH);
        return h.startsWith("#") ? h : "#" + h;
    }

    /** A bundled file; for pages, with genie.js put first so window.genie exists before the page's own scripts. */
    private WebResourceResponse serve(String asset, String type, boolean page) {
        try {
            InputStream in = getAssets().open(asset);
            if (page) in = new ByteArrayInputStream(withGenie(in));
            WebResourceResponse r = new WebResourceResponse(type, "utf-8", in);
            r.setResponseHeaders(can("threads") ? ISOLATED : Collections.singletonMap("Cache-Control", "no-cache"));
            return r;
        } catch (IOException e) {
            return notFound();
        }
    }

    /** The page with the genie.js tag right after <head>, else after <html> or the doctype, else first. */
    private static byte[] withGenie(InputStream in) throws IOException {
        ByteArrayOutputStream buf = new ByteArrayOutputStream();
        byte[] b = new byte[16384];
        for (int n; (n = in.read(b)) > 0; ) buf.write(b, 0, n);
        in.close();
        byte[] html = buf.toByteArray();
        String start = new String(html, 0, Math.min(html.length, 4096), StandardCharsets.ISO_8859_1).toLowerCase();
        int at = 0;
        for (String tag : new String[]{"<head", "<html", "<!doctype"}) {
            int i = start.indexOf(tag);
            while (i >= 0 && tag.length() + i < start.length() && "> \t\r\n".indexOf(start.charAt(i + tag.length())) < 0)
                i = start.indexOf(tag, i + 1);   // <header is not <head
            int end = i < 0 ? -1 : start.indexOf('>', i);
            if (end >= 0) { at = end + 1; break; }
        }
        ByteArrayOutputStream out = new ByteArrayOutputStream(html.length + GENIE_TAG.length);
        out.write(html, 0, at);
        out.write(GENIE_TAG);
        out.write(html, at, html.length - at);
        return out.toByteArray();
    }

    static WebResourceResponse notFound() {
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

    /** Tells the page something happened: window event "genie:<name>" (genie.on(name, fn)). */
    void dispatch(String name) {
        runOnUiThread(() -> {
            if (web != null) web.evaluateJavascript("window.dispatchEvent(new Event('genie:" + name + "'))", null);
        });
    }

    @Override
    protected void onResume() {
        super.onResume();
        visible = true;
        if (web != null) web.onResume();
        dispatch("resume");
        app.checkForUpdate(0);
        if (store != null) store.resume();
    }

    @Override
    protected void onPause() {
        super.onPause();
        visible = false;
        if (web != null) web.onPause(); // stop animations and timers while not on screen
        if (store != null) store.pause();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (alarms != null && alarms.handle(intent)) return;
        if (store != null && store.handle(intent)) return;
        String hash = hash(intent);
        if (hash != null) {   // the page decides what the hash means (hashchange)
            web.evaluateJavascript("location.hash = " + org.json.JSONObject.quote(hash), null);
            return;
        }
        dispatch("home"); // Home pressed while already home
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) screen.refocused();   // e.g. after a dialog or coming back to the app
    }

    @Override
    protected void onDestroy() {
        device.torchOff();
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
        } else if (can("launcher")) {
            dispatch("back"); // a home screen never closes on Back
        } else {
            super.onBackPressed();
        }
    }

    private static final int PICK_FILE = 41;
    static final int NOTIFICATIONS = 42;
    private static final int MIC = 43;
    private static final int GEO = 44;
    private android.webkit.GeolocationPermissions.Callback geoCallback;
    private String geoOrigin;
    private android.webkit.PermissionRequest micRequest;
    private android.webkit.ValueCallback<Uri[]> fileCallback;

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {
        if (requestCode == MIC && micRequest != null) {
            if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED)
                micRequest.grant(new String[]{android.webkit.PermissionRequest.RESOURCE_AUDIO_CAPTURE});
            else micRequest.deny();
            micRequest = null;
            return;
        }
        if (requestCode == GEO && geoCallback != null) {
            boolean any = false;
            for (int r : results) any |= r == PackageManager.PERMISSION_GRANTED;
            geoCallback.invoke(geoOrigin, any, false);
            geoCallback = null;
            return;
        }
        super.onRequestPermissionsResult(requestCode, permissions, results);
    }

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
