package store.shell;

import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.drawable.AdaptiveIconDrawable;
import android.graphics.drawable.Drawable;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceResponse;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.file.Files;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * genie.store (capability: store, Genie only): the store's app list and installing from it.
 *
 * The page only shows things and asks; everything that matters for safety stays here and in
 * Installer: an APK is installed only if its SHA-256 matches store.json AND it is signed with the
 * same key as Genie itself. Syncing is native too: on opening, every minute while open, and as soon
 * as the connection comes back; never in the background. Whenever anything changes (list, progress,
 * an install finishing) the page gets genie:store and reads state() again.
 */
final class StoreApi {
    static final String ICON_PATH = "/__store/icon/";
    private static final long POLL_MS = 60_000, SYNC_MS = 20_000;

    private final MainActivity a;
    private Store.Index index;
    private boolean loading, wasOffline;
    private int sync;                // the latest sync's number
    private String error;            // why the last sync failed, or null
    private long checked;            // when the list was last fetched (ms)
    private volatile String pending; // an app asked to show its page (genie.app.openInStore)
    private final Runnable changed = this::changed;
    private final Runnable poll = new Runnable() {
        @Override public void run() {
            refresh();
            Store.MAIN.postDelayed(this, POLL_MS);
        }
    };

    StoreApi(MainActivity activity) {
        a = activity;
        index = Store.cached(a);
        checked = Store.prefs(a).getLong("fetched", 0);
        Store.IO.execute(() -> Installer.abandonStale(a));
        handle(a.getIntent());
    }

    private void changed() {
        a.dispatch("store");
    }

    // ------------------------------------------------------------ lifecycle (from MainActivity)

    void resume() {
        // Back from Android's install dialog: if it hasn't reported by now, it was closed without an answer.
        // Let go, so Update can be tapped again (the next install abandons the forgotten session).
        Store.MAIN.postDelayed(() -> {
            if (!MainActivity.visible) return;
            java.util.Set<String> installing = new java.util.HashSet<>();   // confirmed: Android is installing it
            try {
                for (android.content.pm.PackageInstaller.SessionInfo info : a.getPackageManager().getPackageInstaller().getMySessions()) {
                    if (info.isActive()) installing.add(info.getAppPackageName());
                }
            } catch (RuntimeException ignored) {
            }
            for (java.util.Map.Entry<String, String> e : new java.util.HashMap<>(Store.busy).entrySet()) {
                if (Store.WAITING.equals(e.getValue())) Store.setBusy(e.getKey(), installing.contains(e.getKey()) ? "Installing…" : null);
            }
        }, 4000);
        Store.confirmer = this::showConfirm;
        Store.listeners.add(changed);
        Store.MAIN.removeCallbacks(poll);
        Store.MAIN.post(poll);
        try {
            a.getSystemService(ConnectivityManager.class).registerDefaultNetworkCallback(netCallback);
        } catch (RuntimeException ignored) {
        }
    }

    void pause() {
        if (Store.confirmer != null) Store.confirmer = null;
        Store.listeners.remove(changed);
        Store.MAIN.removeCallbacks(poll);
        try {
            a.getSystemService(ConnectivityManager.class).unregisterNetworkCallback(netCallback);
        } catch (RuntimeException ignored) {
        }
    }

    /** An app's genie.app.openInStore(): show its page. True if the intent was that. */
    boolean handle(Intent intent) {
        String id = intent == null ? null : intent.getStringExtra("app_id");
        if (id == null) return false;
        intent.removeExtra("app_id");
        pending = id;
        a.dispatch("open");
        return true;
    }

    // Coming back online (Wi-Fi joined, roaming turned on…) syncs right away, only while Genie is open.
    private final ConnectivityManager.NetworkCallback netCallback = new ConnectivityManager.NetworkCallback() {
        @Override
        public void onCapabilitiesChanged(Network n, NetworkCapabilities caps) {
            boolean ok = caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED);
            if (ok && wasOffline) Store.MAIN.post(() -> { wasOffline = false; refresh(); });
        }

        @Override
        public void onLost(Network n) {
            Store.MAIN.postDelayed(() -> {      // a moment later: switching networks isn't going offline
                Net.Problem p = Net.check(a);
                if (p == Net.Problem.NONE || !MainActivity.visible) return;
                wasOffline = true;
                error = p.title + ".";
                changed();
            }, 1500);
        }
    };

    /** Android's install dialog for this app, started from Genie's activity. False if there is none (any more). */
    private boolean showConfirm(String id) {
        android.content.Intent confirm = Store.confirms.get(id);
        Integer sid = Store.confirmSessions.get(id);
        if (confirm == null) return false;
        try {
            if (sid == null || sid < 0 || a.getPackageManager().getPackageInstaller().getSessionInfo(sid) == null) {
                throw new IllegalStateException("session gone");
            }
            Store.busy.put(id, Store.WAITING);
            Store.errors.remove(id);
            a.startActivity(new android.content.Intent(confirm));
            // still in front a moment later: the dialog never came up. Hand Update back to try again.
            Store.MAIN.postDelayed(() -> {
                if (MainActivity.visible && Store.WAITING.equals(Store.busy.get(id))) Store.setBusy(id, null);
            }, 3000);
            return true;
        } catch (RuntimeException e) {
            Store.confirms.remove(id);
            Store.confirmSessions.remove(id);
            Store.busy.remove(id);
            return false;
        }
    }

    // ------------------------------------------------------------ for the page

    /**
     * Everything the page shows, JSON: {id (Genie's own), name, description, loading, error, checked, self, apps: [...]}
     * where each app is {id, name, summary, description, versionName, versionCode, size, internet,
     * capabilities, installed (versionCode or -1), notes ([{versionCode, versionName, text}], newest first),
     * busy (progress text or null), error, icon (URL)}
     * and self is Genie's own entry (null if the store doesn't list it).
     */
    @JavascriptInterface
    public String state() {
        try {
            JSONObject o = new JSONObject()
                    .put("id", a.getPackageName())
                    .put("name", index == null ? "" : index.name)
                    .put("description", index == null ? "" : index.description)
                    .put("loading", loading)
                    .put("error", error == null ? JSONObject.NULL : error)
                    .put("checked", checked);
            JSONArray apps = new JSONArray();
            if (index != null) for (Store.App app : index.apps) apps.put(json(app));
            o.put("apps", apps);
            o.put("self", index == null || index.self == null ? JSONObject.NULL : json(index.self));
            return o.toString();
        } catch (JSONException e) {
            return "{}";
        }
    }

    private JSONObject json(Store.App app) throws JSONException {
        String busy = Store.busy.get(app.id), err = Store.errors.get(app.id);
        return new JSONObject()
                .put("id", app.id).put("name", app.name).put("summary", app.summary)
                .put("description", app.description).put("versionName", app.versionName)
                .put("versionCode", app.versionCode).put("size", app.size).put("internet", app.internet)
                .put("capabilities", new JSONArray(app.capabilities))
                .put("installed", Store.installedVersion(a, app.id))
                .put("notes", app.notes)
                .put("busy", busy == null ? JSONObject.NULL : busy)
                .put("error", err == null ? JSONObject.NULL : err)
                .put("icon", ICON_PATH + app.id + "_" + app.versionCode + ".png");
    }

    /** Fetch store.json now (it is also fetched on opening and every minute). genie:store when done. */
    @JavascriptInterface
    public void refresh() {
        Store.MAIN.post(() -> {
            if (loading) return;
            loading = true;
            changed();
            int mine = ++sync;
            // Its own thread, so downloads can't hold it up, and a deadline of its own: the connection's timeouts
            // count only silence, one address at a time, and a dead network can stretch them to minutes.
            new Thread(() -> {
                Store.Index fresh = null;
                String err = null;
                try {
                    fresh = Store.fetch(a);
                } catch (Exception e) {
                    err = Net.explain(a, e);
                }
                Store.Index f = fresh;
                String e = err;
                Store.MAIN.post(() -> synced(mine, f, e));
            }, "sync").start();
            Store.MAIN.postDelayed(() -> synced(mine, null, "The store isn't answering. Genie tries again in a minute."), SYNC_MS);
        });
    }

    /** A sync ended: with the list, an error, or its deadline (a list that comes later still counts). Main thread. */
    private void synced(int which, Store.Index fresh, String err) {
        if (which != sync || !loading && fresh == null) return;
        loading = false;
        if (fresh != null) { index = fresh; checked = System.currentTimeMillis(); }
        wasOffline = err != null;
        error = err;
        changed();
    }

    /** Download, verify and install an app or update (Genie's own id updates Genie). Progress comes as
     *  genie:store events. Returns "" when started, else what's in the way: "network" or "permission". */
    @JavascriptInterface
    public String install(String id) {
        Store.App app = find(id);
        if (app == null || Store.busy.containsKey(id)) return "";
        if (Store.confirms.containsKey(id)) {   // downloaded and waiting for "Install?": just ask again
            java.util.concurrent.FutureTask<Boolean> ask = new java.util.concurrent.FutureTask<>(() -> showConfirm(id));
            Store.MAIN.post(ask);
            try {
                if (ask.get(2, java.util.concurrent.TimeUnit.SECONDS)) { Store.MAIN.post(Store::changed); return ""; }
            } catch (Exception ignored) {
            }
        }
        if (Net.check(a) != Net.Problem.NONE) return "network";
        if (!a.getPackageManager().canRequestPackageInstalls()) return "permission";
        Store.setBusy(app.id, "Starting…");
        Store.IO.execute(() -> Installer.install(a, app));
        return "";
    }

    @JavascriptInterface
    public boolean open(String id) {
        Intent i = a.getPackageManager().getLaunchIntentForPackage(id);
        if (i == null) return false;
        a.startActivity(i);
        return true;
    }

    @JavascriptInterface
    public void uninstall(String id) {
        a.startActivity(new Intent(Intent.ACTION_DELETE, Uri.parse("package:" + id)));
    }

    /** The app an app asked Genie to show (genie.app.openInStore), once; "" if none. */
    @JavascriptInterface
    public String pending() {
        String p = pending;
        pending = null;
        return p == null ? "" : p;
    }

    /** What's wrong with the connection, JSON {problem: "airplane"|"roaming"|"offline"|"no_internet", title, message}, or "". */
    @JavascriptInterface
    public String network() {
        Net.Problem p = Net.check(a);
        if (p == Net.Problem.NONE) return "";
        try {
            return new JSONObject().put("problem", p.name().toLowerCase()).put("title", p.title).put("message", p.message).toString();
        } catch (JSONException e) {
            return "";
        }
    }

    /** Opens the setting that fixes the connection: "internet" (the Wi-Fi / data panel) or "roaming". */
    @JavascriptInterface
    public void networkSettings(String which) {
        a.runOnUiThread(() -> {
            Intent i = "roaming".equals(which) ? new Intent(Settings.ACTION_DATA_ROAMING_SETTINGS)
                    : Build.VERSION.SDK_INT >= 29 ? new Intent(Settings.Panel.ACTION_INTERNET_CONNECTIVITY)
                    : new Intent(Settings.ACTION_WIRELESS_SETTINGS);
            try {
                a.startActivity(i);
            } catch (RuntimeException e) {
                a.startActivity(new Intent(Settings.ACTION_WIRELESS_SETTINGS));
            }
        });
    }

    /** Opens "Install unknown apps" for Genie (needed once before the first install). */
    @JavascriptInterface
    public void allowInstalls() {
        a.runOnUiThread(() -> a.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:" + a.getPackageName()))));
    }

    private Store.App find(String id) {
        if (index == null || id == null) return null;
        if (index.self != null && index.self.id.equals(id)) return index.self;
        for (Store.App app : index.apps) if (app.id.equals(id)) return app;
        return null;
    }

    // ------------------------------------------------------------ icons: /__store/icon/<id>_<versionCode>.png

    /**
     * An installed app shows the icon it actually has (an update's new icon appears only once it is
     * installed); other apps show the store's icon, cached on disk per app version. Genie's own icon
     * is /__store/icon/<Genie's id>_0.png.
     */
    WebResourceResponse serveIcon(String name) {
        int us = name.lastIndexOf('_');
        String id = us < 0 ? name : name.substring(0, us);
        try {
            if (Store.installedVersion(a, id) >= 0) return png(squareIcon(a.getPackageManager().getApplicationIcon(id)));
        } catch (Exception ignored) {   // fall back to the store's icon
        }
        Store.App app = find(id);
        if (app == null || app.icon == null || app.icon.isEmpty()) return MainActivity.notFound();
        File dir = new File(a.getCacheDir(), "icons");
        File f = new File(dir, app.id + "_" + app.versionCode + ".png");
        try {
            if (!f.exists()) {
                byte[] data = Store.get(app.iconUrl());
                dir.mkdirs();
                try (FileOutputStream out = new FileOutputStream(f)) {
                    out.write(data);
                }
            }
            return new WebResourceResponse("image/png", null, new ByteArrayInputStream(Files.readAllBytes(f.toPath())));
        } catch (Exception e) {
            return MainActivity.notFound();
        }
    }

    private static WebResourceResponse png(Bitmap bmp) {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        bmp.compress(Bitmap.CompressFormat.PNG, 100, out);
        return new WebResourceResponse("image/png", null, new ByteArrayInputStream(out.toByteArray()));
    }

    /** Full square like the store's icon: an adaptive icon's layers without the launcher's mask. */
    private static Bitmap squareIcon(Drawable d) {
        int size = 192;
        Bitmap bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
        android.graphics.Canvas c = new android.graphics.Canvas(bmp);
        if (d instanceof AdaptiveIconDrawable) {
            AdaptiveIconDrawable ad = (AdaptiveIconDrawable) d;
            // Same crop as the store's icon (scripts/build.py keeps the middle 332 of the 432px layers).
            int pad = (Math.round(size * 432f / 332f) - size) / 2;
            for (Drawable layer : new Drawable[]{ad.getBackground(), ad.getForeground()}) {
                if (layer == null) continue;
                layer.setBounds(-pad, -pad, size + pad, size + pad);
                layer.draw(c);
            }
        } else {
            d.setBounds(0, 0, size, size);
            d.draw(c);
        }
        return bmp;
    }
}
