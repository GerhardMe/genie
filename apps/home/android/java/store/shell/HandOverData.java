package store.shell;

import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProviderInfo;
import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.util.Arrays;
import java.util.LinkedHashSet;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;

/**
 * What Home has saved, in the words of diskLauncher, the web app that is its copy in the new Genie (and of forks of it): it keeps the same
 * things under names of its own in localStorage. The two have the same categories, icon colours and page of cells, so nothing is lost but
 * the widgets' numbers, which Android gives to one app only. Of those: which they are and where, so the new app can add them again.
 */
final class HandOverData {
    private final Activity a;
    private final PackageManager pm;
    private final String prefix;   // where the names of the person's new apps begin
    private final Map<String, String> local = new TreeMap<>();   // in order, as carry.js has it
    private final JSONArray widgets = new JSONArray();

    private HandOverData(Activity activity, String caller) {
        a = activity;
        pm = a.getPackageManager();
        prefix = HandOver.prefix(a, caller);
    }

    static void write(Activity a, String caller, HandOver.Out out) {
        try {
            HandOverData d = new HandOverData(a, caller);
            d.look();
            d.page();
            d.categories();
            d.usage();
            for (Map.Entry<String, String> e : d.local.entrySet()) out.line(new JSONObject().put("t", "local").put("k", e.getKey()).put("s", e.getValue()).toString());
            for (int i = 0; i < d.widgets.length(); i++) out.line(d.widgets.getJSONObject(i).toString());
            out.done();
        } catch (JSONException | IOException | RuntimeException e) {
            out.failed(e);
        }
    }

    private SharedPreferences prefs(String name) {
        return a.getSharedPreferences(name, Context.MODE_PRIVATE);
    }

    private void look() throws JSONException {
        Look l = Look.load(a);
        local.put("look", new JSONObject().put("cols", l.cols).put("sort", one(l.sort, Look.SORTS)).put("icons", one(l.icons, Look.ICONS))
                .put("shape", one(l.shape, Look.SHAPES)).put("iconTheme", l.iconTheme).put("labels", l.labels).put("labelShadow", round(l.labelShadow))
                .put("ringSize", round(l.ringSize)).put("ringShadow", round(l.ringShadow))
                .put("ringColor", css(l.ringColor)).put("ringShadowColor", css(l.ringShadowColor)).toString());
    }

    private static String one(String value, String[] of) {
        return Arrays.asList(of).contains(value) ? value : of[0];
    }

    private static double round(float f) {
        return Math.round(f * 1000) / 1000d;
    }

    /** 0 is automatic there as here, where it is called "". */
    private static String css(int color) {
        return color == 0 ? "" : String.format("#%06x", color & 0xFFFFFF);
    }

    /** The apps on the page with their places, and the widgets beside them. */
    private void page() throws JSONException {
        JSONArray items = new JSONArray();
        AppWidgetManager manager = AppWidgetManager.getInstance(a);
        for (Home.Item it : Home.readItems(a)) {
            if (it.ring) continue;
            JSONObject at = new JSONObject().put("x", it.x).put("y", it.y).put("w", it.w).put("h", it.h);
            if (it.cn != null) {
                items.put(at.put("app", now(it.cn.flattenToString())));
                continue;
            }
            AppWidgetProviderInfo info = manager.getAppWidgetInfo(it.widget);
            if (info == null) continue;   // its app is gone, and Home would drop it too
            widgets.put(new JSONObject().put("t", "widget").put("provider", info.provider.flattenToString()).put("name", String.valueOf(info.loadLabel(pm)))
                    .put("list", "items").put("as", "widget").put("at", at));   // where its number goes when it has one: into this list, with this place
        }
        local.put("items", items.toString());
        // Time's clock was put there once, or the person has taken it away since: then it isn't added by itself again.
        if (prefs("home").getBoolean("clockPlaced", false)) local.put("clock", "true");
    }

    private void categories() throws JSONException {
        JSONArray ring = new JSONArray();
        for (Cats.Cat c : Cats.ring(a)) ring.put(c.id);
        local.put("ring", ring.toString());
        JSONObject chosen = new JSONObject();
        for (String key : new TreeMap<>(prefs("cats").getAll()).keySet()) if (key.startsWith("app:")) {
            String cn = key.substring(4);
            chosen.put(now(cn), ids(Cats.of(a, cn, cn.split("/")[0], pm)));
        }
        // Where the two would guess differently (apps that Android calls productivity): what it is here.
        for (android.content.pm.ResolveInfo r : pm.queryIntentActivities(new android.content.Intent(android.content.Intent.ACTION_MAIN)
                .addCategory(android.content.Intent.CATEGORY_LAUNCHER), 0)) {
            String pkg = r.activityInfo.packageName, cn = pkg + "/" + r.activityInfo.name;
            if (r.activityInfo.applicationInfo.category == ApplicationInfo.CATEGORY_PRODUCTIVITY && !chosen.has(cn)) chosen.put(cn, ids(Cats.of(a, cn, pkg, pm)));
        }
        local.put("appcats", chosen.toString());
        JSONObject middle = new JSONObject();
        for (boolean held : new boolean[]{false, true}) {
            ComponentName app = Middle.app(a, held);
            middle.put(held ? "hold" : "tap", Middle.action(a, held)).put(held ? "holdApp" : "tapApp", app == null ? "" : now(app.flattenToString()));
        }
        local.put("middle", middle.toString());
    }

    /** Only categories that there still are. */
    private static JSONArray ids(Set<String> of) {
        Set<String> out = new LinkedHashSet<>();
        for (String id : of) if (Cats.get(id) != null) out.add(id);
        return new JSONArray(out);
    }

    /** How much each app is used, as of then: for the order of all apps. */
    private void usage() throws JSONException {
        JSONObject out = new JSONObject();
        Map<String, ?> all = new TreeMap<>(prefs("usage").getAll());
        for (Map.Entry<String, ?> e : all.entrySet()) {
            if (!e.getKey().startsWith("s:") || !(e.getValue() instanceof Float) || !Float.isFinite((Float) e.getValue())) continue;
            String cn = e.getKey().substring(2);
            Object t = all.get("t:" + cn);
            out.put(now(cn), new JSONObject().put("s", round((Float) e.getValue())).put("t", t instanceof Long ? (Long) t : System.currentTimeMillis()));
        }
        local.put("usage", out.toString());
    }

    // ------------------------------------------------------------ the old Genie's own apps

    /**
     * An app as it is listed: as it is, also if it isn't installed at the moment. Only one of the old Genie's that is gone, while the
     * person's new one is there, becomes the new one.
     */
    private String now(String component) {
        String[] parts = component.split("/", 2);
        String next = next(parts[0]);
        return next == null ? component : next + "/store.shell.MainActivity";
    }

    /** The new app in place of this one of the old Genie's, or null if this is as it should be. */
    private String next(String pkg) {
        String old = a.getPackageName().substring(0, a.getPackageName().lastIndexOf('.') + 1);
        if (prefix == null || !pkg.startsWith(old) || installed(pkg)) return null;
        String name = pkg.substring(old.length());
        for (String now : new String[]{name, name.equals("tv") ? "remote" : name.equals("home") ? "disklauncher" : name}) if (installed(prefix + now)) return prefix + now;
        return null;
    }

    private boolean installed(String pkg) {
        try {
            return pm.getApplicationInfo(pkg, 0).enabled;
        } catch (PackageManager.NameNotFoundException e) {
            return false;
        }
    }
}
