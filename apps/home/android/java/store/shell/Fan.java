package store.shell;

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

        /** It starts to close (the ring draws out again with it). */
        void closing();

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
    private float cx, cy, fromX, fromY, icon, t, glyphSize, overX, overY;
    private float[] order = new float[0];   // when each app arrives, 0..1 (outer circle first, round from the top)
    private int selected = -1;
    private boolean outside;   // the finger is past the circle (beyond its apps): letting go closes it
    private boolean closing, held;
    private final Tween anim = new Tween(0, (v, done) -> {
        t = v;
        invalidate();
        if (closing && done && v <= 0.001f) finish();
    });
    private float scale = 1;   // 1 open; smaller while the finger is pulled away
    private final Tween small_ = new Tween(1, (v, done) -> {
        scale = v;
        invalidate();
    });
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
        label.setTextSize(20 * density);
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
     * How far a circle of n apps reaches from its middle (px), its outer icons included: Home moves the
     * ring's icon in until that much room is free around it.
     */
    float reach(int n) {
        plan(n);
        return radii.get(0) + icon * 0.62f + 8 * density;
    }

    /**
     * Opens at the ring icon (fromRaw, on the screen) and moves with it as the ring draws in, to toRaw,
     * where the whole circle is on the screen; closing it goes back. The category's sign is drawn over
     * the ring's, at its size (glyphSize).
     */
    void open(Cats.Cat cat, List<AppTile.App> apps, float fromRawX, float fromRawY, float toRawX, float toRawY,
              float overRawX, float overRawY, float glyphSize, Look look, boolean held) {
        this.cat = cat;
        this.apps = apps;
        closing = false;
        selected = -1;
        outside = false;
        small_.set(1);
        scale = 1;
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
        fromX = fromRawX - loc[0];
        fromY = fromRawY - loc[1];
        cx = toRawX - loc[0];
        cy = toRawY - loc[1];
        overX = overRawX - loc[0];
        overY = overRawY - loc[1];
        this.glyphSize = glyphSize;
        plan(apps.size());
        px = new float[offX.length];
        py = new float[offX.length];
        for (int i = 0; i < offX.length; i++) {
            px[i] = cx + offX[i];
            py[i] = cy + offY[i];
        }
        for (Paint q : new Paint[]{line, glyph, dot, label, small}) Look.lineShadow(q, look.ringShadow, look.ringShadowOf(), density);
        animateTo(1);
    }

    private float[] offX = new float[0], offY = new float[0];

    /**
     * Lays n apps out round a middle (offsets): few on one circle, as small as suits them; many on circles
     * inside each other, outer first; more still with smaller icons. Order: outer circle first, round from the top.
     */
    private void plan(int n) {
        float w = getWidth() > 0 ? getWidth() : getResources().getDisplayMetrics().widthPixels;
        float h = getHeight() > 0 ? getHeight() : getResources().getDisplayMetrics().heightPixels;
        float outer = Math.min(168 * density, Math.min(w, h) * 0.46f);
        List<float[]> placed = new ArrayList<>();
        for (float size = Look.FAN_ICON * density; ; size -= 2 * density) {
            icon = size;
            float spacing = icon * 1.35f;
            placed.clear();
            radii.clear();
            if (n == 0) {
                radii.add(100 * density);
                break;
            }
            float single = (float) (n * spacing / (2 * Math.PI));
            if (single <= outer) {
                float rr = Math.max(single, 100 * density);   // never small: room round the sign and its name
                radii.add(rr);
                ring(placed, n, rr, 0);
                break;
            }
            int left = n, no = 0;
            for (float rr = outer; left > 0 && rr >= 40 * density; rr -= spacing, no++) {
                int take = Math.min(left, (int) Math.floor(2 * Math.PI * rr / spacing));
                if (take <= 0) break;
                radii.add(rr);
                ring(placed, take, rr, no);
                left -= take;
            }
            if (left == 0) break;
            if (size <= 28 * density) {   // the smallest: what is left goes on the innermost, however tight
                float last = radii.isEmpty() ? 40 * density : radii.get(radii.size() - 1);
                if (radii.isEmpty()) radii.add(last);
                ring(placed, left, last, 1);
                break;
            }
        }
        offX = new float[placed.size()];
        offY = new float[placed.size()];
        order = new float[placed.size()];
        for (int i = 0; i < placed.size(); i++) {
            offX[i] = placed.get(i)[0];
            offY[i] = placed.get(i)[1];
            order[i] = placed.size() <= 1 ? 0 : i / (float) (placed.size() - 1);
        }
    }

    private static void ring(List<float[]> into, int count, float r, int no) {
        for (int k = 0; k < count; k++) {
            double a = Math.toRadians(k * 360f / count + (no % 2) * 180f / count - 90);
            into.add(new float[]{(float) Math.cos(a) * r, (float) Math.sin(a) * r});
        }
    }

    /** t towards target, linear (each part eases itself in onDraw): out in 280 ms, in in 160, in proportion. */
    private void animateTo(float target) {
        anim.set(t);
        long full = target > t ? 280 : 160;
        anim.to(target, Math.max(60, Math.round(full * Math.abs(target - t))), null);
    }

    void close() {
        if (cat == null || closing) return;
        closing = true;
        listener.closing();
        selected = -1;
        animateTo(0);
    }

    private void finish() {
        anim.cancel();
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
        float outer = radii.get(0) + icon * 1.0f, inner = Math.min(radii.get(radii.size() - 1) * 0.4f, glyphSize);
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
            // pulled away the whole circle collapses into its icon (the ring stays drawn in until the
            // finger lets go, which closes it); back in, it grows out again
            if (held && !closing) {
                small_.set(small_.value());
                small_.to(out ? 0f : 1f, 220, new android.view.animation.DecelerateInterpolator());
            }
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
        // the middle follows the ring's icon as the ring draws in (and out again): Ring's fold, eased the same
        float follow = 1 - (1 - t) * (1 - t);
        int moved = c.save();
        c.translate((fromX - cx) * (1 - follow), (fromY - cy) * (1 - follow));
        int scaled = c.save();
        c.scale(scale, scale, cx, cy);
        float grow = outBack(clamp(t * 1.25f));   // springs out; the same curve back, so it can turn at any moment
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
        c.restoreToCount(scaled);   // the category's sign stays its size, the circle collapses into it
        glyph.setAlpha(255);
        dot.setAlpha(255);
        cat.draw(c, cx, cy, glyphSize, glyph, dot);
        c.save();
        c.scale(scale, scale, cx, cy);

        // the icons: dots shot out from the middle one after another, opening into icons as they land
        for (int i = 0; i < px.length; i++) {
            float come = clamp((t - order[i] * 0.45f) / 0.55f);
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
        c.restoreToCount(moved);

        // the category's name, or the chosen app's: high above the ring and the circle, where no finger covers it
        String text = selected >= 0 ? apps.get(selected).label : cat.name;
        label.setAlpha(Math.round(255 * clamp(t * 2 - 0.6f)));
        CharSequence fit = TextUtils.ellipsize(text, label, getWidth() - 48 * density, TextUtils.TruncateAt.END);
        float top = Math.min(overY, cy - radii.get(0) - icon * 0.7f) - 18 * density - label.descent();
        float ty = Math.max(top, 56 * density + label.getTextSize());
        c.drawText(fit, 0, fit.length(), overX, ty, label);
    }
}
