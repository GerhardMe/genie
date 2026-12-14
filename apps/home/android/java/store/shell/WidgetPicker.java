package store.shell;

import android.app.Dialog;
import android.appwidget.AppWidgetProviderInfo;
import android.content.Context;
import android.content.pm.PackageManager;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.text.Editable;
import android.text.InputType;
import android.text.TextWatcher;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowManager;
import android.widget.EditText;
import android.widget.HorizontalScrollView;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import java.text.Collator;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Choosing a widget: a search, then the apps that have widgets; tapping an app shows its widgets side by
 * side as their previews (as the app draws them), with their size in cells. Tapping one adds it.
 */
final class WidgetPicker {
    interface Picked {
        void pick(AppWidgetProviderInfo info);
    }

    interface Span {
        int[] of(AppWidgetProviderInfo info);
    }

    private final Context c;
    private final Look look;
    private final float density;
    private final Map<String, List<AppWidgetProviderInfo>> byApp = new LinkedHashMap<>();
    private final Map<String, String> names = new LinkedHashMap<>();
    private final Map<String, Drawable> appIcons = new LinkedHashMap<>();
    private final Span span;
    private final Picked picked;
    private Dialog dialog;
    private LinearLayout list;
    private String open;   // the app whose widgets show
    private String query = "";

    WidgetPicker(Context c, Look look, List<AppWidgetProviderInfo> all, Span span, Picked picked) {
        this.c = c;
        this.look = look;
        this.span = span;
        this.picked = picked;
        density = c.getResources().getDisplayMetrics().density;
        PackageManager pm = c.getPackageManager();
        Map<String, List<AppWidgetProviderInfo>> m = new LinkedHashMap<>();
        for (AppWidgetProviderInfo p : all) {
            String pkg = p.provider.getPackageName();
            if (!names.containsKey(pkg)) {
                try {
                    names.put(pkg, String.valueOf(pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0))));
                    appIcons.put(pkg, pm.getApplicationIcon(pkg));
                } catch (PackageManager.NameNotFoundException e) {
                    names.put(pkg, pkg);
                }
            }
            m.computeIfAbsent(pkg, k -> new ArrayList<>()).add(p);
        }
        Collator col = Collator.getInstance();
        List<String> pkgs = new ArrayList<>(m.keySet());
        pkgs.sort((a, b) -> col.compare(names.get(a), names.get(b)));
        for (String pkg : pkgs) {
            List<AppWidgetProviderInfo> ws = m.get(pkg);
            ws.sort((a, b) -> col.compare(a.loadLabel(pm), b.loadLabel(pm)));
            byApp.put(pkg, ws);
        }
    }

    private int dp(float v) {
        return Math.round(v * density);
    }

    private TextView text(String s, float sp, int color) {
        TextView t = new TextView(c);
        t.setText(s);
        t.setTextSize(sp);
        t.setTypeface(Look.serif(c, false));
        t.setTextColor(color);
        return t;
    }

    @SuppressWarnings("deprecation")
    void show() {
        dialog = new Dialog(c, android.R.style.Theme_DeviceDefault_NoActionBar);
        LinearLayout root = new LinearLayout(c);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(look.panelSolid);
        root.setPadding(dp(20), dp(6), dp(20), 0);
        // the window reaches under the bars (as every app's does now): keep clear of them, as Settings does
        root.setOnApplyWindowInsetsListener((v, ins) -> {
            @SuppressWarnings("deprecation") int top = ins.getSystemWindowInsetTop(), bottom = ins.getSystemWindowInsetBottom();
            v.setPadding(dp(20), top + dp(6), dp(20), bottom);
            return ins;
        });

        TextView back = text("\u2039  Widgets", 22, look.text);   // as Settings' pages: "‹  Name", back
        back.setMinHeight(dp(56));
        back.setPadding(0, 0, dp(40), 0);
        back.setGravity(Gravity.CENTER_VERTICAL);
        back.setOnClickListener(v -> dialog.dismiss());
        root.addView(back, new LinearLayout.LayoutParams(-2, -2));

        EditText search = new EditText(c);
        search.setHint("Search");
        search.setSingleLine(true);
        search.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        search.setTextSize(17);
        search.setTypeface(Look.serif(c, false));
        search.setTextColor(look.text);
        search.setHintTextColor(look.subtext);
        search.setBackground(null);
        search.setPadding(0, dp(10), 0, dp(10));
        search.addTextChangedListener(new TextWatcher() {
            @Override
            public void beforeTextChanged(CharSequence s, int a, int b, int n) {
            }

            @Override
            public void onTextChanged(CharSequence s, int a, int b, int n) {
            }

            @Override
            public void afterTextChanged(Editable s) {
                query = s.toString().trim().toLowerCase(Locale.ROOT);
                fill();
            }
        });
        root.addView(search, new LinearLayout.LayoutParams(-1, -2));
        View hair = new View(c);
        hair.setBackgroundColor((look.text & 0x00FFFFFF) | 0x26000000);
        root.addView(hair, new LinearLayout.LayoutParams(-1, Math.max(1, dp(1))));

        ScrollView scroll = new ScrollView(c);
        list = new LinearLayout(c);
        list.setOrientation(LinearLayout.VERTICAL);
        list.setPadding(0, dp(8), 0, dp(24));
        scroll.addView(list);
        root.addView(scroll, new LinearLayout.LayoutParams(-1, 0, 1));

        dialog.setContentView(root);
        Window w = dialog.getWindow();
        if (w != null) {
            int flags = View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                    | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION;   // as Settings: under the bars, padded clear of them
            if (!look.dark) flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            root.setSystemUiVisibility(flags);
            w.setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT);
            w.setStatusBarColor(look.panelSolid);
            w.setNavigationBarColor(look.panelSolid);
            w.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE | WindowManager.LayoutParams.SOFT_INPUT_STATE_HIDDEN);
        }
        fill();
        dialog.show();
    }

    private boolean matches(String pkg, AppWidgetProviderInfo p) {
        if (query.isEmpty()) return true;
        if (names.get(pkg).toLowerCase(Locale.ROOT).contains(query)) return true;
        return p != null && p.loadLabel(c.getPackageManager()).toLowerCase(Locale.ROOT).contains(query);
    }

    /** The apps (those matching the search), the open one with its widgets below it. */
    private void fill() {
        list.removeAllViews();
        List<String> shown = new ArrayList<>();
        for (Map.Entry<String, List<AppWidgetProviderInfo>> e : byApp.entrySet()) {
            boolean any = matches(e.getKey(), null);
            for (AppWidgetProviderInfo p : e.getValue()) any |= matches(e.getKey(), p);
            if (any) shown.add(e.getKey());
        }
        if (shown.isEmpty()) {
            TextView none = text(byApp.isEmpty() ? "No widgets installed" : "No widgets match", 15, look.subtext);
            none.setPadding(0, dp(16), 0, 0);
            list.addView(none);
            return;
        }
        for (String pkg : shown) {
            boolean expanded = pkg.equals(open) || shown.size() == 1;
            list.addView(appRow(pkg, expanded));
            if (expanded) list.addView(previews(pkg));
        }
    }

    private View appRow(String pkg, boolean expanded) {
        LinearLayout row = new LinearLayout(c);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setMinimumHeight(dp(58));
        ImageView icon = new ImageView(c);
        icon.setImageDrawable(appIcons.get(pkg));
        row.addView(icon, new LinearLayout.LayoutParams(dp(30), dp(30)));
        TextView name = text(names.get(pkg), 17, look.text);
        name.setPadding(dp(14), 0, 0, 0);
        name.setSingleLine(true);
        name.setEllipsize(android.text.TextUtils.TruncateAt.END);
        row.addView(name, new LinearLayout.LayoutParams(0, -2, 1));
        int n = byApp.get(pkg).size();
        TextView count = text(n + (n == 1 ? " widget  " : " widgets  ") + (expanded ? "\u2193" : "\u2192"), 13, look.subtext);   // Settings' rows: an arrow
        row.addView(count);
        if (!expanded) row.setBackground(hairBelow());
        row.setOnClickListener(v -> {
            open = pkg.equals(open) ? null : pkg;
            fill();
        });
        return row;
    }

    private android.graphics.drawable.Drawable hairBelow() {
        GradientDrawable line = new GradientDrawable();
        line.setColor((look.text & 0x00FFFFFF) | 0x26000000);
        android.graphics.drawable.LayerDrawable l = new android.graphics.drawable.LayerDrawable(new android.graphics.drawable.Drawable[]{line});
        l.setLayerGravity(0, Gravity.BOTTOM | Gravity.FILL_HORIZONTAL);
        l.setLayerHeight(0, Math.max(1, dp(0.7f)));
        return l;
    }

    /** Its size on the page, drawn: the cells it takes, as small squares. */
    private View cells(int w, int h) {
        return new View(c) {
            private final android.graphics.Paint p = new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);

            @Override
            protected void onDraw(android.graphics.Canvas cv) {
                float u = Math.min(dp(7), (getHeight() - dp(6)) / (float) Math.max(1, h)), g = u * 0.3f;
                float tw = w * u, th = h * u, l = (getWidth() - tw) / 2f, t = (getHeight() - th) / 2f + dp(3);
                p.setColor(look.subtext);
                for (int y = 0; y < h; y++)
                    for (int x = 0; x < w; x++)
                        cv.drawRoundRect(l + x * u, t + y * u, l + (x + 1) * u - g, t + (y + 1) * u - g, g, g, p);
            }
        };
    }

    /**
     * What a widget looks like: its preview picture if it has one; else its preview layout (most widgets
     * made for Android 12 and later only have that) or its first layout, drawn live and scaled down to
     * fit; else its icon.
     */
    private View preview(AppWidgetProviderInfo p, int[] cells, int dpi) {
        Drawable d = null;
        try {
            d = p.loadPreviewImage(c, dpi);
        } catch (RuntimeException ignored) {
        }
        if (d == null) {
            int layout = android.os.Build.VERSION.SDK_INT >= 31 && p.previewLayout != 0 ? p.previewLayout : p.initialLayout;
            View live = layout != 0 ? inflate(p, layout) : null;
            if (live != null) return new Scaled(c, live, dp(Math.max(1, cells[0]) * 80), dp(Math.max(1, cells[1]) * 90), dp(10));
            try {
                d = p.loadIcon(c, dpi);
            } catch (RuntimeException ignored) {
            }
        }
        ImageView img = new ImageView(c);
        img.setScaleType(ImageView.ScaleType.FIT_CENTER);
        img.setImageDrawable(d);
        img.setPadding(dp(10), dp(10), dp(10), dp(10));
        return img;
    }

    /** A widget's layout, made from its app's resources as the home screen makes the real one; null if it can't be. */
    private View inflate(AppWidgetProviderInfo p, int layout) {
        try {
            android.widget.RemoteViews rv = new android.widget.RemoteViews(p.provider.getPackageName(), layout);
            android.widget.FrameLayout parent = new android.widget.FrameLayout(c);
            View v = rv.apply(c, parent);
            v.setClickable(false);
            return v;
        } catch (RuntimeException e) {
            return null;
        }
    }

    /** A view laid out at its own size (a widget's, w x h px) and drawn scaled down to fit, centred, inside a margin. */
    private static final class Scaled extends ViewGroup {
        private final View child;
        private final int w, h, margin;

        Scaled(Context c, View child, int w, int h, int margin) {
            super(c);
            this.child = child;
            this.w = w;
            this.h = h;
            this.margin = margin;
            addView(child);
        }

        @Override
        protected void onMeasure(int ws, int hs) {
            child.measure(MeasureSpec.makeMeasureSpec(w, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(h, MeasureSpec.EXACTLY));
            setMeasuredDimension(MeasureSpec.getSize(ws), MeasureSpec.getSize(hs));
        }

        @Override
        protected void onLayout(boolean changed, int l, int t, int r, int b) {
            int bw = r - l, bh = b - t;
            float k = Math.min(1f, Math.min((bw - 2f * margin) / w, (bh - 2f * margin) / h));
            int x = (bw - w) / 2, y = (bh - h) / 2;
            child.layout(x, y, x + w, y + h);
            child.setPivotX(w / 2f);
            child.setPivotY(h / 2f);
            child.setScaleX(k);
            child.setScaleY(k);
        }

        @Override
        public boolean onInterceptTouchEvent(android.view.MotionEvent e) {
            return true;   // a picture: the card takes the tap
        }
    }

    /** The app's widgets side by side, each its preview over a soft card, its name and size below. */
    private View previews(String pkg) {
        HorizontalScrollView h = new HorizontalScrollView(c);
        h.setHorizontalScrollBarEnabled(false);
        LinearLayout row = new LinearLayout(c);
        row.setPadding(0, dp(4), 0, dp(16));
        h.setBackground(hairBelow());
        int dpi = c.getResources().getDisplayMetrics().densityDpi;
        for (AppWidgetProviderInfo p : byApp.get(pkg)) {
            if (!matches(pkg, p) && !matches(pkg, null)) continue;
            LinearLayout card = new LinearLayout(c);
            card.setOrientation(LinearLayout.VERTICAL);
            card.setGravity(Gravity.CENTER_HORIZONTAL);
            int[] s = span.of(p);
            View img = preview(p, s, dpi);
            GradientDrawable bg = new GradientDrawable();
            bg.setColor(look.field);
            bg.setCornerRadius(dp(14));
            img.setBackground(bg);
            img.setClipToOutline(true);
            card.addView(img, new LinearLayout.LayoutParams(dp(150), dp(120)));
            card.addView(cells(s[0], s[1]), new LinearLayout.LayoutParams(dp(150), dp(22)));
            TextView label = text(String.valueOf(p.loadLabel(c.getPackageManager())), 13, look.text);
            label.setGravity(Gravity.CENTER);
            label.setMaxWidth(dp(150));
            label.setPadding(0, dp(2), 0, 0);
            card.addView(label);
            card.setOnClickListener(v -> {
                dialog.dismiss();
                picked.pick(p);
            });
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-2, -2);
            lp.rightMargin = dp(12);
            row.addView(card, lp);
        }
        h.addView(row);
        return h;
    }
}
