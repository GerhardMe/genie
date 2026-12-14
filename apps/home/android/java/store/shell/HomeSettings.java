package store.shell;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.provider.Settings;
import android.text.TextPaint;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.HorizontalScrollView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import java.text.Collator;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;

/**
 * Home's settings, in the manner of Time's: a short list of parts (Ring, Categories, Page, All apps),
 * each opening a small page of its own that fits on the screen ("‹" or Back returns). The Ring's page
 * shows the ring itself on your wallpaper at its real size and place, below its few controls; a tap on
 * the wallpaper there goes back too. Saved at once; the home screen takes it up on return.
 */
public final class HomeSettings extends Activity {
    private Look look;
    private float density;
    private int insetTop, insetBottom, screenW;
    private FrameLayout root;
    private RingView ring;
    private LinearLayout panel, box;
    private String page = "main";

    @Override
    @SuppressWarnings("deprecation")
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        density = getResources().getDisplayMetrics().density;
        screenW = getResources().getDisplayMetrics().widthPixels;
        look = Look.load(this);
        if (saved != null) page = saved.getString("page", "main");
        else if (getIntent().getBooleanExtra("ring", false)) page = "ring";

        root = new FrameLayout(this);
        ring = new RingView(this, new RingView.Opener() {
            @Override
            public float openFan(Cats.Cat cat, float x, float y, boolean held) {
                return 0;
            }

            @Override
            public void middle(String action, boolean held) {
            }
        });
        root.addView(ring, new FrameLayout.LayoutParams(0, 0, Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL));
        ScrollView scroll = new ScrollView(this);   // the page fits; this only for a small screen or large text
        panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setClickable(true);   // taps on the panel stay on it; below it (the wallpaper) they go back
        scroll.addView(panel, new ViewGroup.LayoutParams(-1, -2));
        root.addView(scroll, new FrameLayout.LayoutParams(-1, -2, Gravity.TOP));
        root.setOnApplyWindowInsetsListener((v, ins) -> {
            insetTop = ins.getSystemWindowInsetTop();
            insetBottom = ins.getSystemWindowInsetBottom();
            place();
            return ins;
        });
        root.setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
        root.setOnClickListener(v -> {
            if (!page.equals("main")) go("main");
        });
        setContentView(root);
        build();
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        out.putString("page", page);
    }

    @Override
    protected void onResume() {
        super.onResume();
        look = Look.load(this);   // back from the wallpaper picker, or dark mode turned on: its colours now
        build();
    }

    @Override
    public void onConfigurationChanged(android.content.res.Configuration c) {
        super.onConfigurationChanged(c);
        screenW = getResources().getDisplayMetrics().widthPixels;
        look = Look.load(this);
        build();
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (!page.equals("main")) go("main");
        else super.onBackPressed();
    }

    private int dp(float v) {
        return Math.round(v * density);
    }

    private void go(String to) {
        page = to;
        build();
    }

    /** After a change: save it, and show it on the ring. */
    private void changed() {
        look.save(this);
        look.resolve(this);
        showRing();
    }

    /** After a choice: the controls too (the chosen one is highlighted). */
    private void rebuilt() {
        changed();
        build();
    }

    /** The ring where Home puts it: centred, as far from the bottom as from the sides; the panel above it. */
    private void place() {
        float size = look.ring(screenW, density);
        int d = Math.round(screenW * size), m = (screenW - d) / 2;
        FrameLayout.LayoutParams rp = (FrameLayout.LayoutParams) ring.getLayoutParams();
        rp.width = d;
        rp.height = d;
        rp.bottomMargin = m;
        ring.setLayoutParams(rp);
        panel.setPadding(dp(20), insetTop + dp(6), dp(20), dp(14));
    }

    private void showRing() {
        ring.bind(Cats.ring(this), look);
        ring.middle(Middle.action(this, false), Middle.action(this, true), null);
        place();
    }

    @SuppressWarnings("deprecation")
    private void build() {
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(look.panelSolid);
        bg.setCornerRadii(new float[]{0, 0, 0, 0, dp(18), dp(18), dp(18), dp(18)});
        panel.setBackground(bg);
        boolean ringPage = page.equals("ring");   // only there the wallpaper and the ring show
        root.setBackgroundColor(ringPage ? 0 : look.panelSolid);
        ring.setVisibility(ringPage ? View.VISIBLE : View.GONE);
        if (!ringPage) bg.setCornerRadius(0);
        int flags = View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION;
        if (!look.dark) flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
        if (page.equals("ring") ? look.darkHomeText : !look.dark) flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
        root.setSystemUiVisibility(flags);
        panel.removeAllViews();
        box = panel;
        switch (page) {
            case "ring":
                ringPage();
                break;
            case "cats":
                catsPage();
                break;
            case "middle":
                middlePage();
                break;
            case "page":
                pagePage();
                break;
            case "apps":
                appsPage();
                break;
            default:
                mainPage();
        }
        showRing();
    }

    // ------------------------------------------------------------------ the pages

    private void mainPage() {
        LinearLayout head = new LinearLayout(this);
        head.setGravity(Gravity.CENTER_VERTICAL);
        TextView t = text("\u2039  Home", 22, look.text);   // back to the home screen
        t.setMinHeight(dp(56));
        t.setGravity(Gravity.CENTER_VERTICAL);
        t.setOnClickListener(v -> finish());
        head.addView(t, new LinearLayout.LayoutParams(0, -2, 1));
        head.addView(text(Genie.versionName(this), 13, look.subtext));
        add(head);
        List<Cats.Cat> on = Cats.ring(this);
        // switches for what Android decides: on shows it is so, a tap opens the place to change it
        boolean home = isHome();
        add(toggle("Home screen", home ? "Home opens when you press home" : "Another app is the home screen", home,
                v -> open(new Intent(Settings.ACTION_HOME_SETTINGS))));
        boolean notes = HomeNotices.allowed(this);
        add(toggle("Notifications on the ring", notes ? notesSummary(on) : "Beads beside a category whose apps have some",
                notes, v -> open(new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))));
        heading("Home");
        add(row("Ring", Math.round(look.ring(screenW, density) * 100) + "%", v -> go("ring")));
        add(row("Categories", on.size() + " on the ring", v -> go("cats")));
        add(row("Middle", "tap: " + middleName(false).toLowerCase() + " \u00B7 hold: " + middleName(true).toLowerCase(), v -> go("middle")));
        add(row("Page", look.cols + " columns \u00B7 " + name(Look.ICONS, Look.ICON_NAMES, look.icons).toLowerCase()
                + " \u00B7 " + name(Look.SHAPES, Look.SHAPE_NAMES, look.shape).toLowerCase(), v -> go("page")));
        add(row("All apps", name(Look.SORTS, Look.SORT_NAMES, look.sort).toLowerCase(), v -> go("apps")));
        heading("Phone");
        add(row("Wallpaper", "", v -> open(Intent.createChooser(new Intent(Intent.ACTION_SET_WALLPAPER), "Wallpaper"))));
        add(row("Phone settings", "", v -> open(new Intent(Settings.ACTION_SETTINGS))));
    }

    private void ringPage() {
        add(back("Ring"));
        int max = Math.round(Look.ringMax(screenW, density) * 100);
        int now = Math.min(max, Math.round(look.ringSize * 100));
        add(slider("Size", 30, max, 1, now, v -> v == max ? "as large as fits" : v + "% of the width", v -> {
            look.ringSize = v / 100f;
            changed();
        }));
        add(slider("Shadow", 0, 100, 5, Math.round(look.ringShadow * 100), v -> v == 0 ? "none" : v + "%", v -> {
            look.ringShadow = v / 100f;
            changed();
        }));
        LinearLayout sw = new LinearLayout(this);
        sw.addView(swatch(0, 0));
        for (int[] pair : Look.RING_PAIRS) sw.addView(swatch(pair[0], pair[1]));
        HorizontalScrollView hs = new HorizontalScrollView(this);
        hs.setHorizontalScrollBarEnabled(false);
        hs.addView(sw);
        add(hs);
    }

    private void catsPage() {
        add(back("Categories"));
        List<Cats.Cat> on = Cats.ring(this);
        heading("On the ring");
        for (Cats.Cat cat : on) add(catRow(cat, true));
        heading("More");
        for (Cats.Cat cat : Cats.ALL) if (!on.contains(cat) && !cat.id.equals(Cats.MIDDLE)) add(catRow(cat, false));
        heading("The middle's circle");
        add(catRow(Cats.get(Cats.MIDDLE), true));
    }

    /**
     * Whether the beads work, so the owner can tell: not running yet, or how many apps have
     * notifications now and how many of those are in a category on the ring (only those show).
     */
    private String notesSummary(List<Cats.Cat> onRing) {
        if (!HomeNotices.connected()) {
            HomeNotices.rebind(this);
            return "allowed, but Android hasn't started it: tap, turn it off and on";
        }
        Set<String> waiting = HomeNotices.waiting();
        if (waiting.isEmpty()) return "on \u00B7 none waiting now";
        PackageManager pm = getPackageManager();
        Intent mainI = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
        Set<String> shown = new java.util.HashSet<>(), apps = new java.util.HashSet<>();
        for (ResolveInfo ri : pm.queryIntentActivities(mainI, 0)) {
            String pkg = ri.activityInfo.packageName;
            if (!waiting.contains(pkg)) continue;
            apps.add(pkg);
            Set<String> ids = Cats.of(this, pkg + "/" + ri.activityInfo.name, pkg, pm);
            for (Cats.Cat c : onRing) if (ids.contains(c.id)) shown.add(pkg);
        }
        int n = apps.size();   // (system notifications, without an app in the list, aren't counted)
        return "on \u00B7 " + n + (n == 1 ? " app has" : " apps have") + " some \u00B7 " + shown.size() + " on the ring";
    }

    /** What the middle does, or its app's name. */
    private String middleName(boolean held) {
        String a = Middle.action(this, held);
        if (Middle.APP.equals(a)) {
            String label = appLabel(Middle.app(this, held));
            if (label != null) return label;
        }
        return Middle.name(a);
    }

    private String appLabel(ComponentName cn) {
        if (cn == null) return null;
        try {
            return String.valueOf(getPackageManager().getActivityInfo(cn, 0).loadLabel(getPackageManager()));
        } catch (PackageManager.NameNotFoundException e) {
            return null;
        }
    }

    /** The ring's middle: what a tap does, what holding does, and which apps its circle has. */
    private void middlePage() {
        add(back("Middle"));
        for (boolean held : new boolean[]{false, true}) {
            heading(held ? "Held" : "Tapped");
            String now = Middle.action(this, held);
            add(seg(Middle.ACTIONS, Middle.NAMES, now, v -> {
                if (Middle.APP.equals(v)) chooseMiddleApp(held);
                else {
                    Middle.set(this, held, v, null);
                    rebuilt();
                }
            }));
            if (Middle.APP.equals(now)) {
                String label = appLabel(Middle.app(this, held));
                add(row("App", label == null ? "choose one" : label, v -> chooseMiddleApp(held)));
            }
        }
        if (Middle.CIRCLE.equals(Middle.action(this, false)) || Middle.CIRCLE.equals(Middle.action(this, true))) {
            heading("Its circle");
            add(catRow(Cats.get(Cats.MIDDLE), true));
        }
        if (Middle.RECENTS.equals(Middle.action(this, false)) || Middle.RECENTS.equals(Middle.action(this, true))) {
            add(note("The recent apps need \u201cHome: recent apps\u201d on under Accessibility; Home asks the first time."));
        }
    }

    /** Which app the middle opens: every app with a launcher icon, by name. */
    private void chooseMiddleApp(boolean held) {
        PackageManager pm = getPackageManager();
        List<String[]> apps = new ArrayList<>();   // {component, label}
        Intent mainI = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
        for (ResolveInfo ri : pm.queryIntentActivities(mainI, 0)) {
            if (getPackageName().equals(ri.activityInfo.packageName)) continue;
            apps.add(new String[]{ri.activityInfo.packageName + "/" + ri.activityInfo.name, String.valueOf(ri.loadLabel(pm))});
        }
        Collator col = Collator.getInstance();
        apps.sort((a, b) -> col.compare(a[1], b[1]));
        String[] names = new String[apps.size()];
        ComponentName was = Middle.app(this, held);
        int checked = -1;
        for (int i = 0; i < apps.size(); i++) {
            names[i] = apps.get(i)[1];
            if (was != null && was.flattenToString().equals(ComponentName.unflattenFromString(apps.get(i)[0]).flattenToString())) checked = i;
        }
        new AlertDialog.Builder(this, look.dark ? android.R.style.Theme_DeviceDefault_Dialog_Alert
                : android.R.style.Theme_DeviceDefault_Light_Dialog_Alert)
                .setTitle(held ? "Held: open" : "Tapped: open")
                .setSingleChoiceItems(names, checked, (d, i) -> {
                    Middle.set(this, held, Middle.APP, ComponentName.unflattenFromString(apps.get(i)[0]));
                    d.dismiss();
                    rebuilt();
                })
                .setNegativeButton("Cancel", null).show();
    }

    /** A category: its sign, its name, an arrow; a tap opens its apps (and puts it on or off the ring). */
    private View catRow(Cats.Cat cat, boolean in) {
        LinearLayout r = new LinearLayout(this);
        r.setGravity(Gravity.CENTER_VERTICAL);
        r.setMinimumHeight(dp(46));
        View sign = new View(this) {
            private final Paint line = new Paint(Paint.ANTI_ALIAS_FLAG), dot = new Paint(Paint.ANTI_ALIAS_FLAG);

            @Override
            protected void onDraw(Canvas c) {
                line.setStyle(Paint.Style.STROKE);
                line.setStrokeCap(Paint.Cap.ROUND);
                line.setStrokeJoin(Paint.Join.ROUND);
                line.setStrokeWidth(1.6f);
                line.setColor(in ? look.text : look.subtext);
                dot.setColor(line.getColor());
                cat.draw(c, getWidth() / 2f, getHeight() / 2f, dp(22), line, dot);
            }
        };
        r.addView(sign, new LinearLayout.LayoutParams(dp(30), dp(30)));
        TextView t = text(cat.name, 17, in ? look.text : look.subtext);
        t.setPadding(dp(14), 0, 0, 0);
        r.addView(t, new LinearLayout.LayoutParams(0, -2, 1));
        r.addView(text("\u2192", 15, look.subtext));
        r.setOnClickListener(v -> chooseApps(cat, in));
        r.setBackground(hairBelow());
        return r;
    }

    private void pagePage() {
        add(back("Page"));
        LinearLayout layouts = new LinearLayout(this);
        for (int n = 3; n <= 6; n++) layouts.addView(layoutButton(n), new LinearLayout.LayoutParams(0, dp(112), 1));
        add(layouts);
        add(field("Icons", seg(Look.ICONS, new String[]{"Colour", "Themed", "Grey"}, look.icons, v -> {
            look.icons = v;
            rebuilt();
        })));
        if (look.icons.equals("themed")) {   // one colour for every icon: the app's own sign on a plate
            add(note("Themed: every icon drawn the same way, the app's sign (its monochrome icon) on a plate, in the colours below."));
            Flow sw = new Flow(this);
            for (int i = 0; i < Look.ICON_THEMES.length; i++) sw.addView(themeSwatch(i));
            sw.setPadding(0, dp(10), 0, dp(6));
            add(sw);
        }
        Flow shapes = new Flow(this);
        for (String sh : Look.SHAPES) shapes.addView(shapeButton(sh));
        add(field("Shape", shapes));
        add(toggle("Names", "The app's name under its icon", look.labels, v -> {
            look.labels = !look.labels;
            if (look.labels && look.labelShadow <= 0) look.labelShadow = 0.6f;
            rebuilt();
        }));
        if (look.labels) {
            add(toggle("Shadow behind names", "So they read on any wallpaper", look.labelShadow > 0, v -> {
                look.labelShadow = look.labelShadow > 0 ? 0f : 0.6f;
                rebuilt();
            }));
        }
    }

    /** A themed colour: the plate as a disc, the sign as a smaller ring in it; the chosen one circled (Time's swatches). */
    private View themeSwatch(int i) {
        int[] pair = Look.iconTheme(this, i);
        boolean on = i == look.iconTheme;
        View v = new View(this) {
            private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);

            @Override
            protected void onMeasure(int w, int h) {
                setMeasuredDimension(dp(54), dp(54));
            }

            @Override
            protected void onDraw(Canvas c) {
                float cx = getWidth() / 2f, cy = getHeight() / 2f, r = dp(19);
                p.setStyle(Paint.Style.FILL);
                p.setColor(pair[0]);
                c.drawCircle(cx, cy, r, p);
                p.setStyle(Paint.Style.STROKE);
                p.setStrokeWidth(dp(1));
                p.setColor((look.text & 0x00FFFFFF) | 0x40000000);
                c.drawCircle(cx, cy, r, p);
                p.setColor(pair[1]);
                p.setStrokeWidth(dp(2));
                c.drawCircle(cx, cy, r * 0.42f, p);
                if (i == 0) {   // the wallpaper's: a small dot, as on the ring's middle
                    p.setStyle(Paint.Style.FILL);
                    c.drawCircle(cx, cy, dp(2), p);
                }
                if (on) {
                    p.setStyle(Paint.Style.STROKE);
                    p.setStrokeWidth(dp(2));
                    p.setColor(look.text);
                    c.drawCircle(cx, cy, r + dp(5), p);
                }
            }
        };
        v.setContentDescription(i == 0 ? "From the wallpaper" : "Colour " + i);
        v.setOnClickListener(x -> {
            look.iconTheme = i;
            rebuilt();
        });
        return v;
    }

    private void appsPage() {
        add(back("All apps"));
        heading("Order");
        add(seg(Look.SORTS, Look.SORT_NAMES, look.sort, v -> {
            look.sort = v;
            rebuilt();
        }));
    }

    private static String name(String[] values, String[] names, String v) {
        for (int i = 0; i < values.length; i++) if (values[i].equals(v)) return names[i];
        return v;
    }

    /** Whether Home is the phone's home screen now. */
    private boolean isHome() {
        Intent home = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME);
        ResolveInfo ri = getPackageManager().resolveActivity(home, PackageManager.MATCH_DEFAULT_ONLY);
        return ri != null && ri.activityInfo != null && getPackageName().equals(ri.activityInfo.packageName);
    }

    private void open(Intent i) {
        try {
            startActivity(i);
        } catch (ActivityNotFoundException e) {
            Toast.makeText(this, "Not available on this phone", Toast.LENGTH_SHORT).show();
        }
    }

    private AlertDialog.Builder dialog() {
        return new AlertDialog.Builder(this, look.dark ? android.R.style.Theme_DeviceDefault_Dialog_Alert
                : android.R.style.Theme_DeviceDefault_Light_Dialog_Alert);
    }

    // ------------------------------------------------------------------ controls, as Time's

    private void add(View v) {
        box.addView(v);
    }

    private TextView text(String s, float sp, int color) {
        TextView t = new TextView(this);
        t.setText(s);
        t.setTextSize(sp);
        t.setTypeface(Look.serif(this, false));
        t.setTextColor(color);
        return t;
    }

    /** "‹ Name": back to the list. */
    private View back(String name) {
        TextView t = text("\u2039  " + name, 22, look.text);
        t.setMinHeight(dp(56));
        t.setPadding(0, 0, dp(40), 0);   // a wide target
        t.setGravity(Gravity.CENTER_VERTICAL);
        t.setOnClickListener(v -> go("main"));
        return t;
    }

    /** A part: its name, what it is set to now, an arrow (Time's settings rows). */
    private View row(String name, String summary, View.OnClickListener click) {
        LinearLayout r = new LinearLayout(this);
        r.setGravity(Gravity.CENTER_VERTICAL);
        r.setMinimumHeight(dp(54));
        r.addView(text(name, 17, look.text));
        TextView s = text(summary + "  \u2192", 13, look.subtext);
        s.setGravity(Gravity.END);
        s.setSingleLine(true);
        s.setEllipsize(android.text.TextUtils.TruncateAt.START);
        s.setPadding(dp(16), 0, 0, 0);
        r.addView(s, new LinearLayout.LayoutParams(0, -2, 1));
        r.setOnClickListener(click);
        r.setBackground(hairBelow());
        return r;
    }

    /** A choice that is on or off: its name (and a line about it), and Time's switch at the right. */
    private View toggle(String name, String about, boolean on, View.OnClickListener click) {
        LinearLayout r = new LinearLayout(this);
        r.setGravity(Gravity.CENTER_VERTICAL);
        r.setMinimumHeight(dp(58));
        r.setPadding(0, dp(6), 0, dp(6));
        LinearLayout words = new LinearLayout(this);
        words.setOrientation(LinearLayout.VERTICAL);
        words.addView(text(name, 17, look.text));
        if (about != null && !about.isEmpty()) words.addView(text(about, 13, look.subtext));
        r.addView(words, new LinearLayout.LayoutParams(0, -2, 1));
        Switch sw = new Switch(this, on);
        r.addView(sw, new LinearLayout.LayoutParams(dp(52), dp(44)));
        r.setOnClickListener(v -> sw.flip(() -> click.onClick(v)));   // the ring slides over, then the change
        r.setBackground(hairBelow());
        r.setContentDescription(name + (on ? ", on" : ", off"));
        return r;
    }

    /**
     * Time's switch: a line with a hollow ring on it. On: the ring at the right with a small dot in it, ring
     * and line in the text colour; off: at the left, both as faint as a hairline.
     */
    private final class Switch extends View {
        private float t;   // 0 off .. 1 on
        private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);

        Switch(Context c, boolean on) {
            super(c);
            t = on ? 1 : 0;
            setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
        }

        void flip(Runnable then) {
            float from = t, to = t > 0.5f ? 0 : 1;
            android.animation.ValueAnimator a = android.animation.ValueAnimator.ofFloat(0, 1).setDuration(220);
            a.setInterpolator(new android.view.animation.DecelerateInterpolator(1.8f));
            a.addUpdateListener(an -> {
                t = from + (to - from) * (float) an.getAnimatedValue();
                invalidate();
            });
            a.addListener(new android.animation.AnimatorListenerAdapter() {
                @Override
                public void onAnimationEnd(android.animation.Animator an) {
                    then.run();
                }
            });
            a.start();
        }

        @Override
        protected void onDraw(Canvas c) {
            int hair = (look.text & 0x00FFFFFF) | 0x40000000;
            int col = blend(hair, look.text, t);
            float cy = getHeight() / 2f, r = dp(8);
            p.setStyle(Paint.Style.STROKE);
            p.setColor(col);
            p.setStrokeWidth(dp(1 + 0.5f * t));
            c.drawLine(dp(3), cy, getWidth() - dp(3), cy, p);
            float x = dp(9) + r + (dp(27) - dp(9)) * t;
            p.setStyle(Paint.Style.STROKE);   // hollow: the line shows through, as Time's
            p.setColor(col);
            c.drawCircle(x, cy, r - p.getStrokeWidth() / 2, p);
            if (t > 0) {
                p.setStyle(Paint.Style.FILL);
                c.drawCircle(x, cy, dp(3) * t, p);
            }
        }
    }

    private static int blend(int a, int b, float t) {
        int r = 0;
        for (int sh = 0; sh <= 24; sh += 8) {
            int x = (a >> sh) & 255, y = (b >> sh) & 255;
            r |= Math.round(x + (y - x) * t) << sh;
        }
        return r;
    }

    private android.graphics.drawable.Drawable hairBelow() {
        GradientDrawable line = new GradientDrawable();
        line.setColor((look.text & 0x00FFFFFF) | 0x26000000);
        android.graphics.drawable.LayerDrawable l = new android.graphics.drawable.LayerDrawable(new android.graphics.drawable.Drawable[]{line});
        l.setLayerGravity(0, Gravity.BOTTOM | Gravity.FILL_HORIZONTAL);
        l.setLayerHeight(0, Math.max(1, dp(0.7f)));
        return l;
    }

    /** A label on the left, its control on the right. */
    private View field(String label, View control) {
        LinearLayout r = new LinearLayout(this);
        r.setGravity(Gravity.CENTER_VERTICAL);
        r.setMinimumHeight(dp(56));
        TextView t = text(label, 15, look.text);
        r.addView(t, new LinearLayout.LayoutParams(dp(84), -2));
        r.addView(control, new LinearLayout.LayoutParams(0, -2, 1));
        return r;
    }

    /** A heading: small, italic, soft (Time's h3). */
    private void heading(String name) {
        TextView t = text(name, 15, look.subtext);
        t.setTypeface(Look.serif(this, true));
        t.setPadding(0, dp(12), 0, dp(8));
        box.addView(t);
    }

    private TextView note(String s) {
        TextView t = text(s, 13, look.subtext);
        t.setPadding(0, dp(10), 0, 0);
        return t;
    }

    private interface Pick {
        void set(String value);
    }

    /** One of several: buttons in a row (Time's .seg), the chosen one filled. */
    private Flow seg(String[] values, String[] names, String current, Pick pick) {
        Flow row = new Flow(this);
        for (int i = 0; i < values.length; i++) {
            final String v = values[i];
            row.addView(button(names == null ? v : names[i], v.equals(current), x -> pick.set(v)));
        }
        return row;
    }

    private TextView button(String label, boolean on, View.OnClickListener click) {
        TextView t = text(label, 14, on ? look.panelSolid : look.text);
        t.setGravity(Gravity.CENTER);
        t.setMinHeight(dp(40));
        t.setMinWidth(dp(44));
        t.setPadding(dp(12), 0, dp(12), 0);
        GradientDrawable g = new GradientDrawable();
        g.setColor(on ? look.text : look.field);
        g.setCornerRadius(dp(3));
        t.setBackground(g);
        t.setOnClickListener(click);
        return t;
    }

    /** How many rows Home fits above the ring with n columns (as Home.pad works it out). */
    private int rowsFor(int n) {
        int h = getResources().getDisplayMetrics().heightPixels, side = dp(8);
        int d = Math.round(screenW * look.ring(screenW, density)), m = (screenW - d) / 2;
        float avail = h - insetTop - dp(8) - (m + d + dp(4));
        float cell = (screenW - 2f * side) / n;
        return Math.max(1, Math.min(10, (int) (avail / (cell * (look.labels ? 1.15f : 1f)))));
    }

    /** A layout to choose: the screen drawn small, its icons as dots above the ring; the chosen one bold. */
    private View layoutButton(int n) {
        boolean on = n == look.cols;
        int rows = rowsFor(n);
        View v = new View(this) {
            private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);

            @Override
            protected void onDraw(Canvas c) {
                int h = getResources().getDisplayMetrics().heightPixels;
                float bh = getHeight() - dp(8), bw = bh * screenW / h, l = (getWidth() - bw) / 2f, t = dp(4), k = bw / screenW;
                p.setColor(look.text);
                p.setStyle(Paint.Style.STROKE);
                p.setStrokeWidth(dp(on ? 1.6f : 0.8f));
                p.setAlpha(on ? 255 : 140);
                c.drawRoundRect(l, t, l + bw, t + bh, dp(6), dp(6), p);
                // the ring, at its place
                float d = screenW * look.ring(screenW, density) * k, m = (bw - d) / 2f;
                p.setStrokeWidth(dp(0.8f));
                c.drawCircle(l + bw / 2f, t + bh - m - d / 2f, d / 2f, p);
                // the icons above it
                p.setStyle(Paint.Style.FILL);
                float gridTop = t + dp(5), gridBottom = t + bh - m - d - dp(2), cw = (bw - dp(6)) / n;
                float ch = Math.min(cw * 1.15f, (gridBottom - gridTop) / rows), r = Math.min(cw, ch) * 0.22f;
                for (int y = 0; y < rows; y++)
                    for (int x = 0; x < n; x++)
                        c.drawCircle(l + dp(3) + cw * (x + 0.5f), gridTop + ch * (y + 0.5f), r, p);
            }
        };
        v.setContentDescription(n + " columns");
        v.setOnClickListener(x -> {
            look.cols = n;
            rebuilt();
        });
        return v;
    }

    /** A shape, drawn as the outline it gives the icons; the chosen one filled. */
    private View shapeButton(String sh) {
        boolean on = sh.equals(look.shape);
        View v = new View(this) {
            private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);

            @Override
            protected void onMeasure(int w, int h) {
                setMeasuredDimension(dp(40), dp(40));
            }

            @Override
            protected void onDraw(Canvas c) {
                int s = dp(26);
                Path path = Icons.shape(sh, s);
                c.save();
                c.translate((getWidth() - s) / 2f, (getHeight() - s) / 2f);
                p.setColor(look.text);
                p.setStyle(on ? Paint.Style.FILL : Paint.Style.STROKE);
                p.setStrokeWidth(dp(1.3f));
                if (path != null) c.drawPath(path, p);
                else c.drawRoundRect(new RectF(0, 0, s, s), s * 0.3f, s * 0.3f, p);
                c.restore();
            }
        };
        v.setContentDescription(name(Look.SHAPES, Look.SHAPE_NAMES, sh));
        v.setOnClickListener(x -> {
            look.shape = sh;
            rebuilt();
        });
        return v;
    }

    /** Time's outlined button. */
    private TextView pill(String label, View.OnClickListener click) {
        TextView t = text(label, 16, look.text);
        t.setGravity(Gravity.CENTER);
        t.setMinHeight(dp(48));
        GradientDrawable g = new GradientDrawable();
        g.setStroke(Math.max(1, dp(1)), look.text);
        g.setCornerRadius(dp(3));
        t.setBackground(g);
        t.setOnClickListener(click);
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-1, -2);
        p.topMargin = dp(4);
        p.bottomMargin = dp(6);
        t.setLayoutParams(p);
        return t;
    }

    private interface Show {
        String text(int v);
    }

    private interface Change {
        void set(int v);
    }

    private Slider slider(String label, int min, int max, int step, int value, Show show, Change change) {
        return new Slider(this, label, min, max, step, value, show, change);
    }

    /** A slider with its label and value on a line above it, the track a hairline, the thumb a ring (Time's). */
    private final class Slider extends View {
        private final String label;
        private final int min, max, step, slop;
        private int value;
        private final Show show;
        private final Change change;
        private final TextPaint name = new TextPaint(Paint.ANTI_ALIAS_FLAG), val = new TextPaint(Paint.ANTI_ALIAS_FLAG);
        private final Paint track = new Paint(Paint.ANTI_ALIAS_FLAG), thumb = new Paint(Paint.ANTI_ALIAS_FLAG),
                ring = new Paint(Paint.ANTI_ALIAS_FLAG);
        private float downX, downY;
        private boolean dragging;

        Slider(Context c, String label, int min, int max, int step, int value, Show show, Change change) {
            super(c);
            this.label = label;
            this.min = min;
            this.max = max;
            this.step = step;
            this.value = value;
            this.show = show;
            this.change = change;
            slop = ViewConfiguration.get(c).getScaledTouchSlop();
            name.setTextSize(16 * density);
            name.setTypeface(Look.serif(c, false));
            val.setTypeface(Look.serif(c, true));
            name.setColor(look.text);
            val.setTextSize(14 * density);
            val.setColor(look.subtext);
            val.setTextAlign(Paint.Align.RIGHT);
            track.setColor(look.text);
            track.setAlpha(80);
            track.setStrokeWidth(2 * density);
            track.setStrokeCap(Paint.Cap.ROUND);
            thumb.setColor(look.panelSolid);
            ring.setStyle(Paint.Style.STROKE);
            ring.setStrokeWidth(1.5f * density);
            ring.setColor(look.text);
            setContentDescription(label);
        }

        @Override
        protected void onMeasure(int w, int h) {
            setMeasuredDimension(MeasureSpec.getSize(w), dp(70));
        }

        private float x0() {
            return dp(13);
        }

        private float x1() {
            return getWidth() - dp(13);
        }

        @Override
        protected void onDraw(Canvas c) {
            float base = dp(30);
            c.drawText(label, 0, base, name);
            c.drawText(show.text(value), getWidth(), base, val);
            float y = dp(52), t = (value - min) / (float) (max - min), x = x0() + (x1() - x0()) * t;
            c.drawLine(x0(), y, x1(), y, track);
            c.drawCircle(x, y, dp(13), thumb);
            ring.setStyle(dragging ? Paint.Style.FILL_AND_STROKE : Paint.Style.STROKE);
            c.drawCircle(x, y, dp(12), ring);
        }

        private void setFrom(float x) {
            float t = Math.max(0, Math.min(1, (x - x0()) / (x1() - x0())));
            int v = min + Math.round(t * (max - min) / step) * step;
            if (v != value) {
                value = v;
                change.set(v);
                invalidate();
            }
        }

        @Override
        public boolean onTouchEvent(MotionEvent e) {
            switch (e.getActionMasked()) {
                case MotionEvent.ACTION_DOWN:
                    downX = e.getX();
                    downY = e.getY();
                    dragging = false;
                    return true;
                case MotionEvent.ACTION_MOVE:
                    if (!dragging && Math.abs(e.getX() - downX) > slop && Math.abs(e.getX() - downX) > Math.abs(e.getY() - downY)) {
                        dragging = true;
                        getParent().requestDisallowInterceptTouchEvent(true);
                    }
                    if (dragging) setFrom(e.getX());
                    return true;
                case MotionEvent.ACTION_UP:
                    if (!dragging) setFrom(e.getX());   // a tap: straight there
                    dragging = false;
                    invalidate();
                    return true;
                case MotionEvent.ACTION_CANCEL:
                    dragging = false;
                    invalidate();
                    return true;
                default:
                    return true;
            }
        }
    }

    private View swatch(int lineColor, int shadowColor) {
        boolean on = look.ringColor == lineColor && look.ringShadowColor == shadowColor;
        View v = new View(this) {
            private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);

            @Override
            protected void onMeasure(int w, int h) {
                setMeasuredDimension(dp(46), dp(46));
            }

            @Override
            protected void onDraw(Canvas c) {
                float r = dp(17), cx = getWidth() / 2f, cy = getHeight() / 2f;
                p.setStyle(Paint.Style.FILL);
                if (lineColor == 0) {   // automatic: half white, half dark
                    p.setColor(0xFF2A2D31);
                    c.drawCircle(cx, cy, r, p);
                    p.setColor(0xFFFFFFFF);
                    c.drawArc(new RectF(cx - r, cy - r, cx + r, cy + r), 90, 180, true, p);
                } else {
                    p.setColor(shadowColor);
                    c.drawCircle(cx, cy, r, p);
                    p.setStyle(Paint.Style.STROKE);
                    p.setStrokeWidth(dp(2));
                    p.setColor(lineColor);
                    c.drawCircle(cx, cy, r * 0.55f, p);
                }
                p.setStyle(Paint.Style.STROKE);
                p.setStrokeWidth(dp(1.5f));
                p.setColor(look.text);
                p.setAlpha(on ? 255 : 60);
                c.drawCircle(cx, cy, on ? r + dp(4) : r, p);
            }
        };
        v.setContentDescription(lineColor == 0 ? "Automatic colours" : "Colour pair");
        v.setOnClickListener(x -> {
            look.ringColor = lineColor;
            look.ringShadowColor = shadowColor;
            rebuilt();
        });
        return v;
    }

    // ------------------------------------------------------------------ which apps are in a category

    /** A category's apps, ticked; its third button puts it on the ring or takes it off. */
    private void chooseApps(Cats.Cat cat, boolean onRing) {
        PackageManager pm = getPackageManager();
        List<String[]> apps = new ArrayList<>();   // {component, package, label}
        Intent main = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
        for (ResolveInfo ri : pm.queryIntentActivities(main, 0)) {
            if (getPackageName().equals(ri.activityInfo.packageName)) continue;
            String pkg = ri.activityInfo.packageName;
            apps.add(new String[]{pkg + "/" + ri.activityInfo.name, pkg, String.valueOf(ri.loadLabel(pm))});
        }
        Collator col = Collator.getInstance();
        apps.sort((a, b) -> col.compare(a[2], b[2]));
        String[] names = new String[apps.size()];
        boolean[] on = new boolean[apps.size()], was = new boolean[apps.size()];
        for (int i = 0; i < apps.size(); i++) {
            names[i] = apps.get(i)[2];
            on[i] = was[i] = Cats.of(this, apps.get(i)[0], apps.get(i)[1], pm).contains(cat.id);
        }
        new AlertDialog.Builder(this, look.dark ? android.R.style.Theme_DeviceDefault_Dialog_Alert
                : android.R.style.Theme_DeviceDefault_Light_Dialog_Alert)
                .setTitle(cat.name)
                .setMultiChoiceItems(names, on, (d, i, checked) -> on[i] = checked)
                .setPositiveButton("Done", (d, w) -> {
                    for (int i = 0; i < apps.size(); i++) {
                        if (on[i] == was[i]) continue;
                        Set<String> ids = Cats.of(this, apps.get(i)[0], apps.get(i)[1], pm);
                        if (on[i]) ids.add(cat.id);
                        else ids.remove(cat.id);
                        Cats.set(this, apps.get(i)[0], ids);
                    }
                })
                .setNegativeButton("Cancel", null)
                .setNeutralButton(cat.id.equals(Cats.MIDDLE) ? null : onRing ? "Off the ring" : "On the ring", (d, w) -> {
                    List<String> ids = new ArrayList<>();
                    for (Cats.Cat c : Cats.ring(this)) if (c != cat) ids.add(c.id);
                    if (!onRing) ids.add(cat.id);
                    Cats.setRing(this, ids);
                    rebuilt();
                }).show();
    }

    /** Lays its children out in rows, wrapping at the edge. */
    static final class Flow extends ViewGroup {
        private final int gap;

        Flow(Context c) {
            super(c);
            gap = Math.round(6 * c.getResources().getDisplayMetrics().density);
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
            setMeasuredDimension(max, y + rowH);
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
