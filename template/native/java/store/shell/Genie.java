package store.shell;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.provider.Settings;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Calendar;
import java.util.List;

/**
 * What native apps (app.yml `native: true`) get from the store: their version, their updates (from
 * Genie's last sync, so it works offline), opening Genie, and the daily update offer, the same rule
 * web apps' update banner follows (genie.js): once a day, the first look from 17:00 on, an update
 * whose last change is more than an hour old is offered until it is installed or dismissed.
 *
 * Asking Genie is a quick call to another app: do it off the main thread. Shared by every native app
 * (template/native/), so a change here updates all of them and no web app.
 */
public final class Genie {
    private static final int CHECK_HOUR = 17;
    private static final long SETTLE = 3_600_000L;

    private Genie() {
    }

    public static long versionCode(Context c) {
        try {
            return c.getPackageManager().getPackageInfo(c.getPackageName(), 0).getLongVersionCode();
        } catch (PackageManager.NameNotFoundException e) {
            return -1;
        }
    }

    public static String versionName(Context c) {
        try {
            return c.getPackageManager().getPackageInfo(c.getPackageName(), 0).versionName;
        } catch (PackageManager.NameNotFoundException e) {
            return "";
        }
    }

    /** The newest version Genie knows of, or -1. Asking also lets Genie refresh its list if it is stale. */
    public static long latest(Context c) {
        String[] row = ask(c);
        return row == null ? -1 : Long.parseLong(row[0]);
    }

    public static boolean updateAvailable(Context c) {
        return latest(c) > versionCode(c);
    }

    /** A release note: what a newer version is about. */
    public static final class Note {
        public final long versionCode;
        public final String versionName, text;

        Note(long versionCode, String versionName, String text) {
            this.versionCode = versionCode;
            this.versionName = versionName;
            this.text = text;
        }
    }

    /** Notes of the versions newer than this one, newest first ("Update-note:" lines in commits). */
    public static List<Note> notes(Context c) {
        List<Note> out = new ArrayList<>();
        String[] row = ask(c);
        if (row == null || row[2] == null) return out;
        try {
            JSONArray arr = new JSONArray(row[2]);
            for (int i = 0; i < arr.length(); i++) {
                JSONObject n = arr.getJSONObject(i);
                out.add(new Note(n.optLong("versionCode"), n.optString("versionName"), n.optString("text")));
            }
        } catch (JSONException ignored) {
        }
        return out;
    }

    /**
     * The version to offer as an update now (0: none): decided once a day, by the first look from 17:00
     * on (never made up for in the morning); in the first half minute after that look a fresh answer from
     * Genie's sync may still correct it. Gone once installed or after dismiss().
     */
    public static long offered(Context c) {
        SharedPreferences p = prefs(c);
        long now = System.currentTimeMillis(), slot = slot(now), mine = versionCode(c);
        long checkedAt = p.getLong("checkedAt", 0);
        boolean fresh = checkedAt > now - 30_000 && checkedAt <= now;
        if (slot != 0 && (p.getLong("slot", 0) != slot || fresh)) {
            long latest = latest(c);   // version code = commit time in minutes
            long found = latest > mine && now - latest * 60_000 >= SETTLE ? latest : 0;
            SharedPreferences.Editor e = p.edit();
            if (p.getLong("slot", 0) != slot) e.putLong("checkedAt", now);
            e.putLong("slot", slot).putLong("found", found).apply();
        }
        long found = p.getLong("found", 0);
        return found > mine && p.getLong("dismissed", 0) < found ? found : 0;
    }

    /** The owner said "not now" to this offer: it comes back only when a later daily check finds a newer one. */
    public static void dismiss(Context c, long version) {
        prefs(c).edit().putLong("dismissed", version).apply();
    }

    /** Opens Genie on this app's page (with an Update button if there is one), or just its list. */
    public static boolean openStore(Context c, boolean thisApp) {
        if (BuildConfig.STORE_ID.isEmpty()) return false;
        try {
            Intent i = new Intent(Intent.ACTION_MAIN)
                    .setClassName(BuildConfig.STORE_ID, "store.genie.MainActivity")
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            if (thisApp) i.putExtra("app_id", c.getPackageName());
            c.startActivity(i);
            return true;
        } catch (RuntimeException e) {
            return false;
        }
    }

    /** Opens this app's page in Android's settings (permissions such as Network). */
    public static void openSettings(Context c) {
        c.startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                Uri.parse("package:" + c.getPackageName())).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
    }

    /** Opens the app's page (web/, store.shell.MainActivity), if it has one, at a hash like "#settings". */
    public static boolean openPage(Context c, String hash) {
        Intent i = new Intent().setClassName(c, "store.shell.MainActivity");
        if (hash != null) i.putExtra("genie_hash", hash);
        if (c.getPackageManager().resolveActivity(i, 0) == null) return false;
        if (!(c instanceof android.app.Activity)) i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        c.startActivity(i);
        return true;
    }

    /** Genie's answer about this app: {versionCode, versionName, notes}, or null (no Genie, not listed). */
    private static String[] ask(Context c) {
        if (BuildConfig.STORE_ID.isEmpty()) return null;
        Uri uri = Uri.parse("content://" + BuildConfig.STORE_ID + ".versions/");
        try (Cursor cur = c.getContentResolver().query(uri, null, null, null, null)) {
            if (cur == null || !cur.moveToFirst()) return null;
            int notes = cur.getColumnIndex("notes");
            return new String[]{String.valueOf(cur.getLong(0)), cur.getString(1), notes < 0 ? null : cur.getString(notes)};
        } catch (RuntimeException ignored) {
            return null;
        }
    }

    /** Today's check moment (17:00, epoch ms), or 0 before it. */
    private static long slot(long now) {
        Calendar d = Calendar.getInstance();
        d.setTimeInMillis(now);
        d.set(Calendar.HOUR_OF_DAY, CHECK_HOUR);
        d.set(Calendar.MINUTE, 0);
        d.set(Calendar.SECOND, 0);
        d.set(Calendar.MILLISECOND, 0);
        return d.getTimeInMillis() <= now ? d.getTimeInMillis() : 0;
    }

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("genie.banner", Context.MODE_PRIVATE);
    }
}
