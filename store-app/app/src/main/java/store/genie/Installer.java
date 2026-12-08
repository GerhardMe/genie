package store.genie;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.os.Build;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

/**
 * Downloads, verifies and installs an app.
 *
 * Nothing is installed unless BOTH hold:
 *  1. the file's SHA-256 equals the one in the store index, and
 *  2. the APK is signed by exactly the same certificate(s) as Genie itself.
 * (2) means a compromised website still cannot get a foreign app onto the phone.
 */
final class Installer {
    static final String EXTRA_ID = "store.genie.ID";
    static final String EXTRA_NAME = "store.genie.NAME";
    static final String EXTRA_BACKGROUND = "store.genie.BACKGROUND";

    /** Run on a background thread. Returns when the install has been handed to Android. */
    static void install(Context ctx, Store.App app, boolean background) {
        Context c = ctx.getApplicationContext();
        File dir = new File(c.getCacheDir(), "apks");
        File apk = new File(dir, app.id + "_" + app.versionCode + ".apk");
        try {
            dir.mkdirs();
            download(app, apk);
            Store.setBusy(app.id, "Verifying…");
            verify(c, apk, app);
            Store.setBusy(app.id, "Installing…");
            commit(c, apk, app, background);
        } catch (Exception e) {
            apk.delete();
            Store.setError(app.id, e.getMessage() != null ? e.getMessage() : e.toString());
        }
    }

    private static void download(Store.App app, File out) throws IOException {
        MessageDigest sha;
        try {
            sha = MessageDigest.getInstance("SHA-256");
        } catch (NoSuchAlgorithmException e) {
            throw new IOException(e);
        }
        HttpURLConnection conn = Store.open(app.apkUrl());
        long total = app.size > 0 ? app.size : conn.getContentLengthLong();
        long done = 0;
        int lastPct = -1;
        try (InputStream in = conn.getInputStream(); OutputStream os = new FileOutputStream(out)) {
            byte[] buf = new byte[65536];
            for (int n; (n = in.read(buf)) > 0; ) {
                os.write(buf, 0, n);
                sha.update(buf, 0, n);
                done += n;
                int pct = total > 0 ? (int) (done * 100 / total) : -1;
                if (pct != lastPct) {
                    lastPct = pct;
                    Store.setBusy(app.id, pct >= 0 ? "Downloading " + pct + "%" : "Downloading…");
                }
            }
        } finally {
            conn.disconnect();
        }
        String got = hex(sha.digest());
        if (!got.equalsIgnoreCase(app.sha256)) {
            throw new IOException("Download corrupted (checksum mismatch). Try again.");
        }
    }

    private static void verify(Context ctx, File apk, Store.App app) {
        PackageManager pm = ctx.getPackageManager();
        PackageInfo archive = pm.getPackageArchiveInfo(apk.getPath(), PackageManager.GET_SIGNING_CERTIFICATES);
        if (archive == null || archive.signingInfo == null) {
            throw new SecurityException("Not a valid, signed APK");
        }
        if (!app.id.equals(archive.packageName)) {
            throw new SecurityException("APK is " + archive.packageName + ", expected " + app.id);
        }
        if (archive.getLongVersionCode() != app.versionCode) {
            throw new SecurityException("APK version doesn't match the store index");
        }
        PackageInfo self;
        try {
            self = pm.getPackageInfo(ctx.getPackageName(), PackageManager.GET_SIGNING_CERTIFICATES);
        } catch (PackageManager.NameNotFoundException e) {
            throw new SecurityException(e);
        }
        if (!certs(archive).equals(certs(self))) {
            throw new SecurityException("Refused: APK is not signed with this store's key");
        }
    }

    private static Set<String> certs(PackageInfo pi) {
        Set<String> out = new HashSet<>();
        for (Signature s : pi.signingInfo.getApkContentsSigners()) {
            try {
                out.add(hex(MessageDigest.getInstance("SHA-256").digest(s.toByteArray())));
            } catch (NoSuchAlgorithmException e) {
                throw new IllegalStateException(e);
            }
        }
        if (out.isEmpty()) throw new SecurityException("APK has no signer");
        return out;
    }

    private static void commit(Context ctx, File apk, Store.App app, boolean background) throws IOException {
        PackageInstaller pi = ctx.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams params =
                new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        params.setAppPackageName(app.id);
        params.setSize(apk.length());
        params.setInstallReason(PackageManager.INSTALL_REASON_USER);
        if (Build.VERSION.SDK_INT >= 31) {
            params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
        }
        if (Build.VERSION.SDK_INT >= 34 && !app.isStore()) {
            params.setRequestUpdateOwnership(true);
        }
        int sessionId = pi.createSession(params);
        try (PackageInstaller.Session session = pi.openSession(sessionId)) {
            try (InputStream in = new FileInputStream(apk);
                 OutputStream out = session.openWrite("base.apk", 0, apk.length())) {
                byte[] buf = new byte[65536];
                for (int n; (n = in.read(buf)) > 0; ) out.write(buf, 0, n);
                session.fsync(out);
            }
            Intent result = new Intent(ctx, InstallReceiver.class)
                    .putExtra(EXTRA_ID, app.id)
                    .putExtra(EXTRA_NAME, app.name)
                    .putExtra(EXTRA_BACKGROUND, background);
            PendingIntent pending = PendingIntent.getBroadcast(ctx, sessionId, result,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_MUTABLE);
            session.commit(pending.getIntentSender());
        } catch (IOException | RuntimeException e) {
            pi.abandonSession(sessionId);
            throw e;
        } finally {
            apk.delete(); // already copied into the session
        }
    }

    static String hex(byte[] b) {
        StringBuilder sb = new StringBuilder(b.length * 2);
        for (byte x : b) sb.append(String.format(Locale.ROOT, "%02x", x));
        return sb.toString();
    }
}
