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

    void show() {
        dialog = new Dialog(c, android.R.style.Theme_DeviceDefault_NoActionBar);
        LinearLayout root = new LinearLayout(c);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(look.panelSolid);
        root.setPadding(dp(20), dp(16), dp(20), 0);

        LinearLayout head = new LinearLayout(c);
        head.setGravity(Gravity.CENTER_VERTICAL);
        TextView back = text("‹ Widgets", 20, look.text);
        back.setMinHeight(dp(48));
        back.setGravity(Gravity.CENTER_VERTICAL);
        back.setOnClickListener(v -> dialog.dismiss());
        head.addView(back);
        root.addView(head);

        EditText search = new EditText(c);
        search.setHint("Search");
        search.setSingleLine(true);
        search.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        search.setTextSize(18);
        search.setTypeface(Look.serif(c, false));
        search.setTextColor(look.text);
        search.setHintTextColor(look.subtext);
        search.setBackground(null);
        search.setPadding(0, dp(8), 0, dp(8));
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
        hair.setBackgroundColor((look.text & 0x00FFFFFF) | 0x40000000);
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
            TextView none = text("No widgets match", 15, look.subtext);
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
        row.setMinimumHeight(dp(56));
        ImageView icon = new ImageView(c);
        icon.setImageDrawable(appIcons.get(pkg));
        row.addView(icon, new LinearLayout.LayoutParams(dp(36), dp(36)));
        TextView name = text(names.get(pkg), 16, look.text);
        name.setPadding(dp(14), 0, 0, 0);
        row.addView(name, new LinearLayout.LayoutParams(0, -2, 1));
        int n = byApp.get(pkg).size();
        TextView count = text(n + (n == 1 ? " widget " : " widgets ") + (expanded ? "˄" : "˅"), 13, look.subtext);
        row.addView(count);
        row.setOnClickListener(v -> {
            open = pkg.equals(open) ? null : pkg;
            fill();
        });
        return row;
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

    /** The app's widgets side by side, each its preview over a soft card, its name and size below. */
    private View previews(String pkg) {
        HorizontalScrollView h = new HorizontalScrollView(c);
        h.setHorizontalScrollBarEnabled(false);
        LinearLayout row = new LinearLayout(c);
        row.setPadding(0, dp(4), 0, dp(16));
        int dpi = c.getResources().getDisplayMetrics().densityDpi;
        for (AppWidgetProviderInfo p : byApp.get(pkg)) {
            if (!matches(pkg, p) && !matches(pkg, null)) continue;
            LinearLayout card = new LinearLayout(c);
            card.setOrientation(LinearLayout.VERTICAL);
            card.setGravity(Gravity.CENTER_HORIZONTAL);
            ImageView img = new ImageView(c);
            img.setScaleType(ImageView.ScaleType.FIT_CENTER);
            Drawable d = null;
            try {
                d = p.loadPreviewImage(c, dpi);
                if (d == null) d = p.loadIcon(c, dpi);
            } catch (RuntimeException ignored) {
            }
            img.setImageDrawable(d);
            img.setPadding(dp(10), dp(10), dp(10), dp(10));
            GradientDrawable bg = new GradientDrawable();
            bg.setColor(look.field);
            bg.setCornerRadius(dp(14));
            img.setBackground(bg);
            card.addView(img, new LinearLayout.LayoutParams(dp(150), dp(120)));
            int[] s = span.of(p);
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
