package store.shell;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.provider.Settings;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import java.util.ArrayList;
import java.util.List;

/**
 * Home's settings (from the drawer's Settings button): grid size, icons, shapes, colours. Each choice
 * is saved at once; the home screen picks it up when it comes back. Native, like the rest of Home.
 */
public final class HomeSettings extends Activity {
    private Look look;
    private float density;
    private ScrollView scroll;
    private final List<android.graphics.drawable.Drawable> previewIcons = new ArrayList<>();

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        density = getResources().getDisplayMetrics().density;
        scroll = new ScrollView(this);
        scroll.setOnApplyWindowInsetsListener((v, ins) -> {
            @SuppressWarnings("deprecation") int top = ins.getSystemWindowInsetTop(), bottom = ins.getSystemWindowInsetBottom();
            v.setPadding(0, top, 0, bottom);
            return ins;
        });
        scroll.setClipToPadding(false);
        PackageManager pm = getPackageManager();
        Intent main = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
        for (ResolveInfo ri : pm.queryIntentActivities(main, 0)) {
            if (getPackageName().equals(ri.activityInfo.packageName)) continue;
            previewIcons.add(ri.loadIcon(pm));
            if (previewIcons.size() == 5) break;
        }
        setContentView(scroll);
        build();
    }

    private int dp(float v) {
        return Math.round(v * density);
    }

    @SuppressWarnings("deprecation")
    private void build() {
        look = Look.load(this);
        int y = scroll.getScrollY();
        scroll.removeAllViews();
        scroll.setBackgroundColor(look.panelSolid);
        getWindow().setStatusBarColor(look.panelSolid);
        getWindow().setNavigationBarColor(look.panelSolid);
        scroll.setSystemUiVisibility(look.dark ? 0
                : View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);

        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(dp(20), dp(16), dp(20), dp(32));

        TextView title = text("Home", 28, look.text);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        box.addView(title);

        LinearLayout preview = new LinearLayout(this);
        preview.setGravity(Gravity.CENTER);
        preview.setPadding(0, dp(20), 0, dp(8));
        int size = dp(52);
        for (android.graphics.drawable.Drawable d : previewIcons) {
            ImageView iv = new ImageView(this);
            iv.setImageBitmap(Icons.draw(d, look, size));
            LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(size, size);
            p.setMargins(dp(8), 0, dp(8), 0);
            preview.addView(iv, p);
        }
        box.addView(preview);

        View ringTitle = section(box, "Ring");
        TextView onRing = text("On the ring", 15, look.text);
        onRing.setPadding(0, dp(10), 0, dp(6));
        box.addView(onRing);
        List<Cats.Cat> ring = Cats.ring(this);
        Flow cats = new Flow(this);
        for (Cats.Cat cat : Cats.ALL) {
            boolean on = ring.contains(cat);
            cats.addView(chip(cat.name, on, v -> {
                List<String> ids = new ArrayList<>();
                for (Cats.Cat c : Cats.ALL) if (c == cat ? !on : ring.contains(c)) ids.add(c.id);
                Cats.setRing(this, ids);
                build();
            }));
        }
        box.addView(cats);
        TextView which = text("Apps in a category", 15, look.text);
        which.setPadding(0, dp(14), 0, dp(6));
        box.addView(which);
        Flow pick = new Flow(this);
        for (Cats.Cat cat : ring) pick.addView(chip(cat.name + " …", false, v -> chooseApps(cat)));
        box.addView(pick);

        section(box, "Grid");
        choice(box, "Columns", new String[]{"3", "4", "5", "6"}, null, String.valueOf(look.cols),
                v -> look.cols = Integer.parseInt(v));
        choice(box, "Rows", new String[]{"4", "5", "6", "7", "8"}, null, String.valueOf(look.rows),
                v -> look.rows = Integer.parseInt(v));

        section(box, "Icons");
        choice(box, "Type", Look.ICONS, Look.ICON_NAMES, look.icons, v -> look.icons = v);
        choice(box, "Shape", Look.SHAPES, Look.SHAPE_NAMES, look.shape, v -> look.shape = v);
        choice(box, "Names", new String[]{"on", "off"}, new String[]{"Shown", "Hidden"}, look.labels ? "on" : "off",
                v -> look.labels = v.equals("on"));

        section(box, "Colours");
        choice(box, null, Look.SCHEMES, Look.SCHEME_NAMES, look.scheme, v -> look.scheme = v);

        section(box, "Phone");
        Flow actions = new Flow(this);
        actions.addView(chip("Wallpaper", false, v -> open(Intent.createChooser(new Intent(Intent.ACTION_SET_WALLPAPER), "Wallpaper"))));
        actions.addView(chip("Default home app", false, v -> open(new Intent(Settings.ACTION_HOME_SETTINGS))));
        actions.addView(chip("Version " + Genie.versionName(this), false, v -> Genie.openStore(this, true)));
        box.addView(actions);

        TextView help = text("Swipe up on the home page for all apps, down for notifications. Long-press an app or "
                + "widget to move it (drag) or for its menu; long-press the empty page to add widgets.", 14, look.subtext);
        help.setPadding(0, dp(20), 0, 0);
        box.addView(help);

        scroll.addView(box, new ViewGroup.LayoutParams(-1, -2));
        if (getIntent().getBooleanExtra("ring", false)) {   // from the ring's menu: straight to its part
            getIntent().removeExtra("ring");
            scroll.post(() -> scroll.scrollTo(0, ringTitle.getTop()));
        } else {
            scroll.post(() -> scroll.scrollTo(0, y));
        }
    }

    private void open(Intent i) {
        try {
            startActivity(i);
        } catch (ActivityNotFoundException e) {
            Toast.makeText(this, "Not available on this phone", Toast.LENGTH_SHORT).show();
        }
    }

    private TextView text(String s, float sp, int color) {
        TextView t = new TextView(this);
        t.setText(s);
        t.setTextSize(sp);
        t.setTextColor(color);
        return t;
    }

    private View section(LinearLayout box, String name) {
        TextView t = text(name, 13, look.accent);
        t.setTypeface(Typeface.DEFAULT_BOLD);
        t.setAllCaps(true);
        t.setPadding(0, dp(24), 0, dp(4));
        box.addView(t);
        return t;
    }

    /** Which apps are in a category: every app, ticked if it is in it. */
    private void chooseApps(Cats.Cat cat) {
        PackageManager pm = getPackageManager();
        List<String[]> apps = new ArrayList<>();   // {component, package, label}
        Intent main = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
        for (ResolveInfo ri : pm.queryIntentActivities(main, 0)) {
            if (getPackageName().equals(ri.activityInfo.packageName)) continue;
            String pkg = ri.activityInfo.packageName;
            apps.add(new String[]{pkg + "/" + ri.activityInfo.name, pkg, String.valueOf(ri.loadLabel(pm))});
        }
        java.text.Collator col = java.text.Collator.getInstance();
        apps.sort((a, b) -> col.compare(a[2], b[2]));
        String[] names = new String[apps.size()];
        boolean[] on = new boolean[apps.size()], was = new boolean[apps.size()];
        for (int i = 0; i < apps.size(); i++) {
            names[i] = apps.get(i)[2];
            on[i] = was[i] = Cats.of(this, apps.get(i)[0], apps.get(i)[1], pm).contains(cat.id);
        }
        new android.app.AlertDialog.Builder(this, look.dark ? android.R.style.Theme_DeviceDefault_Dialog_Alert
                : android.R.style.Theme_DeviceDefault_Light_Dialog_Alert)
                .setTitle(cat.name)
                .setMultiChoiceItems(names, on, (d, i, checked) -> on[i] = checked)
                .setPositiveButton("Done", (d, w) -> {
                    for (int i = 0; i < apps.size(); i++) {
                        if (on[i] == was[i]) continue;
                        java.util.Set<String> ids = Cats.of(this, apps.get(i)[0], apps.get(i)[1], pm);
                        if (on[i]) ids.add(cat.id);
                        else ids.remove(cat.id);
                        Cats.set(this, apps.get(i)[0], ids);
                    }
                })
                .setNegativeButton("Cancel", null).show();
    }

    private interface Pick {
        void set(String value);
    }

    /** A row of chips: one of `values` (shown as `names`), the current one highlighted. */
    private void choice(LinearLayout box, String label, String[] values, String[] names, String current, Pick pick) {
        if (label != null) {
            TextView t = text(label, 15, look.text);
            t.setPadding(0, dp(10), 0, dp(6));
            box.addView(t);
        }
        Flow row = new Flow(this);
        for (int i = 0; i < values.length; i++) {
            final String v = values[i];
            row.addView(chip(names == null ? v : names[i], v.equals(current), x -> {
                pick.set(v);
                look.save(this);
                build();
            }));
        }
        box.addView(row);
    }

    private TextView chip(String label, boolean on, View.OnClickListener click) {
        TextView t = text(label, 14, on ? (look.dark ? 0xFF101216 : 0xFFFFFFFF) : look.text);
        t.setGravity(Gravity.CENTER);
        t.setMinHeight(dp(44));
        t.setMinWidth(dp(48));
        t.setPadding(dp(16), 0, dp(16), 0);
        GradientDrawable g = new GradientDrawable();
        g.setColor(on ? look.accent : look.field);
        g.setCornerRadius(dp(22));
        t.setBackground(g);
        t.setOnClickListener(click);
        return t;
    }

    /** Lays its children out in rows, wrapping at the edge. */
    static final class Flow extends ViewGroup {
        private final int gap;

        Flow(Context c) {
            super(c);
            gap = Math.round(8 * c.getResources().getDisplayMetrics().density);
        }

        @Override
        protected void onMeasure(int wSpec, int hSpec) {
            int max = MeasureSpec.getSize(wSpec), x = 0, y = 0, rowH = 0;
            for (int i = 0; i < getChildCount(); i++) {
                View c = getChildAt(i);
                c.measure(MeasureSpec.makeMeasureSpec(max, MeasureSpec.AT_MOST), MeasureSpec.makeMeasureSpec(0, MeasureSpec.UNSPECIFIED));
                if (x > 0 && x + c.getMeasuredWidth() > max) {
                    x = 0;
                    y += rowH + gap;
                    rowH = 0;
                }
                x += c.getMeasuredWidth() + gap;
                rowH = Math.max(rowH, c.getMeasuredHeight());
            }
            setMeasuredDimension(max, y + rowH + gap);
        }

        @Override
        protected void onLayout(boolean changed, int l, int t, int r, int b) {
            int max = r - l, x = 0, y = 0, rowH = 0;
            for (int i = 0; i < getChildCount(); i++) {
                View c = getChildAt(i);
                if (x > 0 && x + c.getMeasuredWidth() > max) {
                    x = 0;
                    y += rowH + gap;
                    rowH = 0;
                }
                c.layout(x, y, x + c.getMeasuredWidth(), y + c.getMeasuredHeight());
                x += c.getMeasuredWidth() + gap;
                rowH = Math.max(rowH, c.getMeasuredHeight());
            }
        }
    }
}
