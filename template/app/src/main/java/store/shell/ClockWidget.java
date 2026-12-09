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
 * A resizable home-screen clock: the time, with the date under it when there is room
 * (capability: widget), in the app's own font.
 *
 * Android does not let a widget's text use an app's font files (the home screen draws widgets
 * with system fonts only), so the clock is drawn here into a picture and redrawn at each new
 * minute. The minute alarm does not wake the phone: while the screen is off it waits, and fires
 * the moment the screen comes on. Colours, theme and 12/24-hour format come from the page
 * through genie.widget.set(config); the text size follows the widget's size.
 *
 * The layout, its info and the fonts are written by scripts/build.py only for apps that ask for
 * the widget, so they are looked up by name here.
 */
public class ClockWidget extends AppWidgetProvider {
    static final String PREFS = "widget";
    static final String TICK = "store.shell.WIDGET_TICK";

    /** genie.widget: {light:{fg}, dark:{fg}, theme: light|dark|system|schedule, schedule:{dark, light}, h24, date, color}. */
    static final class Api {
        private final Context ctx;

        Api(Context ctx) {
            this.ctx = ctx;
        }

        @JavascriptInterface
        public void set(String json) {
            ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("config", json).apply();
            updateAll(ctx);
        }
    }

    static void updateAll(Context ctx) {
        AppWidgetManager mgr = AppWidgetManager.getInstance(ctx);
        int[] ids;
        try {
            ids = mgr.getAppWidgetIds(new ComponentName(ctx, ClockWidget.class));
        } catch (RuntimeException e) {
            return;
        }
        for (int id : ids) render(ctx, mgr, id);
        if (ids.length > 0) scheduleTick(ctx);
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
    private static void scheduleTick(Context ctx) {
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

    private static int res(Context ctx, String name, String type) {
        return ctx.getResources().getIdentifier(name, type, ctx.getPackageName());
    }

    private static int color(JSONObject theme, String key, String fallback) {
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

    private static Typeface font(Context ctx, String name) {
        int id = res(ctx, name, "font");
        if (id != 0) {
            try {
                return ctx.getResources().getFont(id);
            } catch (RuntimeException ignored) {
            }
        }
        return Typeface.SERIF;
    }

    private static boolean dark(Context ctx, JSONObject cfg) {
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

    static void render(Context ctx, AppWidgetManager mgr, int id) {
        int layout = res(ctx, "widget_clock", "layout"), img = res(ctx, "w_img", "id");
        if (layout == 0 || img == 0) return;

        JSONObject cfg;
        try {
            cfg = new JSONObject(ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("config", "{}"));
        } catch (Exception e) {
            cfg = new JSONObject();
        }
        // Its own colour (cfg.color, e.g. white over a wallpaper), or else the theme's text colour.
        int fg;
        String own = cfg.optString("color", "");
        if (!own.isEmpty()) {
            fg = color(cfg, "color", "#ffffff");
        } else {
            boolean isDark = dark(ctx, cfg);
            fg = isDark ? color(cfg.optJSONObject("dark"), "fg", "#a8a8a8")
                        : color(cfg.optJSONObject("light"), "fg", "#5c5c5c");
        }
        boolean h24 = cfg.optBoolean("h24", DateFormat.is24HourFormat(ctx));
        boolean wantDate = cfg.optBoolean("date", true);

        // ---- the widget's size, in pixels
        float density = ctx.getResources().getDisplayMetrics().density;
        Bundle o = mgr.getAppWidgetOptions(id);
        float wDp = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 180);
        float hDp = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 110);
        if (wDp <= 0) wDp = 180;
        if (hDp <= 0) hDp = 110;
        float scale = Math.min(density, 1400f / Math.max(wDp, hDp));   // keep the picture a sane size
        int W = Math.max(1, Math.round(wDp * scale)), H = Math.max(1, Math.round(hDp * scale));
        float pad = Math.min(12f, Math.min(wDp, hDp) * 0.06f) * scale;
        float innerW = W - 2 * pad, innerH = H - 2 * pad;

        // ---- text
        Calendar now = Calendar.getInstance();
        String time = DateFormat.format(h24 ? "HH:mm" : "h:mm", now).toString();
        String datePattern = DateFormat.getBestDateTimePattern(Locale.getDefault(), "EEEEdMMMM");
        String date = DateFormat.format(datePattern, now).toString();

        // Time's clock screen: Newsreader Light digits (tabular), the date in italics 1/8 of their
        // size with a gap of about 1/9 above it (21px under 168px digits, 18px apart).
        Paint tp = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.SUBPIXEL_TEXT_FLAG);
        tp.setTypeface(font(ctx, "widget_font"));
        tp.setFontFeatureSettings("tnum");
        tp.setLetterSpacing(-0.01f);
        tp.setColor(fg);
        tp.setTextAlign(Paint.Align.CENTER);
        tp.setTextSize(100);
        float timeW = tp.measureText(h24 ? "00:00" : "10:00") / 100f;   // stays put as the minutes change
        android.graphics.Rect r = new android.graphics.Rect();
        tp.getTextBounds("0", 0, 1, r);
        float capH = r.height() / 100f;                                   // height of the digits

        Paint dp = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.SUBPIXEL_TEXT_FLAG);
        dp.setTypeface(font(ctx, res(ctx, "widget_date_font", "font") != 0 ? "widget_date_font" : "widget_font"));
        dp.setTextSkewX(-0.25f);                                          // the browser's italic for a font without one
        dp.setColor(fg);
        dp.setTextAlign(Paint.Align.CENTER);
        dp.setTextSize(100);
        Calendar longest = Calendar.getInstance();
        longest.set(2026, Calendar.SEPTEMBER, 30);                        // a long weekday and month
        float dateW = Math.max(dp.measureText(date), dp.measureText(DateFormat.format(datePattern, longest).toString())) / 100f;
        Paint.FontMetrics fd = dp.getFontMetrics();
        float dateAsc = -fd.ascent / 100f, dateDesc = fd.descent / 100f;

        float timeSize = Math.min(innerW * 0.97f / timeW, innerH / capH);
        float dateSize = 0, gap = 0;
        if (wantDate) {
            // digits + gap + date line = t * (capH + 0.11 + 0.125 * (dateAsc + dateDesc))
            float t = Math.min(innerW * 0.97f / timeW, innerH / (capH + 0.11f + 0.125f * (dateAsc + dateDesc)));
            float d = Math.min(t * 0.125f, innerW * 0.97f / dateW);
            if (d >= 10f * scale) {
                timeSize = t;
                dateSize = d;
                gap = t * 0.11f;
            }
        }

        Bitmap bmp = Bitmap.createBitmap(W, H, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(bmp);
        tp.setTextSize(timeSize);
        float digitsH = capH * timeSize;
        float block = digitsH + (dateSize > 0 ? gap + (dateAsc + dateDesc) * dateSize : 0);
        float top = (H - block) / 2f;
        c.drawText(time, W / 2f, top + digitsH, tp);
        if (dateSize > 0) {
            dp.setTextSize(dateSize);
            c.drawText(date, W / 2f, top + digitsH + gap + dateAsc * dateSize, dp);
        }

        RemoteViews v = new RemoteViews(ctx.getPackageName(), layout);
        v.setImageViewBitmap(img, bmp);
        v.setContentDescription(img, time + (dateSize > 0 ? ", " + date : ""));
        Intent open = ctx.getPackageManager().getLaunchIntentForPackage(ctx.getPackageName());
        if (open != null) {
            v.setOnClickPendingIntent(img, PendingIntent.getActivity(ctx, 0, open,
                    PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        }
        mgr.updateAppWidget(id, v);
    }
}
