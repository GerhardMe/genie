package store.genie;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;

/**
 * Read-only: content://<genie id>.versions returns one row (versionCode, versionName) with the
 * newest version Genie knows of for the CALLING app, from its last sync. Callers learn nothing
 * about other apps. Used by the app shell's genie.updateAvailable().
 */
public class VersionProvider extends ContentProvider {
    @Override
    public boolean onCreate() {
        return true;
    }

    @Override
    public Cursor query(Uri uri, String[] projection, String selection, String[] args, String sort) {
        MatrixCursor c = new MatrixCursor(new String[]{"versionCode", "versionName"});
        String caller = getCallingPackage();
        Store.Index idx = caller == null ? null : Store.cached(getContext());
        if (idx != null) {
            for (Store.App a : idx.apps) {
                if (a.id.equals(caller)) c.addRow(new Object[]{a.versionCode, a.versionName});
            }
        }
        return c;
    }

    @Override public String getType(Uri uri) { return null; }
    @Override public Uri insert(Uri uri, ContentValues values) { return null; }
    @Override public int delete(Uri uri, String s, String[] a) { return 0; }
    @Override public int update(Uri uri, ContentValues v, String s, String[] a) { return 0; }
}
