package store.shell;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.content.res.Configuration;
import android.net.Uri;
import android.os.Bundle;

import java.io.BufferedOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;

/**
 * Gives a copy of what this app has saved to the app that replaces it, made by the new Genie (genie-cloud). The new app starts this with
 * startActivityForResult, so Android itself says who is asking. It must be signed with the key of a person below, and be one of that person's
 * own apps. Which of their apps it is, only the person can know, as they may have made it themselves: so they are asked, here, in this app.
 * Nothing leaves the phone, and nothing here is changed.
 *
 * The answer is a file that only that app may read (HandOverFile): lines of JSON, as in carry.js. What is in it is up to HandOverData: the
 * web apps' is in template/app, a native app has its own.
 */
public final class HandOver extends Activity {
    /**
     * People of the new Genie. For each: the SHA-256 of where their apps' names begin, a space, and the SHA-256 of the certificate that all
     * of them are signed with. Nobody can be found in it who isn't known already. One more, with the certificate from `apksigner verify --print-certs`:
     *   printf '%s' 'page.example.genie.USERNAME. 0123…ef' | sha256sum
     */
    private static final List<String> PEOPLE = Arrays.asList(
            "87e45d6bea4a220ef543d56a2f54e290adcb71022700e7226fba124a870c2a36",
            "c486c2533f26f515645316f9506f3759f62e39845d61e20d40ac3f10d93896bf");
    private static final long MOST = 1L << 30;

    /** Where HandOverData puts its lines. Any thread, one at a time. */
    interface Out {
        void line(String json) throws IOException;
        /** That was all. */
        void done();
        void failed(Throwable why);
    }

    private AlertDialog dialog;
    private File file;
    private OutputStream to;
    private long lines, size;
    private boolean over;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        setResult(RESULT_CANCELED);
        String caller = getCallingPackage();
        if (caller == null || prefix(this, caller) == null) { finish(); return; }
        String from = label(getPackageName()), name = label(caller);
        show(new AlertDialog.Builder(this, theme())
                .setTitle("Give what you have in " + from + " to “" + name + "”?")
                .setMessage("It is an app from your new Genie (" + caller + "). It gets a copy, on this phone. " + from + " keeps everything as it is.")
                .setPositiveButton("Give", (d, w) -> give(caller))
                .setNegativeButton("No", (d, w) -> finish())
                .setOnCancelListener(d -> finish()).create());
    }

    private void show(AlertDialog d) {
        if (dialog != null) dialog.dismiss();
        dialog = d;
        d.setCanceledOnTouchOutside(false);
        d.show();
        d.getWindow().getDecorView().setFilterTouchesWhenObscured(true);   // not while another app draws over the question
    }

    private int theme() {
        boolean night = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        return night ? android.R.style.Theme_DeviceDefault_Dialog_Alert : android.R.style.Theme_DeviceDefault_Light_Dialog_Alert;
    }

    private String label(String pkg) {
        PackageManager pm = getPackageManager();
        try {
            return String.valueOf(pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0)));
        } catch (PackageManager.NameNotFoundException e) {
            return pkg;
        }
    }

    /** Where the names of that person's apps begin, with the last dot, if `pkg` is an app of one of them, else null. */
    static String prefix(Activity a, String pkg) {
        String begin = pkg.substring(0, pkg.lastIndexOf('.') + 1), certificate = certificate(a.getPackageManager(), pkg);
        return certificate != null && PEOPLE.contains(sha256((begin + " " + certificate).getBytes(StandardCharsets.UTF_8))) ? begin : null;
    }

    /** The SHA-256 of the one certificate that an app is signed with, or null. */
    private static String certificate(PackageManager pm, String pkg) {
        try {
            PackageInfo info = pm.getPackageInfo(pkg, PackageManager.GET_SIGNING_CERTIFICATES);
            if (info.signingInfo == null || info.signingInfo.hasMultipleSigners()) return null;
            Signature[] all = info.signingInfo.getApkContentsSigners();
            return all == null || all.length != 1 ? null : sha256(all[0].toByteArray());
        } catch (PackageManager.NameNotFoundException e) {
            return null;
        }
    }

    private static String sha256(byte[] of) {
        try {
            StringBuilder hex = new StringBuilder();
            for (byte b : MessageDigest.getInstance("SHA-256").digest(of)) hex.append(String.format("%02x", b));
            return hex.toString();
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);   // every Android has it
        }
    }

    private void give(String caller) {
        show(new AlertDialog.Builder(this, theme()).setMessage("One moment…").setNegativeButton("Stop", (d, w) -> finish()).setOnCancelListener(d -> finish()).create());
        try {
            File dir = HandOverFile.folder(this);
            File[] before = dir.listFiles();
            if (before != null) for (File f : before) f.delete();
            dir.mkdirs();
            file = new File(dir, UUID.randomUUID().toString());
            to = new BufferedOutputStream(new FileOutputStream(file), 1 << 16);
            Out out = new Out() {
                @Override public void line(String json) throws IOException { write(json); }
                @Override public void done() { runOnUiThread(() -> end(caller, null)); }
                @Override public void failed(Throwable why) { runOnUiThread(() -> end(caller, why)); }
            };
            out.line("{\"t\":\"genie\",\"v\":1,\"from\":\"" + getPackageName() + "\"}");
            HandOverData.write(this, caller, out);
        } catch (IOException | RuntimeException e) {
            end(caller, e);
        }
    }

    private synchronized void write(String json) throws IOException {
        if (to == null) throw new IOException("stopped");
        byte[] b = (json + "\n").getBytes(StandardCharsets.UTF_8);
        size += b.length;
        if (size > MOST) throw new IOException("too much");
        to.write(b);
        lines++;
    }

    private void end(String caller, Throwable why) {
        if (over || isFinishing()) return;
        over = true;
        try {
            if (why == null) {
                write("{\"t\":\"end\",\"lines\":" + lines + "}");   // so that half of it can't be taken for all
                close();
            }
        } catch (IOException e) {
            why = e;
        }
        if (why != null) {
            android.util.Log.e("handover", "not handed over", why);
            show(new AlertDialog.Builder(this, theme()).setMessage("That didn’t work: " + why.getMessage() + ". Nothing was given.")
                    .setPositiveButton("OK", (d, w) -> finish()).setOnCancelListener(d -> finish()).create());
            return;
        }
        Uri uri = new Uri.Builder().scheme("content").authority(getPackageName() + ".handover").path(file.getName()).build();
        Intent answer = new Intent().addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);   // to the caller only, and only this file
        answer.setClipData(ClipData.newRawUri("", uri));
        answer.setData(uri);
        file = null;   // HandOverFile deletes it when it is read
        setResult(RESULT_OK, answer);
        finish();
    }

    private synchronized void close() throws IOException {
        OutputStream was = to;
        to = null;
        if (was != null) was.close();
    }

    @Override
    protected void onDestroy() {
        if (dialog != null) dialog.dismiss();
        try {
            close();
        } catch (IOException ignored) {
        }
        if (file != null) file.delete();   // stopped half way
        super.onDestroy();
    }
}
