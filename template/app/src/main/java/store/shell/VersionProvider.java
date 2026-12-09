package store.shell;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;

/**
 * Read-only: content://<genie id>.versions returns one row (versionCode, versionName, notes) with the
 * newest version Genie knows of for the CALLING app, from its last sync, and the release notes of
 * every version newer than the one the caller has installed (JSON). Callers learn nothing about other
 * apps. Used by the app shell's genie.app.latest() / notes() and its update banner.
 *
 * If the list is more than a minute old, asking also starts one quick download of store.json, so an
 * app learns about its own updates when it is opened, without Genie having to be opened first.
 * The app asks again a few seconds later and then sees the fresh answer.
 */
public class VersionProvider extends ContentProvider {
    @Override
    public boolean onCreate() {
        return true;
    }

    @Override
    public Cursor query(Uri uri, String[] projection, String selection, String[] args, String sort) {
        MatrixCursor c = new MatrixCursor(new String[]{"versionCode", "versionName", "notes"});
        String caller = getCallingPackage();
        Store.Index idx = caller == null ? null : Store.cached(getContext());
        if (caller != null) refreshIfStale();
        if (idx != null) {
            for (Store.App a : idx.apps) {
                if (a.id.equals(caller))
                    c.addRow(new Object[]{a.versionCode, a.versionName, a.notesAfter(Store.installedVersion(getContext(), caller)).toString()});
            }
        }
        return c;
    }

    private static final java.util.concurrent.atomic.AtomicBoolean refreshing = new java.util.concurrent.atomic.AtomicBoolean();

    private void refreshIfStale() {
        android.content.Context ctx = getContext();
        long age = System.currentTimeMillis() - Store.prefs(ctx).getLong("fetched", 0);
        if (age < 60_000 || Net.check(ctx) != Net.Problem.NONE || !refreshing.compareAndSet(false, true)) return;
        Store.IO.execute(() -> {
            try {
                Store.fetch(ctx);
            } catch (Exception ignored) {
                // offline or the site is down: the cached answer stands
            } finally {
                refreshing.set(false);
            }
        });
    }

    @Override public String getType(Uri uri) { return null; }
    @Override public Uri insert(Uri uri, ContentValues values) { return null; }
    @Override public int delete(Uri uri, String s, String[] a) { return 0; }
    @Override public int update(Uri uri, ContentValues v, String s, String[] a) { return 0; }
}
