package store.shell;

import android.animation.ValueAnimator;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.RectF;
import android.text.TextPaint;
import android.text.TextUtils;
import android.view.HapticFeedbackConstants;
import android.view.MotionEvent;
import android.view.View;
import android.view.animation.DecelerateInterpolator;

import java.util.ArrayList;
import java.util.List;

/**
 * A category's apps in a circle around the point it was opened from (a ring icon), over the whole
 * screen. The app under the finger grows and its name shows in the middle; lifting the finger there
 * opens it, lifting it anywhere else closes the circle. Touches come from Home.dispatchTouchEvent.
 */
final class Fan extends View {
    interface Listener {
        void launch(AppTile.App app, View from, int x, int y, int size);

        void closed();
    }

    private final Listener listener;
    private final float density;
    private final Paint line = new Paint(Paint.ANTI_ALIAS_FLAG), glyph = new Paint(Paint.ANTI_ALIAS_FLAG),
            dot = new Paint(Paint.ANTI_ALIAS_FLAG), bmp = new Paint(Paint.FILTER_BITMAP_FLAG);
    private final TextPaint label = new TextPaint(Paint.ANTI_ALIAS_FLAG), small = new TextPaint(Paint.ANTI_ALIAS_FLAG);
    private final RectF dst = new RectF(), arc = new RectF();
    private final Paint hand = new Paint(Paint.ANTI_ALIAS_FLAG);
    private Cats.Cat cat;
    private List<AppTile.App> apps = new ArrayList<>();
    private float[] px = new float[0], py = new float[0];
    private final List<Float> radii = new ArrayList<>();
    private float cx, cy, fromX, fromY, icon, t;
    private int selected = -1;
    private boolean outside;   // the finger is past the circle (or back in its middle): letting go closes it
    private boolean closing, held;
    private ValueAnimator anim;
    private final int[] loc = new int[2];

    Fan(Context c, Listener listener) {
        super(c);
        this.listener = listener;
        density = c.getResources().getDisplayMetrics().density;
        line.setStyle(Paint.Style.STROKE);
        line.setStrokeWidth(Math.max(1f, 1.2f * density));
        glyph.setStyle(Paint.Style.STROKE);
        glyph.setStrokeCap(Paint.Cap.ROUND);
        glyph.setStrokeJoin(Paint.Join.ROUND);
        glyph.setStrokeWidth(1.4f);
        label.setTextAlign(Paint.Align.CENTER);
        hand.setColor(Look.ACCENT);
        hand.setStrokeWidth(Math.max(1f, 1.4f * density));
        hand.setStrokeCap(Paint.Cap.ROUND);
        label.setTextSize(16 * density);
        small.setTextAlign(Paint.Align.CENTER);
        small.setTextSize(13 * density);
    }

    boolean isOpen() {
        return cat != null && !closing;
    }

    /** Opens around rawX,rawY (the icon's place on the screen), in the ring's colours; `inset`: the system bars, kept clear. */
    void open(Cats.Cat cat, List<AppTile.App> apps, float rawX, float rawY, int iconSize, int insetTop, int insetBottom,
              Look look, boolean held) {
        this.cat = cat;
        this.apps = apps;
        closing = false;
        selected = -1;
        outside = false;
        this.held = held;
        int fg = look.ringLine();
        line.setColor(fg);
        line.setAlpha(150);
        glyph.setColor(fg);
        dot.setColor(fg);
        label.setColor(fg);
        small.setColor(fg);
        small.setAlpha(190);
        getLocationOnScreen(loc);
        fromX = rawX - loc[0];
        fromY = rawY - loc[1];
        icon = iconSize;
        arrange(insetTop, insetBottom);
        float unit = radii.get(0);   // shadows as the ring's, so lines and names read on any wallpaper
        for (Paint q : new Paint[]{line, glyph, dot, label, small}) Look.shadow(q, look.ringShadow, look.ringShadowOf(), unit);
        animateTo(1);
    }

    /** Puts the apps on one circle, or several inside each other when there are many, and keeps it all on the screen. */
    private void arrange(int insetTop, int insetBottom) {
        int n = apps.size();
        float w = getWidth(), h = getHeight(), margin = 12 * density, spacing = icon * 1.45f;
        float maxR = Math.min(w, h - insetTop - insetBottom) / 2f - icon * 0.7f - margin;
        maxR = Math.max(maxR, icon * 1.6f);
        radii.clear();
        List<Integer> counts = new ArrayList<>();
        float single = (float) (n * spacing / (2 * Math.PI));
        if (n == 0) {
            radii.add(Math.min(maxR, 90 * density));
            counts.add(0);
        } else if (single <= maxR) {
            radii.add(Math.max(single, Math.min(maxR, 84 * density)));
            counts.add(n);
        } else {   // outer circle first, then inwards
            float r = maxR;
            int left = n;
            while (left > 0) {
                int cap = Math.max(1, (int) Math.floor(2 * Math.PI * r / spacing));
                if (r < icon * 1.2f) cap = left;   // the innermost takes the rest, however tight
                int take = Math.min(cap, left);
                radii.add(r);
                counts.add(take);
                left -= take;
                r -= spacing;
            }
        }
        float outer = radii.get(0) + icon * 0.7f + margin;
        cx = Math.max(outer, Math.min(w - outer, fromX));
        cy = Math.max(insetTop + outer, Math.min(h - insetBottom - outer, fromY));
        if (w < 2 * outer) cx = w / 2;
        if (h - insetTop - insetBottom < 2 * outer) cy = (insetTop + h - insetBottom) / 2f;
        px = new float[n];
        py = new float[n];
        int k = 0;
        for (int ring = 0; ring < radii.size(); ring++) {
            int count = counts.get(ring);
            for (int j = 0; j < count; j++, k++) {
                double a = -Math.PI / 2 + j * 2 * Math.PI / count + (ring % 2) * Math.PI / Math.max(1, count);
                px[k] = cx + (float) Math.cos(a) * radii.get(ring);
                py[k] = cy + (float) Math.sin(a) * radii.get(ring);
            }
        }
    }

    private void animateTo(float target) {
        if (anim != null) anim.cancel();
        anim = ValueAnimator.ofFloat(t, target);
        anim.setDuration(target > 0 ? 200 : 140);
        anim.setInterpolator(new DecelerateInterpolator(1.5f));
        anim.addUpdateListener(a -> {
            t = (float) a.getAnimatedValue();
            invalidate();
            if (closing && t <= 0.001f) finish();
        });
        anim.start();
    }

    void close() {
        if (cat == null || closing) return;
        closing = true;
        selected = -1;
        animateTo(0);
    }

    private void finish() {
        if (anim != null) anim.cancel();
        cat = null;
        closing = false;
        t = 0;
        invalidate();
        listener.closed();
    }

    /** A touch while open. */
    void touch(MotionEvent e) {
        if (!isOpen()) return;
        float x = e.getRawX() - loc[0], y = e.getRawY() - loc[1];
        switch (e.getActionMasked()) {
            case MotionEvent.ACTION_DOWN:
                held = true;
                select(x, y);
                break;
            case MotionEvent.ACTION_MOVE:
                select(x, y);
                break;
            case MotionEvent.ACTION_UP:
                select(x, y);
                if (selected >= 0) {
                    int s = Math.round(icon);
                    listener.launch(apps.get(selected), this, Math.round(px[selected] - s / 2f),
                            Math.round(py[selected] - s / 2f), s);
                    finish();
                } else {
                    close();
                }
                break;
            case MotionEvent.ACTION_CANCEL:
                close();
                break;
            default:
        }
    }

    /**
     * The app the finger points at: anywhere in the band around the circle(s) picks the app in that
     * direction (the nearest one, with several circles); past the band, or back in the middle, none.
     */
    private void select(float x, float y) {
        int best = -1;
        float r = (float) Math.hypot(x - cx, y - cy);
        float outer = radii.get(0) + icon * 1.1f, inner = radii.get(radii.size() - 1) * 0.4f;
        boolean out = px.length == 0 || r > outer || r < inner;
        if (!out) {
            float bestD = Float.MAX_VALUE;
            for (int i = 0; i < px.length; i++) {
                // with one circle, only the direction counts; with more, the distance
                float d = radii.size() == 1 ? angleBetween(x - cx, y - cy, px[i] - cx, py[i] - cy)
                        : (float) Math.hypot(x - px[i], y - py[i]);
                if (d < bestD) {
                    bestD = d;
                    best = i;
                }
            }
        }
        if (out != outside) {
            outside = out;
            invalidate();
        }
        if (best != selected) {
            selected = best;
            if (best >= 0) performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK);
            invalidate();
        }
    }

    private static float angleBetween(float ax, float ay, float bx, float by) {
        double d = Math.abs(Math.atan2(ay, ax) - Math.atan2(by, bx));
        return (float) (d > Math.PI ? 2 * Math.PI - d : d);
    }

    /** Degrees clockwise from the top, 0..360. */
    private float bearing(float x, float y) {
        float d = (float) Math.toDegrees(Math.atan2(y - cy, x - cx)) + 90;
        return d < 0 ? d + 360 : d;
    }

    private static float clamp(float v) {
        return Math.max(0, Math.min(1, v));
    }

    @Override
    protected void onDraw(Canvas c) {
        if (cat == null) return;
        float ox = fromX + (cx - fromX) * t, oy = fromY + (cy - fromY) * t;   // grows out of the ring icon
        float grow = 0.6f + 0.4f * t, sweep = 360 * t;
        // the circles sweep round from the top, as the ring draws itself
        for (float r : radii) {
            float rr = r * grow;
            arc.set(ox - rr, oy - rr, ox + rr, oy + rr);
            c.drawArc(arc, -90, sweep, false, line);
        }
        // a fine tick outside the outer circle for each app: a dial for the apps
        float outerR = radii.get(0) * grow;
        for (int i = 0; i < px.length; i++) {
            if (bearing(px[i], py[i]) > sweep) continue;
            double a = Math.atan2(py[i] - cy, px[i] - cx);
            float r0 = outerR + icon * 0.62f, r1 = r0 + (i == selected ? 7 : 4) * density;
            Paint p = i == selected ? hand : line;
            c.drawLine(ox + (float) Math.cos(a) * r0, oy + (float) Math.sin(a) * r0,
                    ox + (float) Math.cos(a) * r1, oy + (float) Math.sin(a) * r1, p);
        }
        // the chosen app: a fine blue line to it from the middle, like a hand on a dial
        if (selected >= 0) {
            double a = Math.atan2(py[selected] - cy, px[selected] - cx);
            float len = (float) Math.hypot(px[selected] - cx, py[selected] - cy) * grow - icon * 0.7f;
            float start = 24 * density;
            if (len > start) {
                c.drawLine(ox + (float) Math.cos(a) * start, oy + (float) Math.sin(a) * start,
                        ox + (float) Math.cos(a) * len, oy + (float) Math.sin(a) * len, hand);
            }
        }

        int glyphAlpha = Math.round(255 * t);
        glyph.setAlpha(glyphAlpha);
        dot.setAlpha(glyphAlpha);
        float g = 30 * density;
        cat.draw(c, ox, oy - g * 0.35f, g, glyph, dot);
        String text = selected >= 0 ? apps.get(selected).label : apps.isEmpty() ? "No apps here yet"
                : outside && held ? "Let go to close" : cat.name;
        label.setAlpha(glyphAlpha);
        CharSequence fit = TextUtils.ellipsize(text, label, Math.max(radii.get(radii.size() - 1) * 1.6f - icon, 60 * density),
                TextUtils.TruncateAt.END);
        c.drawText(fit, 0, fit.length(), ox, oy + g * 0.5f + label.getTextSize(), label);
        if (apps.isEmpty()) {
            small.setAlpha(Math.round(190 * t));
            c.drawText("Long-press an app in the list", ox, oy + g * 0.5f + label.getTextSize() * 2.3f, small);
            c.drawText("and choose Ring categories", ox, oy + g * 0.5f + label.getTextSize() * 3.3f, small);
        }

        // the icons arrive as the sweep passes them
        for (int i = 0; i < px.length; i++) {
            float come = clamp((sweep - bearing(px[i], py[i])) / 40f);
            if (come <= 0) continue;
            AppTile.App app = apps.get(i);
            float x = ox + (px[i] - cx) * grow, y = oy + (py[i] - cy) * grow;
            float s = icon * (0.7f + 0.3f * come) * (i == selected ? 1.25f : 1f) / 2f;
            dst.set(x - s, y - s, x + s, y + s);
            bmp.setAlpha(Math.round(255 * come));
            if (app.icon != null) c.drawBitmap(app.icon, null, dst, bmp);
        }
    }
}
