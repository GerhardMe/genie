package store.shell;

import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.provider.Settings;
import android.webkit.JavascriptInterface;

import org.json.JSONArray;

/**
 * genie.app: this app's version, its updates (from the store app's last sync, so it works offline),
 * opening the store, and the app's own Android settings. Every app has it.
 */
final class AppApi {
    private final MainActivity a;
    private long announced = -1;
    private int checkRound;

    AppApi(MainActivity activity) {
        a = activity;
    }

    @JavascriptInterface
    public String capabilities() {
        JSONArray arr = new JSONArray();
        for (String c : BuildConfig.CAPABILITIES.split(",")) if (!c.isEmpty()) arr.put(c);
        return arr.toString();
    }

    @JavascriptInterface
    public long versionCode() {
        try {
            return a.getPackageManager().getPackageInfo(a.getPackageName(), 0).getLongVersionCode();
        } catch (PackageManager.NameNotFoundException e) {
            return -1;
        }
    }

    @JavascriptInterface
    public String versionName() {
        try {
            return a.getPackageManager().getPackageInfo(a.getPackageName(), 0).versionName;
        } catch (PackageManager.NameNotFoundException e) {
            return "";
        }
    }

    /** The newest version the store knows of, or -1. Asking also lets the store refresh its list if it is stale. */
    @JavascriptInterface
    public long latest() {
        String[] row = ask();
        return row == null ? -1 : Long.parseLong(row[0]);
    }

    /** Release notes of the versions newer than this one, JSON [{versionCode, versionName, text}], newest first. */
    @JavascriptInterface
    public String notes() {
        String[] row = ask();
        return row == null || row[2] == null ? "[]" : row[2];
    }

    /** The store's answer about this app: {versionCode, versionName, notes}, or null (no store, not listed). */
    private String[] ask() {
        if (BuildConfig.STORE_ID.isEmpty()) return null;
        Uri uri = Uri.parse("content://" + BuildConfig.STORE_ID + ".versions/");
        try (Cursor c = a.getContentResolver().query(uri, null, null, null, null)) {
            if (c == null || !c.moveToFirst()) return null;
            int notes = c.getColumnIndex("notes");   // a Genie from before release notes has no such column
            return new String[]{String.valueOf(c.getLong(0)), c.getString(1), notes < 0 ? null : c.getString(notes)};
        } catch (RuntimeException ignored) {
            return null;
        }
    }

    /** Opens the store on this app's page (details, with an Update button if there is one), or just its list. */
    @JavascriptInterface
    public boolean openStore(boolean thisApp) {
        try {
            Intent i = new Intent(Intent.ACTION_MAIN)
                    .setClassName(BuildConfig.STORE_ID, "store.genie.MainActivity")
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            if (thisApp) i.putExtra("app_id", a.getPackageName());
            a.startActivity(i);
            return true;
        } catch (RuntimeException e) {
            return false;
        }
    }

    /** False if the app may not use the network (no internet capability, or switched off per app as GrapheneOS allows). */
    @JavascriptInterface
    public boolean networkAllowed() {
        return a.checkSelfPermission(android.Manifest.permission.INTERNET) == PackageManager.PERMISSION_GRANTED;
    }

    /** Opens this app's page in Android's settings (permissions such as Network, notifications…). */
    @JavascriptInterface
    public void openSettings() {
        a.runOnUiThread(() -> a.startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                Uri.parse("package:" + a.getPackageName())).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)));
    }

    /**
     * On opening: ask the store now (which starts a quick refresh of its list if needed), then a few
     * more times over the next 15 seconds. When a newer version turns up, the page gets genie:update.
     */
    void checkForUpdate(int attempt) {
        if (BuildConfig.STORE_ID.isEmpty()) return;
        if (attempt == 0) checkRound++;
        final int round = checkRound;
        new Thread(() -> {
            long latest = latest(), mine = versionCode();
            a.runOnUiThread(() -> {
                if (round != checkRound || a.isFinishing()) return;   // reopened meanwhile: a newer round runs
                if (latest > mine && latest != announced) { announced = latest; a.dispatch("update"); }
                if (attempt < 3 && a.web != null) a.web.postDelayed(() -> checkForUpdate(attempt + 1), 5000);
            });
        }).start();
    }
}
