package store.shell;

import android.content.ComponentName;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.drawable.AdaptiveIconDrawable;
import android.graphics.drawable.Drawable;
import android.net.Uri;
import android.provider.Settings;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceResponse;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * genie.launcher (capability: launcher): a home screen. Lists and opens every app, serves their icons
 * at /__icon/<package>.png, and opens the system's app info and home-app settings.
 */
final class LauncherApi {
    static final String ICON_PATH = "/__icon/";
    private final MainActivity a;
    private final Map<String, byte[]> iconCache = new HashMap<>();

    LauncherApi(MainActivity activity) {
        a = activity;
    }

    /** JSON array of launchable apps: [{pkg, activity, label}], excluding this one. */
    @JavascriptInterface
    public String apps() {
        JSONArray arr = new JSONArray();
        PackageManager pm = a.getPackageManager();
        Intent main = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
        List<ResolveInfo> found = pm.queryIntentActivities(main, 0);
        for (ResolveInfo ri : found) {
            if (a.getPackageName().equals(ri.activityInfo.packageName)) continue;
            try {
                arr.put(new JSONObject()
                        .put("pkg", ri.activityInfo.packageName)
                        .put("activity", ri.activityInfo.name)
                        .put("label", String.valueOf(ri.loadLabel(pm))));
            } catch (JSONException ignored) {
            }
        }
        synchronized (iconCache) {
            iconCache.clear(); // icons may have changed with app updates
        }
        return arr.toString();
    }

    @JavascriptInterface
    public boolean launch(String pkg, String activity) {
        try {
            a.startActivity(new Intent(Intent.ACTION_MAIN)
                    .addCategory(Intent.CATEGORY_LAUNCHER)
                    .setComponent(new ComponentName(pkg, activity))
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED));
            return true;
        } catch (RuntimeException e) {
            return false;
        }
    }

    /** Opens Android's App info page (uninstall, permissions, storage…). */
    @JavascriptInterface
    public void appInfo(String pkg) {
        a.startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + pkg))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
    }

    /** Opens the system's "choose default home app" settings. */
    @JavascriptInterface
    public void homeSettings() {
        a.startActivity(new Intent(Settings.ACTION_HOME_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
    }

    /** Pulls down the notification shade. Uses a non-public call most launchers rely on;
     *  returns false if the system refuses, so the page can fall back. */
    @JavascriptInterface
    public boolean expandNotifications() {
        try {
            Object sb = a.getSystemService("statusbar");
            Class.forName("android.app.StatusBarManager").getMethod("expandNotificationsPanel").invoke(sb);
            return true;
        } catch (Exception | LinkageError e) {
            return false;
        }
    }

    /** Icon of an installed app as PNG, full-bleed (adaptive icons unmasked) so the page can shape it. */
    WebResourceResponse serveIcon(String pkg) {
        byte[] png;
        synchronized (iconCache) {
            png = iconCache.get(pkg);
        }
        if (png == null) {
            try {
                Drawable d = a.getPackageManager().getApplicationIcon(pkg);
                int size = 192;
                Bitmap bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
                Canvas c = new Canvas(bmp);
                if (d instanceof AdaptiveIconDrawable) {
                    AdaptiveIconDrawable ad = (AdaptiveIconDrawable) d;
                    int inset = size / 4; // layers are 108dp, the visible part 72dp
                    for (Drawable layer : new Drawable[]{ad.getBackground(), ad.getForeground()}) {
                        if (layer == null) continue;
                        layer.setBounds(-inset, -inset, size + inset, size + inset);
                        layer.draw(c);
                    }
                } else {
                    d.setBounds(0, 0, size, size);
                    d.draw(c);
                }
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                bmp.compress(Bitmap.CompressFormat.PNG, 100, out);
                png = out.toByteArray();
                synchronized (iconCache) {
                    iconCache.put(pkg, png);
                }
            } catch (PackageManager.NameNotFoundException | RuntimeException e) {
                return MainActivity.notFound();
            }
        }
        return new WebResourceResponse("image/png", null, new ByteArrayInputStream(png));
    }
}
