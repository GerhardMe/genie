package store.genie;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.os.SystemClock;
import android.view.View;

import java.util.HashMap;
import java.util.Map;

/**
 * A thin straight progress line under an app's row. It glides towards the download percentage
 * (instead of jumping) and, while Android verifies and installs, a short segment keeps sliding
 * along it, so a long install never looks frozen. Rows are rebuilt on every change, so how far
 * the line has got is remembered per app.
 */
final class ProgressLine extends View {
    private static final Map<String, Float> SHOWN = new HashMap<>();
    private final String id;
    private final float target;      // 0..1, or -1 for "working, no percentage"
    private final Paint track = new Paint(Paint.ANTI_ALIAS_FLAG), fill = new Paint(Paint.ANTI_ALIAS_FLAG);
    private long last = SystemClock.uptimeMillis();

    ProgressLine(Context ctx, String id, String busyText, int trackColor, int fillColor) {
        super(ctx);
        this.id = id;
        this.target = percent(busyText);
        track.setColor(trackColor);
        fill.setColor(fillColor);
    }

    /** "Downloading 40%" -> 0.4; anything else (Verifying…, Installing…) -> -1. */
    static float percent(String busy) {
        if (busy == null || !busy.startsWith("Downloading ") || !busy.endsWith("%")) return -1;
        try {
            return Integer.parseInt(busy.substring(12, busy.length() - 1).trim()) / 100f;
        } catch (NumberFormatException e) {
            return -1;
        }
    }

    static void forget(String id) { SHOWN.remove(id); }

    @Override
    protected void onDraw(Canvas c) {
        float w = getWidth(), h = getHeight(), r = h / 2f;
        c.drawRoundRect(0, 0, w, h, r, r, track);
        long now = SystemClock.uptimeMillis();
        float dt = Math.min(0.1f, (now - last) / 1000f);
        last = now;
        if (target >= 0) {
            float shown = SHOWN.containsKey(id) ? SHOWN.get(id) : 0f;
            shown += (target - shown) * Math.min(1f, dt * 5f);
            if (Math.abs(target - shown) < 0.002f) shown = target;
            SHOWN.put(id, shown);
            c.drawRoundRect(0, 0, Math.max(h, w * shown), h, r, r, fill);
            if (shown != target) postInvalidateOnAnimation();
        } else {
            // Downloaded already: the line stays full and faint, with a segment sliding along it.
            int a = fill.getAlpha();
            fill.setAlpha(a * 2 / 5);
            c.drawRoundRect(0, 0, w, h, r, r, fill);
            fill.setAlpha(a);
            float t = (now % 1600) / 1600f;
            float ease = t * t * (3 - 2 * t);
            float seg = w * 0.28f, x = -seg + (w + seg) * ease;
            c.drawRoundRect(Math.max(0, x), 0, Math.min(w, x + seg), h, r, r, fill);
            postInvalidateOnAnimation();
        }
    }
}
