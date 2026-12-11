package store.shell;

import android.app.Activity;
import android.app.AlertDialog;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProviderInfo;
import android.content.ActivityNotFoundException;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.DashPathEffect;
import android.graphics.Paint;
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
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import java.text.Collator;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Home's settings, in the manner of Time's widget settings: a live preview of the home page on your
 * wallpaper at the top (the real page, drawn small), and below it sliders, choices and colour pairs.
 * Every change is saved at once and shows in the preview; the home screen takes it up on return.
 */
public final class HomeSettings extends Activity {
    private Look look;
    private float density;
    private int insetTop, insetBottom, screenW, screenH;
    private Preview preview;
    private ScrollView scroll;
    private LinearLayout box;
    private final Map<String, Bitmap> icons = new HashMap<>();
    private String iconsFor = "";

    @Override
    @SuppressWarnings("deprecation")
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        density = getResources().getDisplayMetrics().density;
        screenW = getResources().getDisplayMetrics().widthPixels;
        screenH = getResources().getDisplayMetrics().heightPixels;
        look = Look.load(this);

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        preview = new Preview(this);
        root.addView(preview, new LinearLayout.LayoutParams(-1, Math.round(screenH * 0.4f)));
        scroll = new ScrollView(this);
        scroll.setClipToPadding(false);
        root.addView(scroll, new LinearLayout.LayoutParams(-1, 0, 1));
        root.setOnApplyWindowInsetsListener((v, ins) -> {
            insetTop = ins.getSystemWindowInsetTop();
            insetBottom = ins.getSystemWindowInsetBottom();
            preview.setPadding(0, insetTop + dp(8), 0, dp(10));
            scroll.setPadding(0, 0, 0, insetBottom);
            preview.show();
            return ins;
        });
        root.setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
        setContentView(root);
        build();
        preview.show();
    }

    @Override
    protected void onResume() {
        super.onResume();
        look = Look.load(this);   // back from the wallpaper picker, or dark mode turned on: its colours now
        build();
        preview.show();
    }

    @Override
    public void onConfigurationChanged(android.content.res.Configuration c) {
        super.onConfigurationChanged(c);
        look = Look.load(this);
        build();
        preview.show();
    }

    private int dp(float v) {
        return Math.round(v * density);
    }

    /** After a change: save it, and show it in the preview. */
    private void changed() {
        look.save(this);
        look.resolve(this);
        preview.show();
    }

    /** After a choice: the controls too (the chosen one is highlighted). */
    private void rebuilt() {
        changed();
        build();
    }

    @SuppressWarnings("deprecation")
    private void build() {
        int y = scroll.getScrollY();
        scroll.removeAllViews();
        GradientDrawable panel = new GradientDrawable();
        panel.setColor(look.panelSolid);
        panel.setCornerRadii(new float[]{dp(14), dp(14), dp(14), dp(14), 0, 0, 0, 0});
        scroll.setBackground(panel);
        getWindow().setNavigationBarColor(look.panelSolid);
        int flags = View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION;
        if (look.darkHomeText) flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
        if (!look.dark) flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
        scroll.getRootView().setSystemUiVisibility(flags);

        box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(dp(20), dp(10), dp(20), dp(32));

        // ---- the ring
        View ringTitle = title("Ring");
        add(slider("Size", 40, 100, 5, Math.round(look.ringSize * 100),
                v -> v == 100 ? "fills its place" : v + "%", v -> {
                    look.ringSize = v / 100f;
                    changed();
                }));
        add(slider("Up / down", 0, 100, 5, Math.round(look.ringVpos * 100),
                v -> v == 0 ? "at the top" : v == 100 ? "at the bottom" : v == 50 ? "in the middle" : v + "% down", v -> {
                    look.ringVpos = v / 100f;
                    changed();
                }));
        add(slider("Shadow", 0, 100, 5, Math.round(look.ringShadow * 100), v -> v == 0 ? "none" : v + "%", v -> {
            look.ringShadow = v / 100f;
            changed();
        }));
        heading("Position");
        add(seg(new String[]{"left", "center", "right"}, new String[]{"Left", "Centre", "Right"}, look.ringAlign, v -> {
            look.ringAlign = v;
            rebuilt();
        }));
        heading("Colours");
        add(swatches());
        add(note("The line and icons in the first colour, the shadow in the second. Automatic: white, or dark on a light wallpaper."));
        heading("On the ring");
        List<Cats.Cat> ring = Cats.ring(this);
        Flow cats = new Flow(this);
        for (Cats.Cat cat : Cats.ALL) {
            boolean on = ring.contains(cat);
            cats.addView(button(cat.name, on, v -> {
                List<String> ids = new ArrayList<>();
                for (Cats.Cat c : Cats.ALL) if (c == cat ? !on : ring.contains(c)) ids.add(c.id);
                Cats.setRing(this, ids);
                rebuilt();
            }));
        }
        add(cats);
        heading("Apps in a category");
        Flow pick = new Flow(this);
        for (Cats.Cat cat : ring) pick.addView(button(cat.name + " →", false, v -> chooseApps(cat)));
        add(pick);
        add(note("Its place on the page: hold the ring away from its icons, then drag it, or choose Resize."));

        // ---- apps
        title("Apps");
        heading("Columns");
        add(seg(new String[]{"3", "4", "5", "6"}, null, String.valueOf(look.cols), v -> {
            look.cols = Integer.parseInt(v);
            rebuilt();
        }));
        heading("Rows");
        add(seg(new String[]{"4", "5", "6", "7", "8"}, null, String.valueOf(look.rows), v -> {
            look.rows = Integer.parseInt(v);
            rebuilt();
        }));
        heading("Icons");
        add(seg(Look.ICONS, Look.ICON_NAMES, look.icons, v -> {
            look.icons = v;
            rebuilt();
        }));
        heading("Shape");
        add(seg(Look.SHAPES, Look.SHAPE_NAMES, look.shape, v -> {
            look.shape = v;
            rebuilt();
        }));
        heading("Names");
        add(seg(new String[]{"on", "off"}, new String[]{"Shown", "Hidden"}, look.labels ? "on" : "off", v -> {
            look.labels = v.equals("on");
            rebuilt();
        }));
        add(slider("Shadow behind the names", 0, 100, 5, Math.round(look.labelShadow * 100), v -> v == 0 ? "none" : v + "%", v -> {
            look.labelShadow = v / 100f;
            changed();
        }));

        // ---- the list and menus
        title("Colours");
        add(seg(Look.SCHEMES, Look.SCHEME_NAMES, look.scheme, v -> {
            look.scheme = v;
            rebuilt();
        }));
        add(note("For the list of all apps, its search and these settings. Wallpaper: the colours Android takes from it."));

        // ---- the phone
        title("Phone");
        add(pill("Wallpaper", v -> open(Intent.createChooser(new Intent(Intent.ACTION_SET_WALLPAPER), "Wallpaper"))));
        add(pill("Default home app", v -> open(new Intent(Settings.ACTION_HOME_SETTINGS))));
        add(note("Home " + Genie.versionName(this)));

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

    // ------------------------------------------------------------------ controls, as Time's

    private void add(View v) {
        box.addView(v);
    }

    private TextView text(String s, float sp, int color) {
        TextView t = new TextView(this);
        t.setText(s);
        t.setTextSize(sp);
        t.setTextColor(color);
        return t;
    }

    /** A part of the page: large, plain. */
    private View title(String name) {
        TextView t = text(name, 22, look.text);
        t.setPadding(0, dp(26), 0, dp(2));
        box.addView(t);
        return t;
    }

    /** A heading inside a part: small, italic, soft (Time's h3). */
    private void heading(String name) {
        TextView t = text(name, 15, look.subtext);
        t.setTypeface(Typeface.create(Typeface.DEFAULT, Typeface.ITALIC));
        t.setPadding(0, dp(16), 0, dp(8));
        box.addView(t);
    }

    private TextView note(String s) {
        TextView t = text(s, 13, look.subtext);
        t.setPadding(0, dp(8), 0, 0);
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

    /** Time's outlined button. */
    private TextView pill(String label, View.OnClickListener click) {
        TextView t = text(label, 16, look.text);
        t.setGravity(Gravity.CENTER);
        t.setMinHeight(dp(52));
        GradientDrawable g = new GradientDrawable();
        g.setStroke(Math.max(1, dp(1)), look.text);
        g.setCornerRadius(dp(3));
        t.setBackground(g);
        t.setOnClickListener(click);
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-1, -2);
        p.topMargin = dp(10);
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
            name.setTextSize(15 * density);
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

    /** The ring's colour pairs, as Time's: a disc in the shadow colour with a thin ring in the line colour. */
    private Flow swatches() {
        Flow row = new Flow(this);
        row.addView(swatch(0, 0));
        for (int[] pair : Look.RING_PAIRS) row.addView(swatch(pair[0], pair[1]));
        return row;
    }

    private View swatch(int lineColor, int shadowColor) {
        boolean on = look.ringColor == lineColor && look.ringShadowColor == shadowColor;
        View v = new View(this) {
            private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);

            @Override
            protected void onMeasure(int w, int h) {
                setMeasuredDimension(dp(54), dp(54));
            }

            @Override
            protected void onDraw(Canvas c) {
                float r = dp(22), cx = getWidth() / 2f, cy = getHeight() / 2f;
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

    private void chooseApps(Cats.Cat cat) {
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
                .setNegativeButton("Cancel", null).show();
    }

    // ------------------------------------------------------------------ the preview

    /**
     * The home page as it is, built from the same parts (HomeGrid, AppTile, RingView) at the screen's
     * size and drawn small, over the wallpaper; widgets as dashed outlines with their names.
     */
    private final class Preview extends FrameLayout {
        private final HomeGrid page;
        private final Paint frame = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final RectF bounds = new RectF();

        Preview(Context c) {
            super(c);
            page = new HomeGrid(c);
            addView(page);
            setWillNotDraw(false);
            frame.setStyle(Paint.Style.STROKE);
            frame.setStrokeWidth(dp(1));
        }

        void show() {
            page.cols = look.cols;
            page.rows = look.rows;
            page.setPadding(dp(8), insetTop + dp(8), dp(8), insetBottom + dp(16));
            float cw = (screenW - dp(16)) / (float) look.cols;
            float ch = (screenH - insetTop - insetBottom - dp(24)) / (float) look.rows;
            float text = look.labels ? dp(12) * 1.2f + dp(6) : 0;
            int size = Math.max(dp(28), Math.round(Math.min(Math.min(cw * 0.64f, ch - text - dp(14)), dp(60))));
            String key = look.iconKey() + "/" + size;
            if (!key.equals(iconsFor)) {
                icons.clear();
                iconsFor = key;
            }
            page.removeAllViews();
            PackageManager pm = getPackageManager();
            for (Home.Item it : Home.readItems(HomeSettings.this)) {
                View v;
                if (it.ring) {
                    RingView r = new RingView(HomeSettings.this, (cat, x, y, held) -> {
                    });
                    r.bind(Cats.ring(HomeSettings.this), look);
                    v = r;
                } else if (it.isWidget()) {
                    AppWidgetProviderInfo info = AppWidgetManager.getInstance(HomeSettings.this).getAppWidgetInfo(it.widget);
                    v = new Outline(HomeSettings.this, info == null ? "Widget" : info.loadLabel(pm));
                } else {
                    AppTile t = new AppTile(HomeSettings.this);
                    t.bind(app(it.cn, size, pm), size, look.labels, look.homeText(), look.labelShadow, look.homeShadow());
                    v = t;
                }
                page.addView(v, new HomeGrid.Cell(it.x, it.y, Math.min(it.w, look.cols), Math.min(it.h, look.rows)));
            }
            frame.setColor(look.homeText());
            frame.setAlpha(90);
            requestLayout();
            invalidate();
        }

        private AppTile.App app(ComponentName cn, int size, PackageManager pm) {
            String label;
            try {
                label = String.valueOf(pm.getActivityInfo(cn, 0).loadLabel(pm));
            } catch (PackageManager.NameNotFoundException e) {
                label = cn.getPackageName();
            }
            AppTile.App a = new AppTile.App(cn, label);
            String k = cn.flattenToString();
            Bitmap b = icons.get(k);
            if (b == null) {
                try {
                    b = Icons.draw(pm.getActivityIcon(cn), look, size);
                    icons.put(k, b);
                } catch (PackageManager.NameNotFoundException | RuntimeException ignored) {
                }
            }
            a.icon = b;
            return a;
        }

        private float scale() {
            float h = getHeight() - getPaddingTop() - getPaddingBottom();
            return Math.min(h / screenH, (getWidth() - dp(32)) / (float) screenW);
        }

        @Override
        protected void onMeasure(int w, int h) {
            setMeasuredDimension(MeasureSpec.getSize(w), MeasureSpec.getSize(h));
            page.measure(MeasureSpec.makeMeasureSpec(screenW, MeasureSpec.EXACTLY),
                    MeasureSpec.makeMeasureSpec(screenH, MeasureSpec.EXACTLY));
        }

        @Override
        protected void onLayout(boolean changed, int l, int t, int r, int b) {
            page.layout(0, 0, screenW, screenH);
            float s = scale();
            page.setPivotX(0);
            page.setPivotY(0);
            page.setScaleX(s);
            page.setScaleY(s);
            float left = (getWidth() - screenW * s) / 2f;
            page.setTranslationX(left);
            page.setTranslationY(getPaddingTop());
            bounds.set(left, getPaddingTop(), left + screenW * s, getPaddingTop() + screenH * s);
        }

        @Override
        protected void dispatchDraw(Canvas c) {
            super.dispatchDraw(c);
            c.drawRoundRect(bounds, dp(14), dp(14), frame);
        }

        @Override
        public boolean onInterceptTouchEvent(MotionEvent e) {
            return true;   // a picture: nothing in it is pressed
        }

        @Override
        public boolean onTouchEvent(MotionEvent e) {
            return true;
        }
    }

    /** A widget in the preview: a dashed outline with its name. */
    private final class Outline extends View {
        private final String name;
        private final Paint line = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final TextPaint label = new TextPaint(Paint.ANTI_ALIAS_FLAG);

        Outline(Context c, String name) {
            super(c);
            this.name = name;
            line.setStyle(Paint.Style.STROKE);
            line.setStrokeWidth(dp(1.5f));
            line.setColor(look.homeText());
            line.setAlpha(140);
            line.setPathEffect(new DashPathEffect(new float[]{dp(6), dp(5)}, 0));
            label.setColor(look.homeText());
            label.setTextSize(dp(14));
            label.setTextAlign(Paint.Align.CENTER);
        }

        @Override
        protected void onDraw(Canvas c) {
            float m = dp(6);
            c.drawRoundRect(new RectF(m, m, getWidth() - m, getHeight() - m), dp(12), dp(12), line);
            c.drawText(name, getWidth() / 2f, getHeight() / 2f + label.getTextSize() / 3, label);
        }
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
