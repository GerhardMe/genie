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
    }

    @Override
    protected void onPause() {
        super.onPause();
        visible = false;
        Store.listeners.remove(rerender);
        Store.MAIN.removeCallbacks(poll);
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
                err = "Offline: " + e.getMessage();
            }
            Store.Index f = fresh;
            String e = err;
            Store.MAIN.post(() -> {
                loading = false;
                if (f != null) index = f;
                status = e != null ? e : "Up to date · checked " +
                        DateUtils.formatDateTime(this, System.currentTimeMillis(), DateUtils.FORMAT_SHOW_TIME);
                render();
                if (f != null) autoUpdate();
                if (pendingDetails != null && index != null) {
                    for (Store.App a : index.apps) if (a.id.equals(pendingDetails)) showDetails(a);
                    pendingDetails = null;
                }
            });
        });
    }

    /**
     * Updates apps Genie installed itself. Android 12+ lets those go through without a
     * confirmation dialog. Apps installed some other way show an Update button instead.
     */
    private void autoUpdate() {
        if (!getPackageManager().canRequestPackageInstalls()) return;
        for (Store.App a : index.apps) {
            long have = Store.installedVersion(this, a.id);
            if (have >= 0 && have < a.versionCode && Store.installedByUs(this, a.id)
                    && !Store.busy.containsKey(a.id) && !Store.errors.containsKey(a.id)) {
                install(a);
            }
        }
    }

    // ------------------------------------------------------------ actions

    private void install(Store.App app) {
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

    private void buildLayout() {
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
        col.setPadding(dp(16), dp(20), dp(16), dp(24));

        LinearLayout header = new LinearLayout(this);
        header.setGravity(Gravity.CENTER_VERTICAL);
        ImageView logo = new ImageView(this);
        logo.setImageResource(R.mipmap.ic_launcher);
        header.addView(logo, new LinearLayout.LayoutParams(dp(52), dp(52)));
        LinearLayout titles = new LinearLayout(this);
        titles.setOrientation(LinearLayout.VERTICAL);
        titles.setPadding(dp(12), 0, 0, 0);
        TextView title = text(getString(R.string.app_name), 26, color(R.color.text), true);
        subtitle = text("", 13, color(R.color.muted), false);
        titles.addView(title);
        titles.addView(subtitle);
        header.addView(titles, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        TextView refresh = text("↻", 26, color(R.color.accent), false);
        refresh.setGravity(Gravity.CENTER);
        refresh.setContentDescription("Refresh");
        refresh.setOnClickListener(v -> refresh());
        refresh.setBackground(ripple(0, dp(24)));
        header.addView(refresh, new LinearLayout.LayoutParams(dp(48), dp(48)));
        col.addView(header);

        list = new LinearLayout(this);
        list.setOrientation(LinearLayout.VERTICAL);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.topMargin = dp(16);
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
            list.addView(text(loading ? "Loading…" : "Couldn't reach the store. Check your connection and tap ↻.",
                    15, color(R.color.muted), false));
            return;
        }

        // Genie itself has an update
        Store.App self = index.self;
        if (self != null && Store.installedVersion(this, getPackageName()) < self.versionCode) {
            list.addView(banner("A new version of " + getString(R.string.app_name) + " is available",
                    label(self, "Update"), () -> install(self)));
        }

        List<Store.App> updates = new ArrayList<>();
        for (Store.App a : index.apps) {
            long have = Store.installedVersion(this, a.id);
            if (have >= 0 && have < a.versionCode) updates.add(a);
        }
        if (updates.size() > 1) {
            list.addView(banner(updates.size() + " updates available", "Update all", this::updateAll));
        }

        if (index.apps.isEmpty()) {
            list.addView(text("No apps yet. Ask for one!", 15, color(R.color.muted), false));
        }
        for (Store.App a : index.apps) list.addView(card(a));
    }

    private String label(Store.App a, String fallback) {
        String b = Store.busy.get(a.id);
        return b != null ? b : fallback;
    }

    private View card(Store.App app) {
        LinearLayout row = new LinearLayout(this);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setPadding(dp(12), dp(12), dp(12), dp(12));
        row.setBackground(ripple(color(R.color.card), dp(18)));
        row.setOnClickListener(v -> showDetails(app));

        ImageView icon = new ImageView(this);
        icon.setBackground(rounded(color(R.color.line), dp(14)));
        icon.setClipToOutline(true);
        loadIcon(app, icon);
        row.addView(icon, new LinearLayout.LayoutParams(dp(56), dp(56)));

        LinearLayout texts = new LinearLayout(this);
        texts.setOrientation(LinearLayout.VERTICAL);
        texts.setPadding(dp(14), 0, dp(10), 0);
        texts.addView(text(app.name, 17, color(R.color.text), true));
        TextView summary = text(app.summary, 14, color(R.color.muted), false);
        summary.setMaxLines(2);
        summary.setEllipsize(TextUtils.TruncateAt.END);
        texts.addView(summary);
        String err = Store.errors.get(app.id);
        if (err != null) texts.addView(text(err, 13, 0xFFDC2626, false));
        row.addView(texts, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));

        long have = Store.installedVersion(this, app.id);
        String busy = Store.busy.get(app.id);
        TextView btn;
        if (busy != null) {
            btn = button(busy, false);
            btn.setEnabled(false);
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

        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.bottomMargin = dp(10);
        row.setLayoutParams(lp);
        return row;
    }

    private View banner(String message, String action, Runnable onClick) {
        LinearLayout row = new LinearLayout(this);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setPadding(dp(14), dp(10), dp(10), dp(10));
        row.setBackground(rounded(color(R.color.card), dp(18)));
        row.addView(text(message, 15, color(R.color.text), true),
                new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        TextView b = button(action, true);
        b.setOnClickListener(v -> onClick.run());
        row.addView(b);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.bottomMargin = dp(10);
        row.setLayoutParams(lp);
        return row;
    }

    private TextView text(String s, float sp, int color, boolean bold) {
        TextView t = new TextView(this);
        t.setText(s);
        t.setTextSize(sp);
        t.setTextColor(color);
        if (bold) t.setTypeface(Typeface.create(Typeface.DEFAULT, Typeface.BOLD));
        return t;
    }

    private TextView button(String label, boolean primary) {
        TextView b = text(label, 14, primary ? color(R.color.on_accent) : color(R.color.accent), true);
        b.setGravity(Gravity.CENTER);
        b.setMinWidth(dp(84));
        b.setMinHeight(dp(40));
        b.setPadding(dp(14), 0, dp(14), 0);
        b.setBackground(ripple(primary ? color(R.color.accent) : color(R.color.line), dp(20)));
        return b;
    }

    private GradientDrawable rounded(int fill, int radius) {
        GradientDrawable g = new GradientDrawable();
        g.setColor(fill);
        g.setCornerRadius(radius);
        return g;
    }

    private RippleDrawable ripple(int fill, int radius) {
        GradientDrawable mask = rounded(0xFFFFFFFF, radius);
        return new RippleDrawable(ColorStateList.valueOf(0x33888888),
                fill == 0 ? null : rounded(fill, radius), mask);
    }

    /** Icons are cached on disk per app version. */
    private void loadIcon(Store.App app, ImageView view) {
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
