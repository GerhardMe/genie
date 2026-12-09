package store.genie;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.ColorStateList;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Insets;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.text.TextUtils;
import android.text.format.DateUtils;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import java.io.File;
import java.io.FileOutputStream;
import java.util.ArrayList;
import java.util.List;

public class MainActivity extends Activity {
    /** True while the store is on screen (install confirmations can then be shown directly). */
    static volatile boolean visible;
    /** Set by an app's genie.openInStore(): show that app's details once the list has loaded. */
    static final String EXTRA_APP_ID = "app_id";
    private String pendingDetails;

    private static final long POLL_MS = 60_000;
    private static final java.util.Map<String, Bitmap> ICONS = new java.util.HashMap<>();

    private Store.Index index;
    private String status = "";
    private boolean loading;
    private LinearLayout list;
    private TextView subtitle;
    private final Runnable rerender = this::render;
    private final Runnable poll = new Runnable() {
        @Override public void run() {
            refresh();
            Store.MAIN.postDelayed(this, POLL_MS);
        }
    };

    // ------------------------------------------------------------ lifecycle

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        buildLayout();
        index = Store.cached(this);
        render();
        pendingDetails = getIntent().getStringExtra(EXTRA_APP_ID);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        pendingDetails = intent.getStringExtra(EXTRA_APP_ID);
    }

    @Override
    protected void onResume() {
        super.onResume();
        visible = true;
        Store.listeners.add(rerender);
        Store.MAIN.removeCallbacks(poll);
        Store.MAIN.post(poll); // sync now, then every minute while open. Nothing runs in the background.
        // Coming back online (Wi-Fi joined, roaming turned on…) syncs right away, only while Genie is open.
        try {
            getSystemService(ConnectivityManager.class).registerDefaultNetworkCallback(netCallback);
        } catch (RuntimeException ignored) { }
    }

    private boolean wasOffline;
    private final ConnectivityManager.NetworkCallback netCallback = new ConnectivityManager.NetworkCallback() {
        @Override
        public void onCapabilitiesChanged(Network n, NetworkCapabilities caps) {
            boolean ok = caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED);
            if (ok && wasOffline) Store.MAIN.post(() -> { wasOffline = false; refresh(); });
        }

        @Override
        public void onLost(Network n) {
            Store.MAIN.postDelayed(() -> {      // a moment later: switching networks isn't going offline
                Net.Problem p = Net.check(MainActivity.this);
                if (p == Net.Problem.NONE || !visible) return;
                wasOffline = true; status = p.title + "."; render();
            }, 1500);
        }
    };

    @Override
    protected void onPause() {
        super.onPause();
        visible = false;
        Store.listeners.remove(rerender);
        Store.MAIN.removeCallbacks(poll);
        try {
            getSystemService(ConnectivityManager.class).unregisterNetworkCallback(netCallback);
        } catch (RuntimeException ignored) { }
    }

    private void refresh() {
        if (loading) return;
        loading = true;
        status = "Checking for apps…";
        render();
        Store.IO.execute(() -> {
            Store.Index fresh = null;
            String err = null;
            try {
                fresh = Store.fetch(this);
            } catch (Exception e) {
                err = Net.explain(this, e);
            }
            Store.Index f = fresh;
            String e = err;
            Store.MAIN.post(() -> {
                loading = false;
                if (f != null) index = f;
                wasOffline = e != null;
                String msg = e == null || index == null ? e : e.replaceAll("\\.$", "") + " · showing what Genie saw last.";
                status = msg != null ? msg : "Up to date · checked " +
                        DateUtils.formatDateTime(this, System.currentTimeMillis(), DateUtils.FORMAT_SHOW_TIME);
                render();
                if (pendingDetails != null && index != null) {
                    for (Store.App a : index.apps) if (a.id.equals(pendingDetails)) showDetails(a);
                    pendingDetails = null;
                }
            });
        });
    }

    // ------------------------------------------------------------ actions

    /** Explain what's wrong with the connection, with a button to the setting that fixes it. */
    private boolean offlineDialog() {
        Net.Problem p = Net.check(this);
        if (p == Net.Problem.NONE) return false;
        AlertDialog.Builder b = new AlertDialog.Builder(this).setTitle(p.title).setMessage(p.message);
        Intent panel = Build.VERSION.SDK_INT >= 29 ? new Intent(Settings.Panel.ACTION_INTERNET_CONNECTIVITY)
                : new Intent(Settings.ACTION_WIRELESS_SETTINGS);
        if (p == Net.Problem.ROAMING) {
            b.setPositiveButton("Roaming settings", (d, w) -> openSettings(new Intent(Settings.ACTION_DATA_ROAMING_SETTINGS)));
            b.setNeutralButton("Wi-Fi", (d, w) -> openSettings(panel));
        } else {
            b.setPositiveButton(p == Net.Problem.NO_INTERNET ? "Network settings" : "Internet settings", (d, w) -> openSettings(panel));
        }
        b.setNegativeButton("Cancel", null).show();
        return true;
    }

    private void openSettings(Intent i) {
        try {
            startActivity(i);
        } catch (RuntimeException e) {
            startActivity(new Intent(Settings.ACTION_WIRELESS_SETTINGS));
        }
    }

    private void install(Store.App app) {
        if (offlineDialog()) return;
        if (!getPackageManager().canRequestPackageInstalls()) {
            new AlertDialog.Builder(this)
                    .setTitle("Allow installing apps")
                    .setMessage(getString(R.string.app_name) + " needs your permission to install apps. "
                            + "Turn on \"Allow from this source\" on the next screen, then come back.")
                    .setPositiveButton("Open settings", (d, w) -> startActivity(new Intent(
                            Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getPackageName()))))
                    .setNegativeButton("Cancel", null)
                    .show();
            return;
        }
        Store.setBusy(app.id, "Starting…");
        Store.IO.execute(() -> Installer.install(this, app));
    }

    private void open(Store.App app) {
        Intent i = getPackageManager().getLaunchIntentForPackage(app.id);
        if (i != null) startActivity(i);
    }

    private void uninstall(Store.App app) {
        startActivity(new Intent(Intent.ACTION_DELETE, Uri.parse("package:" + app.id)));
    }

    private void updateAll() {
        if (offlineDialog()) return;
        for (Store.App a : index.apps) {
            long have = Store.installedVersion(this, a.id);
            if (have >= 0 && have < a.versionCode && !Store.busy.containsKey(a.id)) install(a);
        }
    }

    private void showDetails(Store.App app) {
        long have = Store.installedVersion(this, app.id);
        String msg = (app.description.isEmpty() ? app.summary : app.description.trim())
                + "\n\nVersion " + app.versionName
                + (have >= 0 && have < app.versionCode ? " (update available)" : "")
                + "\n" + (app.internet ? "Uses the internet" : "Works offline, no internet access")
                + (app.size > 0 ? "\n" + android.text.format.Formatter.formatShortFileSize(this, app.size) : "");
        AlertDialog.Builder b = new AlertDialog.Builder(this).setTitle(app.name).setMessage(msg);
        if (have < 0) b.setPositiveButton("Install", (d, w) -> install(app));
        else if (have < app.versionCode) b.setPositiveButton("Update", (d, w) -> install(app));
        else b.setPositiveButton("Open", (d, w) -> open(app));
        if (have >= 0) b.setNeutralButton("Uninstall", (d, w) -> uninstall(app));
        b.setNegativeButton("Close", null).show();
    }

    // ------------------------------------------------------------ UI

    private int dp(float v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }

    private int color(int res) {
        return getColor(res);
    }

    // Look and feel follows I-author / gerhard.page: Literata, hairline borders, 2dp corners.
    private Typeface literata;

    private void buildLayout() {
        literata = getResources().getFont(R.font.literata);
        FrameLayout root = new FrameLayout(this);
        if (Build.VERSION.SDK_INT >= 35) { // edge-to-edge: keep clear of system bars
            root.setOnApplyWindowInsetsListener((v, insets) -> {
                Insets i = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                v.setPadding(i.left, i.top, i.right, i.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        ScrollView scroll = new ScrollView(this);
        LinearLayout col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setPadding(dp(20), dp(24), dp(20), dp(32));

        LinearLayout header = new LinearLayout(this);
        header.setGravity(Gravity.CENTER_VERTICAL);
        ImageView logo = new ImageView(this);
        logo.setImageResource(R.mipmap.ic_launcher);
        header.addView(logo, new LinearLayout.LayoutParams(dp(44), dp(44)));
        LinearLayout titles = new LinearLayout(this);
        titles.setOrientation(LinearLayout.VERTICAL);
        titles.setPadding(dp(12), 0, 0, 0);
        titles.addView(text(getString(R.string.app_name), 24, color(R.color.text), 600));
        subtitle = label("");
        titles.addView(subtitle);
        header.addView(titles, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        // ↻ isn't in Literata, so this uses the system font
        TextView refresh = new TextView(this);
        refresh.setText("↻");
        refresh.setTextSize(24);
        refresh.setTextColor(color(R.color.accent));
        refresh.setGravity(Gravity.CENTER);
        refresh.setContentDescription("Refresh");
        refresh.setOnClickListener(v -> refresh());
        refresh.setBackground(ripple(frame(0, 0)));
        header.addView(refresh, new LinearLayout.LayoutParams(dp(48), dp(48)));
        col.addView(header);

        View rule = new View(this);
        rule.setBackgroundColor(color(R.color.line));
        LinearLayout.LayoutParams rp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(1));
        rp.topMargin = dp(18);
        col.addView(rule, rp);

        list = new LinearLayout(this);
        list.setOrientation(LinearLayout.VERTICAL);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.topMargin = dp(18);
        col.addView(list, lp);

        scroll.addView(col);
        root.addView(scroll);
        setContentView(root);
    }

    private void render() {
        if (list == null) return;
        subtitle.setText(status);
        list.removeAllViews();
        if (index == null) {
            Net.Problem p = Net.check(this);
            list.addView(text(loading ? "Loading…" : p != Net.Problem.NONE
                    ? p.title + ". " + p.message + " Genie checks again as soon as you're back online."
                    : "Couldn't reach the store. Check your connection and tap ↻.",
                    15, color(R.color.muted), 400));
            return;
        }

        // Genie itself has an update
        Store.App self = index.self;
        if (self != null && Store.installedVersion(this, getPackageName()) < self.versionCode) {
            list.addView(banner("A new version of " + getString(R.string.app_name) + " is available.",
                    label(self, "Update"), () -> install(self)));
        }

        List<Store.App> updates = new ArrayList<>();
        for (Store.App a : index.apps) {
            long have = Store.installedVersion(this, a.id);
            if (have >= 0 && have < a.versionCode) updates.add(a);
        }
        if (updates.size() > 1) {
            list.addView(banner(updates.size() + " updates available.", "Update all", this::updateAll));
        }

        TextView section = label("Apps · " + index.apps.size());
        section.setPadding(0, 0, 0, dp(8));
        list.addView(section);

        if (index.apps.isEmpty()) {
            list.addView(text("No apps yet. Ask for one.", 15, color(R.color.muted), 400));
            return;
        }
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setBackground(frame(color(R.color.card), color(R.color.line)));
        box.setPadding(dp(1), dp(1), dp(1), dp(1));
        for (int i = 0; i < index.apps.size(); i++) {
            if (i > 0) {
                View hair = new View(this);
                hair.setBackgroundColor(color(R.color.line));
                box.addView(hair, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(1)));
            }
            box.addView(row(index.apps.get(i)));
        }
        list.addView(box);
    }

    private String label(Store.App a, String fallback) {
        String b = Store.busy.get(a.id);
        return b != null ? b : fallback;
    }

    private View row(Store.App app) {
        LinearLayout row = new LinearLayout(this);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setPadding(dp(14), dp(14), dp(14), dp(14));
        row.setBackground(ripple(frame(0, 0)));
        row.setOnClickListener(v -> showDetails(app));

        ImageView icon = new ImageView(this);
        icon.setBackground(frame(color(R.color.line), 0));
        icon.setClipToOutline(true);
        loadIcon(app, icon);
        row.addView(icon, new LinearLayout.LayoutParams(dp(48), dp(48)));

        LinearLayout texts = new LinearLayout(this);
        texts.setOrientation(LinearLayout.VERTICAL);
        texts.setPadding(dp(14), 0, dp(12), 0);
        texts.addView(text(app.name, 16, color(R.color.text), 600));
        TextView summary = text(app.summary, 14, color(R.color.muted), 400);
        summary.setMaxLines(2);
        summary.setEllipsize(TextUtils.TruncateAt.END);
        texts.addView(summary);
        String err = Store.errors.get(app.id);
        if (err != null) texts.addView(text(err, 13, color(R.color.danger), 400));
        row.addView(texts, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));

        long have = Store.installedVersion(this, app.id);
        String busy = Store.busy.get(app.id);
        TextView btn;
        if (busy != null) {
            btn = button(busy, false);
            btn.setEnabled(false);
            btn.setTextColor(color(R.color.muted));
        } else if (have < 0) {
            btn = button("Install", true);
            btn.setOnClickListener(v -> install(app));
        } else if (have < app.versionCode) {
            btn = button("Update", true);
            btn.setOnClickListener(v -> install(app));
        } else {
            btn = button("Open", false);
            btn.setOnClickListener(v -> open(app));
        }
        row.addView(btn);
        if (busy == null) {
            ProgressLine.forget(app.id);
            return row;
        }
        FrameLayout wrap = new FrameLayout(this);
        wrap.addView(row);
        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(3),
                Gravity.BOTTOM);
        lp.setMargins(dp(14), 0, dp(14), dp(6));
        wrap.addView(new ProgressLine(this, app.id, busy, color(R.color.line), color(R.color.accent)), lp);
        return wrap;
    }

    private View banner(String message, String action, Runnable onClick) {
        LinearLayout row = new LinearLayout(this);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setPadding(dp(14), dp(10), dp(10), dp(10));
        int accent = color(R.color.accent);
        row.setBackground(frame((accent & 0x00FFFFFF) | 0x14000000, accent));
        row.addView(text(message, 15, color(R.color.text), 400),
                new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        TextView b = button(action, true);
        b.setOnClickListener(v -> onClick.run());
        row.addView(b);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.bottomMargin = dp(18);
        row.setLayoutParams(lp);
        return row;
    }

    private TextView text(String s, float sp, int color, int weight) {
        TextView t = new TextView(this);
        t.setText(s);
        t.setTextSize(sp);
        t.setTextColor(color);
        t.setTypeface(literata);
        if (weight != 400) t.setFontVariationSettings("'wght' " + weight);
        t.setLineSpacing(0, 1.15f);
        return t;
    }

    /** Small uppercase, letter-spaced, muted: the I-author field-label style. */
    private TextView label(String s) {
        TextView t = text(s, 11, color(R.color.muted), 500);
        t.setAllCaps(true);
        t.setLetterSpacing(0.08f);
        return t;
    }

    private TextView button(String label, boolean primary) {
        TextView b = text(label, 14, primary ? color(R.color.on_accent) : color(R.color.text), 500);
        b.setGravity(Gravity.CENTER);
        b.setMinWidth(dp(76));
        b.setMinHeight(dp(36));
        b.setPadding(dp(14), 0, dp(14), 0);
        b.setBackground(ripple(primary ? frame(color(R.color.accent), 0) : frame(0, color(R.color.line))));
        return b;
    }

    /** 2dp corners, optional 1dp hairline. 0 = none. */
    private GradientDrawable frame(int fill, int stroke) {
        GradientDrawable g = new GradientDrawable();
        g.setColor(fill);
        g.setCornerRadius(dp(2));
        if (stroke != 0) g.setStroke(dp(1), stroke);
        return g;
    }

    private RippleDrawable ripple(GradientDrawable content) {
        return new RippleDrawable(ColorStateList.valueOf(0x22888888), content, frame(0xFFFFFFFF, 0));
    }

    /** An installed app shows the icon it actually has (an update's new icon appears only once it is
     *  installed); other apps show the store's icon, cached on disk per app version. */
    private void loadIcon(Store.App app, ImageView view) {
        long have = Store.installedVersion(this, app.id);
        if (have >= 0) {
            String key = "installed:" + app.id + "_" + have;
            view.setTag(key);
            Bitmap cached = ICONS.get(key);
            if (cached != null) {
                view.setImageBitmap(cached);
                return;
            }
            Store.IO.execute(() -> {
                Bitmap bmp = null;
                try {
                    bmp = squareIcon(getPackageManager().getApplicationIcon(app.id));
                } catch (Exception ignored) {
                }
                Bitmap b = bmp;
                Store.MAIN.post(() -> {
                    if (b == null) {                       // fall back to the store's icon
                        if (key.equals(view.getTag())) loadStoreIcon(app, view);
                        return;
                    }
                    ICONS.put(key, b);
                    if (key.equals(view.getTag())) view.setImageBitmap(b);
                });
            });
            return;
        }
        loadStoreIcon(app, view);
    }

    /** Full square like the store's icon: an adaptive icon's layers without the launcher's mask. */
    private static Bitmap squareIcon(android.graphics.drawable.Drawable d) {
        int size = 192;
        Bitmap bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
        android.graphics.Canvas c = new android.graphics.Canvas(bmp);
        if (d instanceof android.graphics.drawable.AdaptiveIconDrawable) {
            android.graphics.drawable.AdaptiveIconDrawable a = (android.graphics.drawable.AdaptiveIconDrawable) d;
            // Same crop as the store's icon (scripts/build.py keeps the middle 332 of the 432px layers).
            int pad = (Math.round(size * 432f / 332f) - size) / 2;
            for (android.graphics.drawable.Drawable layer : new android.graphics.drawable.Drawable[]{a.getBackground(), a.getForeground()}) {
                if (layer == null) continue;
                layer.setBounds(-pad, -pad, size + pad, size + pad);
                layer.draw(c);
            }
        } else {
            d.setBounds(0, 0, size, size);
            d.draw(c);
        }
        return bmp;
    }

    private void loadStoreIcon(Store.App app, ImageView view) {
        if (app.icon == null || app.icon.isEmpty()) return;
        File dir = new File(getCacheDir(), "icons");
        File f = new File(dir, app.id + "_" + app.versionCode + ".png");
        view.setTag(f.getPath());
        Bitmap cached = ICONS.get(f.getPath());
        if (cached != null) {
            view.setImageBitmap(cached);
            return;
        }
        Store.IO.execute(() -> {
            Bitmap bmp = null;
            try {
                if (!f.exists()) {
                    byte[] data = Store.get(app.iconUrl());
                    dir.mkdirs();
                    try (FileOutputStream out = new FileOutputStream(f)) {
                        out.write(data);
                    }
                }
                bmp = BitmapFactory.decodeFile(f.getPath());
            } catch (Exception ignored) {
            }
            Bitmap b = bmp;
            Store.MAIN.post(() -> {
                if (b != null) ICONS.put(f.getPath(), b);
                if (b != null && f.getPath().equals(view.getTag())) view.setImageBitmap(b);
            });
        });
    }
}
