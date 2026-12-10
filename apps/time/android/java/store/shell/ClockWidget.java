package store.shell;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Typeface;
import android.os.Build;
import android.os.Bundle;
import android.text.format.DateFormat;
import android.webkit.JavascriptInterface;
import android.widget.RemoteViews;

import java.util.Calendar;
import java.util.Locale;

import org.json.JSONObject;

/**
 * Time's resizable home-screen clock: the time, with the date under it when there is room, in the
 * app's own font (res/font/widget_font.ttf and widget_date_font.ttf in apps/time/android/).
 *
 * Android does not let a widget's text use an app's font files (the home screen draws widgets
 * with system fonts only), so the clock is drawn here into a picture and redrawn at each new
 * minute. The minute alarm does not wake the phone: while the screen is off it waits, and fires
 * the moment the screen comes on. Colours, theme and 12/24-hour format come from the page
 * through window.__timeWidget.set(config) (AppNative); the text size follows the widget's size.
 *
 * Its layout, info and fonts are Time's own resources (apps/time/android/res), looked up by name here.
 */
public class ClockWidget extends AppWidgetProvider {
    static final String PREFS = "widget";
    static final String TICK = "store.shell.WIDGET_TICK";

    /** __timeWidget.set: {light:{fg}, dark:{fg}, theme: light|dark|system|schedule, schedule:{dark, light}, h24, date,
     *  size (0.3..1 of the widget), vpos (0 top..1 bottom), color, shadowColor, invert (text in the theme's bg, shadow in its fg), shadow and lineShadow (0..1), align (left|center|right),
     *  next: [{at, text}], open (e.g. "#alarm")}. */
    static final class Api {
        private final Context ctx;

        Api(Context ctx) {
            this.ctx = ctx;
        }

        /** The size of the placed widget in dp, JSON {w, h} (the last one drawn), or "" if none is placed. */
        @JavascriptInterface
        public String placed() {
            android.content.SharedPreferences p = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            int w = p.getInt("w", 0), h = p.getInt("h", 0);
            return w > 0 && h > 0 ? "{\"w\":" + w + ",\"h\":" + h + "}" : "";
        }

        /** The same for the analog clock (AnalogWidget). */
        @JavascriptInterface
        public String placedAnalog() {
            android.content.SharedPreferences p = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            int w = p.getInt("aw", 0), h = p.getInt("ah", 0);
            return w > 0 && h > 0 ? "{\"w\":" + w + ",\"h\":" + h + "}" : "";
        }

        @JavascriptInterface
        public void set(String json) {
            ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("config", json).apply();
            updateAll(ctx);
        }
    }

    /** Redraws every clock on the home screen, digital and analog; both share the minute tick. */
    static void updateAll(Context ctx) {
        AppWidgetManager mgr = AppWidgetManager.getInstance(ctx);
        int[] ids = ids(ctx, mgr, ClockWidget.class), analog = ids(ctx, mgr, AnalogWidget.class);
        for (int id : ids) render(ctx, mgr, id);
        for (int id : analog) AnalogWidget.render(ctx, mgr, id);
        if (ids.length + analog.length > 0) scheduleTick(ctx);
    }

    static int[] ids(Context ctx, AppWidgetManager mgr, Class<?> kind) {
        try {
            return mgr.getAppWidgetIds(new ComponentName(ctx, kind));
        } catch (RuntimeException e) {
            return new int[0];
        }
    }

    /** The page's config (genie.widget.set), or empty. */
    static JSONObject config(Context ctx) {
        try {
            return new JSONObject(ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("config", "{}"));
        } catch (Exception e) {
            return new JSONObject();
        }
    }

    @Override
    public void onUpdate(Context ctx, AppWidgetManager mgr, int[] ids) {
        for (int id : ids) render(ctx, mgr, id);
        scheduleTick(ctx);
    }

    @Override
    public void onAppWidgetOptionsChanged(Context ctx, AppWidgetManager mgr, int id, Bundle options) {
        render(ctx, mgr, id);
    }

    @Override
    public void onDisabled(Context ctx) {   // the last clock was removed from the home screen
        stopTickIfNone(ctx);
    }

    /** Stops the minute tick once neither kind of clock is on the home screen. */
    static void stopTickIfNone(Context ctx) {
        AppWidgetManager mgr = AppWidgetManager.getInstance(ctx);
        if (ids(ctx, mgr, ClockWidget.class).length + ids(ctx, mgr, AnalogWidget.class).length > 0) return;
        AlarmManager am = ctx.getSystemService(AlarmManager.class);
        if (am != null) am.cancel(tickIntent(ctx));
    }

    @Override
    public void onReceive(Context ctx, Intent intent) {
        String a = intent.getAction();
        if (TICK.equals(a) || Intent.ACTION_TIME_CHANGED.equals(a) || Intent.ACTION_TIMEZONE_CHANGED.equals(a)
                || Intent.ACTION_LOCALE_CHANGED.equals(a) || Intent.ACTION_BOOT_COMPLETED.equals(a)
                || Intent.ACTION_MY_PACKAGE_REPLACED.equals(a)) {
            updateAll(ctx);
        } else {
            super.onReceive(ctx, intent);
        }
    }

    private static PendingIntent tickIntent(Context ctx) {
        Intent i = new Intent(ctx, ClockWidget.class).setAction(TICK);
        return PendingIntent.getBroadcast(ctx, 7, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    /** The next minute boundary, without waking the phone (RTC, not RTC_WAKEUP). */
    static void scheduleTick(Context ctx) {
        AlarmManager am = ctx.getSystemService(AlarmManager.class);
        if (am == null) return;
        long now = System.currentTimeMillis();
        long next = (now / 60000 + 1) * 60000 + 200;
        PendingIntent pi = tickIntent(ctx);
        try {
            if (Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms()) am.setExact(AlarmManager.RTC, next, pi);
            else am.setWindow(AlarmManager.RTC, next, 10_000, pi);
        } catch (SecurityException e) {
            am.setWindow(AlarmManager.RTC, next, 10_000, pi);
        }
    }

    static int res(Context ctx, String name, String type) {
        return ctx.getResources().getIdentifier(name, type, ctx.getPackageName());
    }

    static int color(JSONObject theme, String key, String fallback) {
        try {
            return Color.parseColor(theme != null ? theme.optString(key, fallback) : fallback);
        } catch (IllegalArgumentException e) {
            return Color.parseColor(fallback);
        }
    }

    private static int minutes(String hhmm, int fallback) {
        try {
            String[] p = hhmm.split(":");
            return Integer.parseInt(p[0]) * 60 + Integer.parseInt(p[1]);
        } catch (RuntimeException e) {
            return fallback;
        }
    }

    static Typeface font(Context ctx, String name) {
        int id = res(ctx, name, "font");
        if (id != 0) {
            try {
                return ctx.getResources().getFont(id);
            } catch (RuntimeException ignored) {
            }
        }
        return Typeface.SERIF;
    }

    static boolean dark(Context ctx, JSONObject cfg) {
        String theme = cfg.optString("theme", "system");
        if ("dark".equals(theme)) return true;
        if ("light".equals(theme)) return false;
        JSONObject schedule = cfg.optJSONObject("schedule");
        if ("schedule".equals(theme) && schedule != null) {   // dark from schedule.dark until schedule.light, e.g. 23:00 to 07:00
            Calendar c = Calendar.getInstance();
            int t = c.get(Calendar.HOUR_OF_DAY) * 60 + c.get(Calendar.MINUTE);
            int d = minutes(schedule.optString("dark", "23:00"), 23 * 60), l = minutes(schedule.optString("light", "07:00"), 7 * 60);
            return d < l ? t >= d && t < l : t >= d || t < l;
        }
        return (ctx.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK)
                == Configuration.UI_MODE_NIGHT_YES;
    }

    /** A line under the time: its text (and the widest it can get, so the size stays put), size relative to the digits. */
    private static final class Line {
        final String text, widest;
        final float rel, gap;   // size and the gap above it, both relative to the time's size
        final int alpha;
        final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.SUBPIXEL_TEXT_FLAG);
        float width, asc, desc, size;

        Line(String text, String widest, float rel, int alpha, float gap) {
            this.text = text;
            this.widest = widest.length() > text.length() ? widest : text;
            this.rel = rel;
            this.alpha = alpha;
            this.gap = gap;
        }
    }

    /** cfg.next: [{at (epoch ms), text}] from the page, e.g. the next alarms; the text of the first still to come. */
    private static String nextLine(org.json.JSONArray next, long now) {
        if (next == null) return null;
        for (int i = 0; i < next.length(); i++) {
            JSONObject n = next.optJSONObject(i);
            if (n != null && n.optLong("at") > now && !n.optString("text").isEmpty()) return n.optString("text");
        }
        return null;
    }

    static void render(Context ctx, AppWidgetManager mgr, int id) {
        int layout = res(ctx, "widget_clock", "layout"), img = res(ctx, "w_img", "id");
        if (layout == 0 || img == 0) return;

        JSONObject cfg = config(ctx);
        // Its own colour (cfg.color, with cfg.shadowColor for the shadow), or the theme's: its text colour,
        // or with cfg.invert its background colour, with the shadow in its text colour.
        int fg;
        Integer shadowColor = null;
        String own = cfg.optString("color", "");
        JSONObject theme = cfg.optJSONObject(dark(ctx, cfg) ? "dark" : "light");
        if (!own.isEmpty()) {
            fg = color(cfg, "color", "#ffffff");
            if (!cfg.optString("shadowColor", "").isEmpty()) shadowColor = color(cfg, "shadowColor", "#000000");
        } else if (cfg.optBoolean("invert")) {
            fg = color(theme, "bg", "#ffffff");
            shadowColor = color(theme, "fg", "#5c5c5c");
        } else {
            fg = color(theme, "fg", "#5c5c5c");
        }
        boolean h24 = cfg.optBoolean("h24", DateFormat.is24HourFormat(ctx));
        // two shadows, 0..1 each: behind the time, and behind the lines under it (size and darkness both grow)
        float shadow = (float) Math.max(0, Math.min(1, cfg.optDouble("shadow", 0)));
        float lineShadow = (float) Math.max(0, Math.min(1, cfg.optDouble("lineShadow", shadow)));
        String align = cfg.optString("align", "center");

        // ---- the widget's size, in pixels
        float density = ctx.getResources().getDisplayMetrics().density;
        Bundle o = mgr.getAppWidgetOptions(id);
        float wDp = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 180);
        float hDp = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 110);
        if (wDp <= 0) wDp = 180;
        if (hDp <= 0) hDp = 110;
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putInt("w", Math.round(wDp)).putInt("h", Math.round(hDp)).apply();
        float scale = Math.min(density, 1400f / Math.max(wDp, hDp));   // keep the picture a sane size
        int W = Math.max(1, Math.round(wDp * scale)), H = Math.max(1, Math.round(hDp * scale));
        float pad = Math.min(12f, Math.min(wDp, hDp) * 0.06f) * scale;
        float innerW = W - 2 * pad, innerH = H - 2 * pad;
        Paint.Align pa = "left".equals(align) ? Paint.Align.LEFT : "right".equals(align) ? Paint.Align.RIGHT : Paint.Align.CENTER;
        float x = pa == Paint.Align.LEFT ? pad : pa == Paint.Align.RIGHT ? W - pad : W / 2f;

        // ---- text
        Calendar now = Calendar.getInstance();
        String time = DateFormat.format(h24 ? "HH:mm" : "h:mm", now).toString();
        String datePattern = DateFormat.getBestDateTimePattern(Locale.getDefault(), "EEEEdMMMM");
        String date = DateFormat.format(datePattern, now).toString();
        String next = nextLine(cfg.optJSONArray("next"), System.currentTimeMillis());

        // Time's clock screen as it looked on a phone: Newsreader Light digits (tabular), the date in
        // italics about a fifth of their size, well below them (21px, 50px under 111px digits), the next
        // alarm under it, a little smaller and softer.
        Paint tp = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.SUBPIXEL_TEXT_FLAG);
        tp.setTypeface(font(ctx, "widget_font"));
        tp.setFontFeatureSettings("tnum");
        tp.setLetterSpacing(-0.01f);
        tp.setColor(fg);
        tp.setTextAlign(pa);
        tp.setTextSize(100);
        float timeW = tp.measureText(h24 ? "00:00" : "10:00") / 100f;   // stays put as the minutes change
        android.graphics.Rect r = new android.graphics.Rect();
        tp.getTextBounds("0", 0, 1, r);
        float capH = r.height() / 100f;                                   // height of the digits

        boolean italic = res(ctx, "widget_date_font", "font") != 0;       // a real italic, else slanted
        Calendar longest = Calendar.getInstance();
        longest.set(2026, Calendar.SEPTEMBER, 30);                        // a long weekday and month
        java.util.List<Line> lines = new java.util.ArrayList<>();
        if (cfg.optBoolean("date", true))
            lines.add(new Line(date, DateFormat.format(datePattern, longest).toString(), 0.19f, 255, 0.42f));
        if (next != null) lines.add(new Line(next, next, 0.14f, 200, 0.07f));
        for (Line l : lines) {
            l.paint.setTypeface(font(ctx, italic ? "widget_date_font" : "widget_font"));
            if (!italic) l.paint.setTextSkewX(-0.25f);
            l.paint.setColor((fg & 0x00ffffff) | (l.alpha << 24));
            l.paint.setTextAlign(pa);
            l.paint.setTextSize(100);
            l.width = Math.max(l.paint.measureText(l.text), l.paint.measureText(l.widest)) / 100f;
            Paint.FontMetrics f = l.paint.getFontMetrics();
            l.asc = -f.ascent / 100f;
            l.desc = f.descent / 100f;
        }

        // The biggest time that fits with its lines; a line that would be too small to read is left out.
        float timeSize;
        while (true) {
            float h = capH, t;
            for (Line l : lines) h += l.gap + l.rel * (l.asc + l.desc);
            t = Math.min(innerW * 0.97f / timeW, innerH / h);
            boolean ok = true;
            for (Line l : lines) {
                l.size = Math.min(t * l.rel, innerW * 0.97f / l.width);
                if (l.size < 10f * scale) ok = false;
            }
            if (ok || lines.isEmpty()) { timeSize = t; break; }
            lines.remove(lines.size() - 1);
        }
        // cfg.size (0.3..1): the clock smaller than the widget, with room around it
        float size = (float) Math.max(0.3, Math.min(1, cfg.optDouble("size", 1)));
        timeSize *= size;
        for (Line l : lines) l.size *= size;

        // A drop shadow (0..1) keeps the clock readable over a busy wallpaper: dark under light text, light under dark.
        int base = shadowColor != null ? shadowColor & 0xffffff : Color.luminance(fg) > 0.5f ? 0x000000 : 0xffffff;
        if (shadow > 0) {
            int sc = ((int) (255 * (0.25f + 0.6f * shadow)) << 24) | base;
            tp.setShadowLayer(timeSize * (0.02f + 0.06f * shadow), 0, timeSize * 0.012f, sc);
        }
        if (lineShadow > 0) {   // the small lines get lost first: their shadow can be much wider and darker
            int lc = ((int) (255 * Math.min(1f, 0.35f + 0.65f * lineShadow)) << 24) | base;
            for (Line l : lines) l.paint.setShadowLayer(Math.max(2f * scale, l.size * (0.2f + 0.8f * lineShadow)), 0, l.size * 0.06f, lc);
        }

        Bitmap bmp = Bitmap.createBitmap(W, H, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(bmp);
        tp.setTextSize(timeSize);
        float digitsH = capH * timeSize, block = digitsH;
        for (Line l : lines) block += l.gap * timeSize + (l.asc + l.desc) * l.size;
        // cfg.vpos (0 top .. 1 bottom): where the clock sits when it doesn't fill the widget's height
        float vpos = (float) Math.max(0, Math.min(1, cfg.optDouble("vpos", 0.5)));
        float y = pad + (innerH - block) * vpos + digitsH;
        c.drawText(time, x, y, tp);
        for (Line l : lines) {
            l.paint.setTextSize(l.size);
            float top = y + l.gap * timeSize;
            c.drawText(l.text, x, top + l.asc * l.size, l.paint);
            if (lineShadow > 0.6f) c.drawText(l.text, x, top + l.asc * l.size, l.paint);   // twice: a denser shadow
            y = top + (l.asc + l.desc) * l.size;
        }

        RemoteViews v = new RemoteViews(ctx.getPackageName(), layout);
        v.setImageViewBitmap(img, bmp);
        StringBuilder said = new StringBuilder(time);
        for (Line l : lines) said.append(", ").append(l.text);
        v.setContentDescription(img, said);
        // Tapping opens the app, at cfg.open (e.g. "#alarm") if given: MainActivity hands it to the page.
        Intent open = ctx.getPackageManager().getLaunchIntentForPackage(ctx.getPackageName());
        if (open != null) {
            String at = cfg.optString("open", "");
            if (!at.isEmpty()) open.putExtra(MainActivity.EXTRA_HASH, at)
                    .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            v.setOnClickPendingIntent(img, PendingIntent.getActivity(ctx, 0, open,
                    PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        }
        mgr.updateAppWidget(id, v);
    }
}
