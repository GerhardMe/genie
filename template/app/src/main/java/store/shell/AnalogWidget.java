package store.shell;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.Rect;
import android.os.Bundle;
import android.text.format.DateFormat;
import android.widget.RemoteViews;

import java.util.Calendar;
import java.util.Locale;

import org.json.JSONObject;

/**
 * The analog home-screen clock (capability: widget), a sibling of ClockWidget, in the style of Time's
 * sleep dial: small dots (a star at twelve) or numerals, a hairline rim if asked for, two fine hands
 * ending in pointed blades, the date small inside the face if asked for.
 * Drawn into a picture like the digital clock, and redrawn by ClockWidget's minute tick, which
 * updates both kinds (ClockWidget.updateAll).
 *
 * Its settings are the `analog` part of genie.widget.set(config): {size (0.3..1 of the widget),
 * vpos (0 top..1 bottom), align (left|center|right), color, shadowColor, shadow (0..1),
 * marks (dots|numerals|none), ring, date, open}. Without its own color it takes the theme's text colour.
 * The page (apps/time/web/app.js, paintAnalog) draws the same clock as a preview: keep them in step.
 */
public class AnalogWidget extends AppWidgetProvider {

    @Override
    public void onUpdate(Context ctx, AppWidgetManager mgr, int[] ids) {
        for (int id : ids) render(ctx, mgr, id);
        ClockWidget.scheduleTick(ctx);
    }

    @Override
    public void onAppWidgetOptionsChanged(Context ctx, AppWidgetManager mgr, int id, Bundle options) {
        render(ctx, mgr, id);
    }

    @Override
    public void onDisabled(Context ctx) {
        ClockWidget.stopTickIfNone(ctx);
    }

    /** A hand: a fine line from the middle to len, then a slim pointed blade on past it (turn 0..1 from twelve). */
    private static void hand(Canvas c, Paint fill, float cx, float cy, float R, double turn, float len, float width) {
        float ux = (float) Math.sin(turn * 2 * Math.PI), uy = (float) -Math.cos(turn * 2 * Math.PI);
        Paint line = new Paint(fill);
        line.setStyle(Paint.Style.STROKE);
        line.setStrokeCap(Paint.Cap.ROUND);
        line.setStrokeWidth(width);
        c.drawLine(cx, cy, cx + ux * len, cy + uy * len, line);
        float w = R * 0.028f;
        Path blade = new Path();
        blade.moveTo(cx + ux * (len - R * 0.01f), cy + uy * (len - R * 0.01f));
        blade.lineTo(cx + ux * (len + R * 0.04f) - uy * w, cy + uy * (len + R * 0.04f) + ux * w);
        blade.lineTo(cx + ux * (len + R * 0.13f), cy + uy * (len + R * 0.13f));
        blade.lineTo(cx + ux * (len + R * 0.04f) + uy * w, cy + uy * (len + R * 0.04f) - ux * w);
        blade.close();
        c.drawPath(blade, fill);
    }

    static void render(Context ctx, AppWidgetManager mgr, int id) {
        int layout = ClockWidget.res(ctx, "widget_analog", "layout"), img = ClockWidget.res(ctx, "w_img", "id");
        if (layout == 0 || img == 0) return;
        JSONObject cfg = ClockWidget.config(ctx);
        JSONObject a = cfg.optJSONObject("analog");
        if (a == null) a = new JSONObject();

        // colours: its own, or the theme's text colour
        int fg;
        Integer shadowColor = null;
        if (!a.optString("color", "").isEmpty()) {
            fg = ClockWidget.color(a, "color", "#ffffff");
            if (!a.optString("shadowColor", "").isEmpty()) shadowColor = ClockWidget.color(a, "shadowColor", "#000000");
        } else {
            fg = ClockWidget.color(cfg.optJSONObject(ClockWidget.dark(ctx, cfg) ? "dark" : "light"), "fg", "#5c5c5c");
        }
        float shadow = (float) Math.max(0, Math.min(1, a.optDouble("shadow", 0)));
        String marks = a.optString("marks", "dots"), align = a.optString("align", "center");

        // ---- the widget's size, in pixels
        float density = ctx.getResources().getDisplayMetrics().density;
        Bundle o = mgr.getAppWidgetOptions(id);
        float wDp = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 110);
        float hDp = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 110);
        if (wDp <= 0) wDp = 110;
        if (hDp <= 0) hDp = 110;
        ctx.getSharedPreferences(ClockWidget.PREFS, Context.MODE_PRIVATE).edit()
                .putInt("aw", Math.round(wDp)).putInt("ah", Math.round(hDp)).apply();
        float scale = Math.min(density, 1400f / Math.max(wDp, hDp));
        int W = Math.max(1, Math.round(wDp * scale)), H = Math.max(1, Math.round(hDp * scale));
        float pad = Math.min(12f, Math.min(wDp, hDp) * 0.06f) * scale;
        float innerW = W - 2 * pad, innerH = H - 2 * pad;

        // ---- the face: the biggest circle that fits, times size, placed by align and vpos
        float size = (float) Math.max(0.3, Math.min(1, a.optDouble("size", 1)));
        float side = Math.min(innerW, innerH) * size, R = side / 2;
        float vpos = (float) Math.max(0, Math.min(1, a.optDouble("vpos", 0.5)));
        float cx = "left".equals(align) ? pad + R : "right".equals(align) ? W - pad - R : W / 2f;
        float cy = pad + (innerH - side) * vpos + R;

        int base = shadowColor != null ? shadowColor & 0xffffff : Color.luminance(fg) > 0.5f ? 0x000000 : 0xffffff;
        int sc = ((int) (255 * (0.25f + 0.6f * shadow)) << 24) | base;
        float blur = R * (0.02f + 0.07f * shadow), dy = R * 0.015f;

        Bitmap bmp = Bitmap.createBitmap(W, H, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(bmp);
        Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG);
        fill.setColor(fg);
        if (shadow > 0) fill.setShadowLayer(blur, 0, dy, sc);

        // As the sleep dial: a hairline rim, the hours as small dots outside it (a little larger at the
        // quarters, a four-pointed star at twelve), two fine hands from the middle, each ending in a pointed blade.
        final float RIM = 0.72f, MARK = 0.88f;
        if (a.optBoolean("ring")) {
            Paint ring = new Paint(Paint.ANTI_ALIAS_FLAG);
            ring.setStyle(Paint.Style.STROKE);
            ring.setStrokeWidth(Math.max(1f, R * 0.012f));
            ring.setColor((fg & 0x00ffffff) | (170 << 24));
            if (shadow > 0) ring.setShadowLayer(blur, 0, dy, sc);
            c.drawCircle(cx, cy, R * RIM, ring);
        }

        boolean numerals = "numerals".equals(marks);
        Paint num = null;
        if (numerals) {
            num = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.SUBPIXEL_TEXT_FLAG);
            num.setTypeface(ClockWidget.font(ctx, "widget_font"));
            num.setColor(fg);
            num.setTextAlign(Paint.Align.CENTER);
            num.setTextSize(R * 0.22f);
            if (shadow > 0) num.setShadowLayer(blur, 0, dy, sc);
        }
        if (!"none".equals(marks)) {
            Rect b = new Rect();
            for (int h = 0; h < 12; h++) {
                double ang = Math.PI * 2 * h / 12;
                float x = cx + (float) Math.sin(ang) * R * MARK, y = cy - (float) Math.cos(ang) * R * MARK;
                if (numerals && h % 3 == 0) {
                    String t = String.valueOf(h == 0 ? 12 : h);
                    num.getTextBounds(t, 0, t.length(), b);
                    c.drawText(t, x, y - b.exactCenterY(), num);
                } else if (h == 0) {
                    float r = R * 0.07f, q = r * 0.26f;
                    Path star = new Path();
                    star.moveTo(x, y - r);
                    star.lineTo(x + q, y - q); star.lineTo(x + r, y); star.lineTo(x + q, y + q); star.lineTo(x, y + r);
                    star.lineTo(x - q, y + q); star.lineTo(x - r, y); star.lineTo(x - q, y - q);
                    star.close();
                    c.drawPath(star, fill);
                } else {
                    c.drawCircle(x, y, R * (h % 3 != 0 ? 0.016f : 0.03f), fill);
                }
            }
        }

        // the date, small and italic, above six
        Calendar now = Calendar.getInstance();
        String date = null;
        if (a.optBoolean("date")) {
            boolean italic = ClockWidget.res(ctx, "widget_date_font", "font") != 0;
            Paint dp = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.SUBPIXEL_TEXT_FLAG);
            dp.setTypeface(ClockWidget.font(ctx, italic ? "widget_date_font" : "widget_font"));
            if (!italic) dp.setTextSkewX(-0.25f);
            dp.setColor((fg & 0x00ffffff) | (210 << 24));
            dp.setTextAlign(Paint.Align.CENTER);
            dp.setTextSize(R * 0.13f);
            if (shadow > 0) dp.setShadowLayer(Math.max(2f, R * (0.03f + 0.08f * shadow)), 0, dy, sc);
            date = DateFormat.format(DateFormat.getBestDateTimePattern(Locale.getDefault(), "EEEd"), now).toString();
            c.drawText(date, cx, cy + R * 0.4f, dp);
        }

        // the hands: the hour hand moves on with the minutes, the minute hand once a minute
        int mm = now.get(Calendar.MINUTE);
        hand(c, fill, cx, cy, R, (now.get(Calendar.HOUR) + mm / 60.0) / 12, R * 0.42f, Math.max(1.2f, R * 0.02f));
        hand(c, fill, cx, cy, R, mm / 60.0, R * RIM, Math.max(1f, R * 0.014f));
        c.drawCircle(cx, cy, Math.max(1.5f, R * 0.025f), fill);

        RemoteViews v = new RemoteViews(ctx.getPackageName(), layout);
        v.setImageViewBitmap(img, bmp);
        String said = DateFormat.format(DateFormat.is24HourFormat(ctx) ? "HH:mm" : "h:mm a", now).toString();
        v.setContentDescription(img, date != null ? said + ", " + date : said);
        Intent open = ctx.getPackageManager().getLaunchIntentForPackage(ctx.getPackageName());
        if (open != null) {
            String at = a.optString("open", cfg.optString("open", ""));
            if (!at.isEmpty()) open.putExtra(MainActivity.EXTRA_HASH, at)
                    .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            v.setOnClickPendingIntent(img, PendingIntent.getActivity(ctx, 1, open,
                    PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        }
        mgr.updateAppWidget(id, v);
    }
}
