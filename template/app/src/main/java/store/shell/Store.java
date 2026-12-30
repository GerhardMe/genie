package store.shell;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.InstallSourceInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.os.Handler;
import android.os.Looper;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.CopyOnWriteArrayList;

/** The store's app list (store.json on the website) plus shared state the UI listens to. */
final class Store {
    static final ExecutorService IO = Executors.newFixedThreadPool(3);
    static final Handler MAIN = new Handler(Looper.getMainLooper());

    /** One entry from store.json. */
    static final class App {
        String id, name, summary, description, versionName, apk, sha256, icon, kind;
        long versionCode, size;
        boolean internet;
        final List<String> capabilities = new ArrayList<>();
        /** Release notes, newest first: [{versionCode, versionName, text}] (commits with "Update-note:"). */
        JSONArray notes = new JSONArray();

        /** The notes of releases newer than `installed`, newest first. */
        JSONArray notesAfter(long installed) {
            JSONArray out = new JSONArray();
            for (int i = 0; i < notes.length(); i++) {
                JSONObject n = notes.optJSONObject(i);
                if (n != null && n.optLong("versionCode") > installed && n.optLong("versionCode") <= versionCode) out.put(n);
            }
            return out;
        }

        boolean isStore() { return "store".equals(kind); }
        String apkUrl() { return BuildConfig.SITE_URL + apk; }
        String iconUrl() { return BuildConfig.SITE_URL + icon; }
    }

    static final class Index {
        String name = "", description = "";
        final List<App> apps = new ArrayList<>();
        App self;
    }

    // ------------------------------------------------------------ loading

    /** Downloads the newest index; falls back to the last good copy. Call off the main thread. */
    static Index fetch(Context ctx) throws IOException {
        // The query string defeats the website's 10-minute CDN cache, so new apps show up at once.
        String url = BuildConfig.SITE_URL + "store.json?t=" + System.currentTimeMillis();
        String json = new String(get(url), StandardCharsets.UTF_8);
        Index idx = parse(json);
        prefs(ctx).edit().putString("index", json).putLong("fetched", System.currentTimeMillis()).apply();
        return idx;
    }

    static Index cached(Context ctx) {
        String json = prefs(ctx).getString("index", null);
        if (json == null) return null;
        try {
            return parse(json);
        } catch (IOException e) {
            return null;
        }
    }

    static Index parse(String json) throws IOException {
        try {
            JSONObject o = new JSONObject(json);
            Index idx = new Index();
            idx.name = o.optString("name");
            idx.description = o.optString("description");
            JSONArray arr = o.getJSONArray("apps");
            for (int i = 0; i < arr.length(); i++) {
                JSONObject a = arr.getJSONObject(i);
                App app = new App();
                app.id = a.getString("id");
                app.name = a.getString("name");
                app.summary = a.optString("summary");
                app.description = a.optString("description");
                app.versionName = a.optString("versionName");
                app.versionCode = a.getLong("versionCode");
                app.apk = a.getString("apk");
                app.sha256 = a.getString("sha256");
                app.size = a.optLong("size");
                app.icon = a.optString("icon");
                app.kind = a.optString("kind", "app");
                app.internet = a.optBoolean("internet");
                JSONArray caps = a.optJSONArray("capabilities");
                if (caps != null) for (int k = 0; k < caps.length(); k++) app.capabilities.add(caps.optString(k));
                JSONArray notes = a.optJSONArray("notes");
                if (notes != null) app.notes = notes;
                if (app.isStore()) idx.self = app; else idx.apps.add(app);
            }
            return idx;
        } catch (JSONException e) {
            throw new IOException("Bad store index: " + e.getMessage(), e);
        }
    }

    static byte[] get(String url) throws IOException {
        HttpURLConnection c = open(url);
        try (InputStream in = c.getInputStream()) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            for (int n; (n = in.read(buf)) > 0; ) out.write(buf, 0, n);
            return out.toByteArray();
        } finally {
            c.disconnect();
        }
    }

    static HttpURLConnection open(String url) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(15000);
        c.setReadTimeout(30000);
        c.setUseCaches(false);
        c.setRequestProperty("Connection", "close");   // never a kept connection: after a change of network it may be dead
        int code = c.getResponseCode();
        if (code != 200) {
            c.disconnect();
            throw new IOException("HTTP " + code + " for " + url);
        }
        return c;
    }

    // ------------------------------------------------------------ device state

    /** Installed versionCode, or -1 if not installed. */
    static long installedVersion(Context ctx, String id) {
        try {
            PackageInfo pi = ctx.getPackageManager().getPackageInfo(id, 0);
            return pi.getLongVersionCode();
        } catch (PackageManager.NameNotFoundException e) {
            return -1;
        }
    }

    /** True if Genie is the installer of record, so updates can skip the confirmation dialog. */
    static boolean installedByUs(Context ctx, String id) {
        try {
            InstallSourceInfo src = ctx.getPackageManager().getInstallSourceInfo(id);
            return ctx.getPackageName().equals(src.getInstallingPackageName());
        } catch (PackageManager.NameNotFoundException e) {
            return false;
        }
    }

    static SharedPreferences prefs(Context ctx) {
        return ctx.getSharedPreferences("store", Context.MODE_PRIVATE);
    }

    // ------------------------------------------------------------ progress shared with the UI

    /** Shown while Android's install dialog is up. Android doesn't always report it closing (swiped away,
     *  Home pressed), so Genie lets go of it when it comes back to the front (StoreApi.resume). */
    static final String WAITING = "Waiting for confirmation…";

    /** id -> human-readable progress ("Downloading 40%", "Installing…"). */
    static final Map<String, String> busy = new HashMap<>();
    /** id -> last error message. */
    static final Map<String, String> errors = new HashMap<>();
    static final List<Runnable> listeners = new CopyOnWriteArrayList<>();

    static void setBusy(String id, String text) {
        MAIN.post(() -> {
            if (text == null) busy.remove(id); else busy.put(id, text);
            if (text != null) errors.remove(id);
            changed();
        });
    }

    static void setError(String id, String text) {
        MAIN.post(() -> {
            busy.remove(id);
            if (text == null) errors.remove(id); else errors.put(id, text);
            changed();
        });
    }

    static void changed() {
        for (Runnable r : listeners) r.run();
    }

    // ------------------------------------------------------------ install confirmations
    // Android hands over its "Install?" dialog as an Intent. Starting it from the broadcast receiver is a
    // launch from the background, which some phones (Samsung) quietly refuse. So it is kept here and
    // started by Genie's own screen: at once if Genie is in front, or when Update is tapped again
    // (which reopens the same dialog instead of downloading again).

    /** id -> Android's install dialog for that app's session, and the session it belongs to. */
    static final Map<String, android.content.Intent> confirms = new HashMap<>();
    static final Map<String, Integer> confirmSessions = new HashMap<>();
    /** Set while Genie is on screen: shows a confirmation from the activity. Main thread only. */
    static java.util.function.Consumer<String> confirmer;

    static void askConfirm(String id, android.content.Intent confirm, int sessionId) {
        MAIN.post(() -> {
            confirms.put(id, confirm);
            confirmSessions.put(id, sessionId);
            if (confirmer != null) {
                busy.put(id, WAITING);
                errors.remove(id);
                confirmer.accept(id);
            } else {
                busy.remove(id); // Genie isn't in front: Update shows the dialog when tapped
            }
            changed();
        });
    }

    static void forgetConfirm(String id) {
        MAIN.post(() -> {
            confirms.remove(id);
            confirmSessions.remove(id);
        });
    }
}
