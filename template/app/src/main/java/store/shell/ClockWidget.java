package store.shell;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Typeface;
import android.os.Build;
import android.os.Bundle;
import android.text.format.DateFormat;
import android.util.TypedValue;
import android.view.View;
import android.widget.RemoteViews;

import java.util.Calendar;
import java.util.Locale;

import org.json.JSONObject;

/**
 * A resizable home-screen clock: the time, with the date under it when there is room
 * (app.yml: widget: clock). The text is drawn by Android's TextClock, so it keeps time with
 * nothing running in the background. Its colours, theme and 12/24-hour format come from the page
 * through genie.widget(json); the text size follows the widget's size.
 *
 * The layout, its info and the font are written by scripts/build.py only for apps that ask for
 * the widget, so they are looked up by name here.
 */
public class ClockWidget extends AppWidgetProvider {
    static final String PREFS = "widget";
    static final String REFRESH = "store.shell.WIDGET_REFRESH";

    /** Called from the page: {light:{bg,fg}, dark:{bg,fg}, theme: light|dark|system|sleep, bed, wake, h24, date}. */
    static void configure(Context ctx, String json) {
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("config", json).apply();
        updateAll(ctx);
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
    }

    @Override
    public void onUpdate(Context ctx, AppWidgetManager mgr, int[] ids) {
        for (int id : ids) render(ctx, mgr, id);
    }

    @Override
    public void onAppWidgetOptionsChanged(Context ctx, AppWidgetManager mgr, int id, Bundle options) {
        render(ctx, mgr, id);
    }

    @Override
    public void onReceive(Context ctx, Intent intent) {
        if (REFRESH.equals(intent.getAction())) updateAll(ctx);
        else super.onReceive(ctx, intent);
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

    static void render(Context ctx, AppWidgetManager mgr, int id) {
        int layout = res(ctx, "widget_clock", "layout");
        int root = android.R.id.background, timeId = res(ctx, "w_time", "id"), dateId = res(ctx, "w_date", "id");
        if (layout == 0 || timeId == 0 || dateId == 0) return;

        JSONObject cfg;
        try {
            cfg = new JSONObject(ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("config", "{}"));
        } catch (Exception e) {
            cfg = new JSONObject();
        }
        JSONObject light = cfg.optJSONObject("light"), dark = cfg.optJSONObject("dark");
        int lightBg = color(light, "bg", "#ffffff"), lightFg = color(light, "fg", "#5c5c5c");
        int darkBg = color(dark, "bg", "#000000"), darkFg = color(dark, "fg", "#a8a8a8");
        String theme = cfg.optString("theme", "system");
        boolean h24 = cfg.optBoolean("h24", DateFormat.is24HourFormat(ctx));
        boolean wantDate = cfg.optBoolean("date", true);

        RemoteViews v = new RemoteViews(ctx.getPackageName(), layout);

        // ---- colours
        if ("system".equals(theme) && Build.VERSION.SDK_INT >= 31) {
            v.setColorInt(timeId, "setTextColor", lightFg, darkFg);
            v.setColorInt(dateId, "setTextColor", lightFg, darkFg);
        } else {
            boolean isDark;
            if ("dark".equals(theme)) isDark = true;
            else if ("light".equals(theme)) isDark = false;
            else if ("sleep".equals(theme)) isDark = inSleep(cfg, ctx);
            else isDark = (ctx.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK)
                    == Configuration.UI_MODE_NIGHT_YES;
            v.setTextColor(timeId, isDark ? darkFg : lightFg);
            v.setTextColor(dateId, isDark ? darkFg : lightFg);
        }

        // ---- format
        String timeFormat = h24 ? "HH:mm" : "h:mm";
        v.setCharSequence(timeId, "setFormat12Hour", timeFormat);
        v.setCharSequence(timeId, "setFormat24Hour", timeFormat);
        String datePattern = DateFormat.getBestDateTimePattern(Locale.getDefault(), "EEEEdMMMM");
        v.setCharSequence(dateId, "setFormat12Hour", datePattern);
        v.setCharSequence(dateId, "setFormat24Hour", datePattern);

        // ---- size: the time as large as the widget allows; the date only when there is room
        Bundle o = mgr.getAppWidgetOptions(id);
        float w = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 180);
        float h = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 110);
        if (w <= 0) w = 180;
        if (h <= 0) h = 110;
        float pad = Math.min(16f, Math.min(w, h) * 0.08f);
        float innerW = w - 2 * pad, innerH = h - 2 * pad;

        // Proportions of Time's clock screen: the date is 1/8 of the time's size, with a gap of
        // about 1/9 of it above (21px italic under 168px digits, 18px apart).
        Paint p = new Paint();
        p.setTypeface(font(ctx, "widget_font"));
        p.setFontFeatureSettings("tnum");
        p.setLetterSpacing(-0.01f);
        p.setTextSize(100);
        float timeW = p.measureText(h24 ? "00:00" : "10:00") / 100f;      // width per text-size unit
        Paint.FontMetrics fm = p.getFontMetrics();
        float lineH = (fm.descent - fm.ascent) / 100f;
        Paint pd = new Paint();
        pd.setTypeface(font(ctx, res(ctx, "widget_date_font", "font") != 0 ? "widget_date_font" : "widget_font"));
        pd.setTextSize(100);
        pd.setTextSkewX(-0.25f);
        Calendar longest = Calendar.getInstance();
        longest.set(2026, Calendar.SEPTEMBER, 30);                          // a long weekday and month
        float dateW = pd.measureText(DateFormat.format(datePattern, longest).toString()) / 100f;
        Paint.FontMetrics fd = pd.getFontMetrics();
        float dateLineH = (fd.descent - fd.ascent) / 100f;

        float timeSize = Math.min(innerW * 0.96f / timeW, innerH / lineH);
        float dateSize = 0, gap = 0;
        if (wantDate) {
            // time + gap + date = t * (lineH + 0.11 + 0.125 * dateLineH)
            float t = Math.min(innerW * 0.96f / timeW, innerH / (lineH + 0.11f + 0.125f * dateLineH));
            float d = Math.min(t * 0.125f, innerW * 0.96f / dateW);
            if (d >= 10f) {
                timeSize = t;
                dateSize = d;
                gap = t * 0.11f;
            }
        }
        v.setTextViewTextSize(timeId, TypedValue.COMPLEX_UNIT_DIP, Math.max(10f, timeSize));
        if (dateSize > 0) {
            v.setViewVisibility(dateId, View.VISIBLE);
            v.setTextViewTextSize(dateId, TypedValue.COMPLEX_UNIT_DIP, dateSize);
            v.setViewPadding(dateId, 0, dp(ctx, gap), 0, 0);
        } else {
            v.setViewVisibility(dateId, View.GONE);
        }
        v.setViewPadding(root, dp(ctx, pad), dp(ctx, pad), dp(ctx, pad), dp(ctx, pad));

        // ---- tap: open the app
        Intent open = ctx.getPackageManager().getLaunchIntentForPackage(ctx.getPackageName());
        if (open != null) {
            v.setOnClickPendingIntent(root, PendingIntent.getActivity(ctx, 0, open,
                    PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        }
        mgr.updateAppWidget(id, v);

        if ("sleep".equals(theme)) scheduleSwitch(ctx, cfg);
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

    private static int dp(Context ctx, float v) {
        return Math.round(v * ctx.getResources().getDisplayMetrics().density);
    }

    private static boolean inSleep(JSONObject cfg, Context ctx) {
        Calendar c = Calendar.getInstance();
        int t = c.get(Calendar.HOUR_OF_DAY) * 60 + c.get(Calendar.MINUTE);
        int b = minutes(cfg.optString("bed", "23:00"), 23 * 60), w = minutes(cfg.optString("wake", "07:00"), 7 * 60);
        return b < w ? t >= b && t < w : t >= b || t < w;
    }

    /** "By sleep schedule": wake the widget (not the phone) at the next bedtime or wake-up to switch colours. */
    private static void scheduleSwitch(Context ctx, JSONObject cfg) {
        int b = minutes(cfg.optString("bed", "23:00"), 23 * 60), w = minutes(cfg.optString("wake", "07:00"), 7 * 60);
        Calendar now = Calendar.getInstance();
        long next = Long.MAX_VALUE;
        for (int m : new int[]{b, w}) {
            Calendar c = (Calendar) now.clone();
            c.set(Calendar.HOUR_OF_DAY, m / 60);
            c.set(Calendar.MINUTE, m % 60);
            c.set(Calendar.SECOND, 5);
            c.set(Calendar.MILLISECOND, 0);
            if (!c.after(now)) c.add(Calendar.DAY_OF_MONTH, 1);
            next = Math.min(next, c.getTimeInMillis());
        }
        AlarmManager am = ctx.getSystemService(AlarmManager.class);
        Intent i = new Intent(ctx, ClockWidget.class).setAction(REFRESH);
        PendingIntent pi = PendingIntent.getBroadcast(ctx, 7, i,
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        if (am != null) am.set(AlarmManager.RTC, next, pi);
    }
}
