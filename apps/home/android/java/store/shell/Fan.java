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
    private float cx, cy, fromX, fromY, icon, t, glyphSize;
    private float[] order = new float[0];   // when each app arrives, 0..1 (outer circle first, round from the top)
    private int selected = -1;
    private boolean outside;   // the finger is past the circle (beyond its apps): letting go closes it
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
        glyph.setStrokeWidth(1.6f);   // as the ring's, so the sign sits exactly over it
        label.setTextAlign(Paint.Align.CENTER);
        hand.setStrokeWidth(Math.max(1f, 1.4f * density));
        hand.setStrokeCap(Paint.Cap.ROUND);
        label.setTextSize(17 * density);
        label.setTypeface(Look.serif(c, true));
        small.setTypeface(Look.serif(c, false));
        small.setTextAlign(Paint.Align.CENTER);
        small.setTextSize(13 * density);
    }

    boolean isOpen() {
        return cat != null && !closing;
    }

    /** Opens around rawX,rawY (the icon's place on the screen), in the ring's colours; `inset`: the system bars, kept clear. */
    /**
     * Opens centred on rawX,rawY (the ring icon's middle on the screen), the category's sign drawn over the
     * ring's at its size (glyphSize); insets: the system bars, which the apps keep clear of.
     */
    void open(Cats.Cat cat, List<AppTile.App> apps, float rawX, float rawY, float glyphSize, int insetTop, int insetBottom,
              Look look, boolean held) {
        this.cat = cat;
        this.apps = apps;
        closing = false;
        selected = -1;
        outside = false;
        this.held = held;
        int fg = look.ringLine();
        hand.setColor(fg);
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
        this.glyphSize = glyphSize;
        arrange(insetTop, insetBottom);
        for (Paint q : new Paint[]{line, glyph, dot, label, small}) Look.lineShadow(q, look.ringShadow, look.ringShadowOf(), density);
        animateTo(1);
    }

    /**
     * Centred on the ring icon it opens from, always. Near the screen's edge the circle runs off it, and
     * the apps share the part that is on the screen. Few apps: one circle, as small as suits them; many:
     * circles inside each other, outer first; more still: smaller icons.
     */
    private void arrange(int insetTop, int insetBottom) {
        int n = apps.size();
        cx = fromX;
        cy = fromY;
        float w = getWidth(), h = getHeight(), outer = Math.min(132 * density, Math.min(w, h) * 0.4f);
        List<float[]> placed = new ArrayList<>();   // {x, y} of each app
        radii.clear();
        for (float size = Look.FAN_ICON * density; ; size -= 2 * density) {
            icon = size;
            float spacing = icon * 1.35f, edge = icon * 0.62f;
            float l = edge, t0 = insetTop + edge, r = w - edge, b = h - insetBottom - edge;
            placed.clear();
            radii.clear();
            if (n == 0) {
                radii.add(64 * density);
                break;
            }
            // one circle, the smallest that holds them all
            float one = -1;
            for (float rr = 64 * density; rr <= outer; rr += 4 * density)
                if (fit(rr, spacing, l, t0, r, b)[2] >= n) {
                    one = rr;
                    break;
                }
            int left = n;
            float rr = one > 0 ? one : outer;
            int ringNo = 0;
            while (left > 0 && rr >= 40 * density) {
                float[] f = fit(rr, spacing, l, t0, r, b);   // {start deg, span deg, capacity}
                int take = Math.min(left, (int) f[2]);
                if (take > 0) {
                    radii.add(rr);
                    boolean full = f[1] >= 359.5f;
                    for (int k = 0; k < take; k++) {
                        float deg = full ? f[0] + k * 360f / take + (ringNo % 2) * 180f / take
                                : f[0] + f[1] * (k + 0.5f) / take;
                        double a = Math.toRadians(deg - 90);
                        placed.add(new float[]{cx + (float) Math.cos(a) * rr, cy + (float) Math.sin(a) * rr});
                    }
                    left -= take;
                    ringNo++;
                }
                rr -= spacing;
            }
            if (left == 0) break;
            if (size <= 28 * density) {   // the smallest: what is left goes on the innermost, however tight
                float last = radii.isEmpty() ? 40 * density : radii.get(radii.size() - 1);
                if (radii.isEmpty()) radii.add(last);
                for (int k = 0; k < left; k++) {
                    double a = Math.toRadians(k * 360f / left - 90);
                    placed.add(new float[]{cx + (float) Math.cos(a) * last, cy + (float) Math.sin(a) * last});
                }
                break;
            }
        }
        px = new float[placed.size()];
        py = new float[placed.size()];
        order = new float[placed.size()];
        for (int i = 0; i < placed.size(); i++) {
            px[i] = placed.get(i)[0];
            py[i] = placed.get(i)[1];
            order[i] = placed.size() <= 1 ? 0 : i / (float) (placed.size() - 1);
        }
    }

    /**
     * The longest stretch of a circle of radius rr round the centre that lies on the screen (within l,t,r,b):
     * {its start, clockwise from the top, and its length, in degrees; how many apps it holds}.
     */
    private float[] fit(float rr, float spacing, float l, float t, float r, float b) {
        boolean[] on = new boolean[360];
        int count = 0;
        for (int d = 0; d < 360; d++) {
            double a = Math.toRadians(d - 90);
            float x = cx + (float) Math.cos(a) * rr, y = cy + (float) Math.sin(a) * rr;
            on[d] = x >= l && x <= r && y >= t && y <= b;
            if (on[d]) count++;
        }
        if (count == 360) return new float[]{0, 360, (float) Math.floor(2 * Math.PI * rr / spacing)};
        if (count == 0) return new float[]{0, 0, 0};
        int bestStart = 0, bestLen = 0;
        for (int d = 0; d < 360; d++) {
            if (!on[d] || on[(d + 359) % 360]) continue;   // the start of a stretch
            int len = 0;
            while (len < 360 && on[(d + len) % 360]) len++;
            if (len > bestLen) {
                bestLen = len;
                bestStart = d;
            }
        }
        float cap = (float) Math.floor(Math.toRadians(bestLen) * rr / spacing);
        return new float[]{bestStart, bestLen, cap};
    }

    private void animateTo(float target) {
        if (anim != null) anim.cancel();
        anim = ValueAnimator.ofFloat(t, target);
        anim.setDuration(target > 0 ? 280 : 160);
        anim.setInterpolator(new android.view.animation.LinearInterpolator());   // eased per part in onDraw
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
                } else if (outside) {
                    close();
                } else {   // let go inside the circle: it stays open, for a tap on an app
                    held = false;
                    invalidate();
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
        float outer = radii.get(0) + icon * 1.1f + 24 * density, inner = Math.min(radii.get(radii.size() - 1) * 0.4f, glyphSize);
        // far past the circle: letting go closes it (it fades to say so); inside it stays open and clear
        boolean out = r > outer;
        if (!out && r >= inner && px.length > 0) {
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

    private static float clamp(float v) {
        return Math.max(0, Math.min(1, v));
    }

    /** Out fast and a little past, then back: the circle springing out of the icon. */
    private static float outBack(float x) {
        float c1 = 1.4f, c3 = c1 + 1, y = x - 1;
        return 1 + c3 * y * y * y + c1 * y * y;
    }

    @Override
    protected void onDraw(Canvas c) {
        if (cat == null) return;
        // the finger past the circle (letting go closes it): the whole circle fades back
        int layer = outside && held ? c.saveLayerAlpha(0, 0, getWidth(), getHeight(), 90) : -1;
        float grow = closing ? t * t : outBack(clamp(t * 1.25f));   // springs out; on closing falls back in
        // the circles, growing out of the icon
        line.setAlpha(Math.round(150 * clamp(t * 2)));
        for (float r : radii) c.drawCircle(cx, cy, r * grow, line);
        // opening: a faint pulse runs out past the circle and fades, as on a scope
        if (!closing && t < 1) {
            line.setAlpha(Math.round(110 * (1 - t)));
            c.drawCircle(cx, cy, radii.get(0) * (0.4f + 0.9f * t) + icon, line);
            line.setAlpha(150);
        }
        // a fine tick outside the outer circle for each app: a dial for the apps
        float outerR = radii.get(0) * grow;
        for (int i = 0; i < px.length; i++) {
            double a = Math.atan2(py[i] - cy, px[i] - cx);
            float r0 = outerR + icon * 0.62f, r1 = r0 + (i == selected ? 7 : 4) * density * clamp(t * 2);
            Paint p = i == selected ? hand : line;
            c.drawLine(cx + (float) Math.cos(a) * r0, cy + (float) Math.sin(a) * r0,
                    cx + (float) Math.cos(a) * r1, cy + (float) Math.sin(a) * r1, p);
        }
        // the chosen app: a fine blue line to it from the middle, like a hand on a dial
        if (selected >= 0) {
            double a = Math.atan2(py[selected] - cy, px[selected] - cx);
            float len = (float) Math.hypot(px[selected] - cx, py[selected] - cy) - icon * 0.7f;
            float start = glyphSize * 0.9f;
            if (len > start) {
                c.drawLine(cx + (float) Math.cos(a) * start, cy + (float) Math.sin(a) * start,
                        cx + (float) Math.cos(a) * len, cy + (float) Math.sin(a) * len, hand);
            }
        }
        // the category's sign, exactly over the ring's, and its name (or the chosen app's) beside it
        glyph.setAlpha(255);
        dot.setAlpha(255);
        cat.draw(c, cx, cy, glyphSize, glyph, dot);
        String text = selected >= 0 ? apps.get(selected).label : cat.name;
        label.setAlpha(Math.round(255 * clamp(t * 2 - 0.6f)));
        CharSequence fit = TextUtils.ellipsize(text, label, Math.max(radii.get(radii.size() - 1) * 1.6f - icon, 80 * density),
                TextUtils.TruncateAt.END);
        float below = cy + glyphSize * 1.1f + label.getTextSize();
        float ty = below + label.descent() < getHeight() - 8 * density ? below : cy - glyphSize * 1.1f;   // above, at the bottom edge
        c.drawText(fit, 0, fit.length(), cx, ty, label);

        // the icons: dots shot out from the middle one after another, opening into icons as they land
        for (int i = 0; i < px.length; i++) {
            float come = closing ? t : clamp((t - order[i] * 0.45f) / 0.55f);
            if (come <= 0) continue;
            float e = outBack(come);
            AppTile.App app = apps.get(i);
            float x = cx + (px[i] - cx) * e, y = cy + (py[i] - cy) * e;
            float open = clamp(come * 1.6f - 0.6f);   // a dot first, the icon at the end
            if (open <= 0) {
                dot.setAlpha(Math.round(255 * come));
                c.drawCircle(x, y, 2.2f * density, dot);
                dot.setAlpha(255);
                continue;
            }
            float s = Math.max(2.2f * density, icon * open * (i == selected ? 1.25f : 1f) / 2f);
            dst.set(x - s, y - s, x + s, y + s);
            bmp.setAlpha(Math.round(255 * open));
            if (app.icon != null) c.drawBitmap(app.icon, null, dst, bmp);
        }
        if (layer >= 0) c.restoreToCount(layer);
    }
}
