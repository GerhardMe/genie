package store.shell;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;

import java.io.File;
import java.io.FileNotFoundException;

/**
 * The file that HandOver made, for the app it was made for: not exported, so only who has Android's permission for that one address can read it.
 * Once: the file is deleted when it is opened, and its content is gone when the reader closes it.
 */
public final class HandOverFile extends ContentProvider {
    static File folder(Context c) {
        return new File(c.getCacheDir(), "handover");
    }

    @Override
    public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        String name = uri.getLastPathSegment();
        if (!"r".equals(mode) || name == null || !name.matches("[0-9a-f-]{36}")) throw new FileNotFoundException();
        File f = new File(folder(getContext()), name);
        ParcelFileDescriptor open = ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_ONLY);
        f.delete();
        return open;
    }

    @Override public boolean onCreate() { return true; }
    @Override public String getType(Uri uri) { return "application/octet-stream"; }
    @Override public Cursor query(Uri uri, String[] p, String s, String[] a, String o) { return null; }
    @Override public Uri insert(Uri uri, ContentValues v) { return null; }
    @Override public int update(Uri uri, ContentValues v, String s, String[] a) { return 0; }
    @Override public int delete(Uri uri, String s, String[] a) { return 0; }
}
