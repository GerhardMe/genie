package store.shell;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.RectF;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.animation.DecelerateInterpolator;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * The ring, the heart of Home: a hairline circle in Time's style, broken where the category icons sit,
 * filling its view (Home places it: centred, as far from the bottom as from the sides). Holding a
 * category opens its apps around it (Home.openFan); a tap opens them too and leaves them open.
 * Coming home it draws itself: the arcs sweep round, the icons arrive one after another.
 */
final class RingView extends View {
    interface Opener {
        /**
         * Opens its circle (held: the finger is still down; else a tap opened it, and it stays open); returns how far the ring must draw in for the circle to fit on the screen
         * (1: not at all; 0.6: to 60% of its size), or 0 if it can't open now.
         */
        float openFan(Cats.Cat cat, float rawX, float rawY, boolean held);

        /** The middle was tapped (or held): do what the owner chose for it (Middle), but its circle, which the ring opens. */
        void middle(String action, boolean held);
    }

    private List<Cats.Cat> cats = new ArrayList<>();
    private final Paint line = new Paint(Paint.ANTI_ALIAS_FLAG), glyph = new Paint(Paint.ANTI_ALIAS_FLAG),
            dot = new Paint(Paint.ANTI_ALIAS_FLAG), mark = new Paint(Paint.ANTI_ALIAS_FLAG),
            tick = new Paint(Paint.ANTI_ALIAS_FLAG);
    /** The dial inside the ring: its turn in degrees, which follows the category pressed or open. */
    private float dialTurn, dialFrom, dialTo;
    private final Tween dialAnim = new Tween(0, (v, done) -> {
        dialTurn = dialFrom + (dialTo - dialFrom) * v;
        invalidate();
    });
    private final RectF oval = new RectF();
    private final float density;
    private final int slop;
    private final Opener opener;
    private Look look;
    private float cx, cy, radius, glyphSize, intro = 1, dim = 1;
    private int down = -1;   // the category pressed, or -1
    private int hover = -1;  // the category an app is dragged over (Home), or -1
    private float downX, downY;
    private boolean opened, centreDown;
    private final RectF dst = new RectF();
    private final Tween introAnim = new Tween(1, (v, done) -> {
        intro = v;
        invalidate();
    });
    private int focus = -1;     // the category whose circle is open: the others fold into dots
    private float folded;       // 0 all icons, 1 all but the open one dots (in step with the circle, Fan)
    private float shrink = 1;   // the ring's size, folded, so the open circle fits on the screen
    private final Runnable hold = () -> open(true);
    private final Runnable centreHold = this::holdMiddle;
    private static final int MIDDLE = -2;   // focus: the middle's circle is open
    /** What the middle does tapped and held (Middle's actions), and the app's icon when one is an app. */
    private String tapAction = Middle.RECENTS, holdAction = Middle.CIRCLE;
    private Bitmap middleIcon;
    private final Paint bmp = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
    /** How many apps in each category (by id) have notifications waiting: beads on the ring beside its sign. */
    private Map<String, Integer> notes = new HashMap<>();
    /** Each category's beads, grown in (0..1) as they come; they shrink away as they go. */
    private final Map<String, Float> beadShown = new HashMap<>();
    private final Tween beadAnim = new Tween(1, (v, done) -> invalidate());
    private static final int MAX_BEADS = 3;

    RingView(Context c, Opener opener) {
        super(c);
        this.opener = opener;
        density = c.getResources().getDisplayMetrics().density;
        slop = ViewConfiguration.get(c).getScaledTouchSlop();
        line.setStyle(Paint.Style.STROKE);
        line.setStrokeCap(Paint.Cap.ROUND);
        glyph.setStyle(Paint.Style.STROKE);
        glyph.setStrokeCap(Paint.Cap.ROUND);
        glyph.setStrokeJoin(Paint.Join.ROUND);
        glyph.setStrokeWidth(1.6f);   // in icon units (24 across), Cats.Cat.draw scales it
        mark.setStyle(Paint.Style.STROKE);
        mark.setStrokeCap(Paint.Cap.ROUND);
        tick.setStrokeCap(Paint.Cap.ROUND);
    }

    /** A category's size on the ring (px): its circle draws the sign at the same place and size. */
    float glyphSize() {
        measureRing();
        return glyphSize;
    }

    /** The dial turns so its long mark points at category i (or back to the top for -1). */
    private void turnDial(int i) {
        float target = i < 0 ? 0 : (float) Math.toDegrees(angle(i)) + 90;
        while (target - dialTurn > 180) target -= 360;
        while (target - dialTurn < -180) target += 360;
        dialFrom = dialTurn;
        dialTo = target;
        dialAnim.set(0);
        dialAnim.to(1, 420, new android.view.animation.OvershootInterpolator(1.2f));
    }

    /** The open circle is closing: the dial turns back to the top. */
    void unfocus() {
        turnDial(-1);
    }

    /** How far the open circle is out (Fan, every frame): the ring draws in with it. */
    void fold(float f) {
        folded = f;
        invalidate();
    }

    /** The circle is gone: the ring is whole again. (Not on fold(0): the first frame of opening is 0 too.) */
    void unfold() {
        folded = 0;
        focus = -1;
        invalidate();
    }

    /** The middle's size: the recent apps' square, about a category's. */
    float centreSize() {
        measureRing();
        return glyphSize * 1.4f;
    }

    /** The categories, and the look: colours and shadow. */
    void bind(List<Cats.Cat> cats, Look look) {
        this.cats = cats;
        this.look = look;
        int fg = look.ringLine();
        line.setColor(fg);
        line.setAlpha(170);
        line.setStrokeWidth(Math.max(1f, 1.2f * density));
        mark.setStrokeWidth(Math.max(1f, 1.1f * density));
        mark.setColor(fg);
        tick.setColor(fg);
        tick.setStrokeWidth(Math.max(1f, 0.8f * density));
        glyph.setColor(fg);
        dot.setColor(fg);
        setContentDescription("Ring: " + cats.size() + " categories");
        invalidate();
    }

    /** Coming home: the ring grows from a third of its size, a little past it and back, turning half round into place. */
    void playIntro() {
        introAnim.set(0);
        intro = 0;
        introAnim.to(1, 680, null);   // linear: onDraw eases the size and the turn each its own way
    }

    private final android.view.animation.OvershootInterpolator introGrow = new android.view.animation.OvershootInterpolator(1.6f);
    private final DecelerateInterpolator introTurn = new DecelerateInterpolator(2.4f);

    /** What the middle does, tapped and held, and the icon of the app it opens (if it opens one). */
    void middle(String tap, String hold, Bitmap icon) {
        tapAction = tap;
        holdAction = hold;
        middleIcon = icon;
        setContentDescription("Ring: " + cats.size() + " categories; middle: " + Middle.name(tap));
        invalidate();
    }

    /** Which categories have apps with notifications waiting (id: how many apps); beads grow in or shrink away. */
    void notes(Map<String, Integer> counts) {
        if (counts.equals(notes)) return;
        notes = counts;
        beadAnim.set(0);
        beadAnim.to(1, 360, new DecelerateInterpolator(1.6f));
    }

    /** How far a category's beads have grown: they follow notes, moving with beadAnim. */
    private float beads(String id) {
        float target = notes.containsKey(id) ? Math.min(MAX_BEADS, notes.get(id)) : 0;
        Float was = beadShown.get(id);
        float from = was == null ? target : was, now = from + (target - from) * beadAnim.value();
        if (!beadAnim.running()) beadShown.put(id, target);
        return beadAnim.running() ? now : target;
    }

    private void measureRing() {
        float size = Math.min(getWidth(), getHeight());
        glyphSize = Math.max(20 * density, Math.min(28 * density, size * 0.085f));
        radius = size / 2f - glyphSize * 1.15f;
        cx = getWidth() / 2f;
        cy = getHeight() / 2f;
        if (look != null) {   // the shadow scales with the ring, as Time's clocks do
            for (Paint p : new Paint[]{line, glyph, dot}) Look.lineShadow(p, look.ringShadow, look.ringShadowOf(), density);
        }
    }

    /** Where category i sits: from the top, clockwise. */
    private float angle(int i) {
        return (float) (-Math.PI / 2 + i * 2 * Math.PI / Math.max(1, cats.size()));
    }

    private static float clamp(float v) {
        return Math.max(0, Math.min(1, v));
    }

    @Override
    protected void onDraw(Canvas c) {
        measureRing();
        if (radius <= 0) return;
        // while a category's circle is open the ring draws in, leaving the circle room; the open
        // category's sign stays where it was (the circle draws it)
        float full = radius, held = focus != -1 ? folded : 0;
        radius = full * (1 - (1 - shrink) * held);
        // and goes half see-through, so the circle in front reads first (its category's sign stays clear)
        dim = 1 - 0.55f * held;
        line.setAlpha(Math.round(170 * dim));
        int saved = c.save();
        if (intro < 1) {   // coming home: from a third of its size and half a turn back, into place
            float sc = 0.35f + 0.65f * introGrow.getInterpolation(intro);
            c.rotate(-160 * (1 - introTurn.getInterpolation(intro)), cx, cy);
            c.scale(sc, sc, cx, cy);
        }
        try {
            drawRing(c);
        } finally {
            radius = full;
            c.restoreToCount(saved);
        }
    }

    private void drawRing(Canvas c) {
        int n = cats.size();
        oval.set(cx - radius, cy - radius, cx + radius, cy + radius);
        if (n == 0) {
            c.drawArc(oval, -90, 360, false, line);
            return;
        }
        // the dial: fine ticks inside the ring, every fifth longer, one long mark that turns to the category
        // pressed or open
        float rIn = radius - glyphSize * 1.3f;
        if (rIn > glyphSize * 2) {
            int ticks = 72;
            for (int k = 0; k < ticks; k++) {
                double a = Math.toRadians(k * 360f / ticks + dialTurn - 90);
                boolean major = k % 6 == 0, marker = k == 0;
                float len = (marker ? 9 : major ? 5 : 2.5f) * density;
                tick.setAlpha(Math.round((marker ? 230 : major ? 110 : 60) * dim));
                float cs = (float) Math.cos(a), sn = (float) Math.sin(a);
                c.drawLine(cx + cs * rIn, cy + sn * rIn, cx + cs * (rIn - len), cy + sn * (rIn - len), tick);
            }
        }
        // the circle in arcs, a gap around each icon
        float gap = (float) Math.toDegrees(2 * Math.asin(Math.min(1, glyphSize * 0.85f / radius)));
        float step = 360f / n;
        for (int i = 0; i < n; i++) {
            float a = (float) Math.toDegrees(angle(i)) + gap / 2, sweep = step - gap;
            if (sweep > 0) c.drawArc(oval, a, sweep, false, line);
        }
        // notifications waiting: beads threaded on the ring just past the category's sign, clockwise, one
        // for each app that has some (three at most), as the dial's lume dots; the open circle shows which
        float beadR = Math.max(1.5f, 2.6f * density), beadGap = 8.5f * density;
        for (int i = 0; i < n; i++) {
            float b = beads(cats.get(i).id);
            if (b <= 0.01f) continue;
            float f = focus != -1 && i != focus ? folded : 0;   // they fold away with the other signs
            dot.setAlpha(Math.round(255 * (1 - f) * dim));
            double start = angle(i) + Math.toRadians(gap / 2) + (beadR + 3 * density) / radius;
            for (int k = 0; k < MAX_BEADS && b - k > 0.01f; k++) {
                float grow = Math.min(1, b - k);   // the last bead grows in (or shrinks away) as the count changes
                double a = start + k * beadGap / radius;
                c.drawCircle(cx + (float) Math.cos(a) * radius, cy + (float) Math.sin(a) * radius, beadR * grow, dot);
            }
        }
        dot.setAlpha(255);
        for (int i = 0; i < n; i++) {
            float a = angle(i), x = cx + (float) Math.cos(a) * radius, y = cy + (float) Math.sin(a) * radius;
            if (i == focus) {   // the open circle's middle: the sign stays whole and clear, moving in with the ring
                glyph.setAlpha(255);
                dot.setAlpha(255);
                cats.get(i).draw(c, x, y, glyphSize, glyph, dot);
                continue;
            }
            float f = focus != -1 ? folded : 0;      // the others fold into dots while a circle is open
            float s = glyphSize * (i == down || i == hover ? 1.15f : 1f) * (1 - f);
            int alpha = Math.round(255 * (1 - f) * dim);
            glyph.setAlpha(alpha);
            dot.setAlpha(alpha);
            if (s > 1) cats.get(i).draw(c, x, y, s, glyph, dot);
            if (f > 0) {
                dot.setAlpha(Math.round(255 * f * dim));
                c.drawCircle(x, y, 2.2f * density * f, dot);
            }
            if (i == down || i == hover) {   // pressed, or an app held over it: a fine circle round it
                c.drawArc(new RectF(x - glyphSize, y - glyphSize, x + glyphSize, y + glyphSize), -90, 360, false, mark);
            }
        }
        glyph.setAlpha(255);
        dot.setAlpha(255);
        // the middle: the recent apps, as the square button; a fine square with a point in it, last to come
        if (focus == MIDDLE) {   // its circle is open: the middle shows its sign, clear
            glyph.setAlpha(255);
            dot.setAlpha(255);
            Cats.get(Cats.MIDDLE).draw(c, cx, cy, glyphSize, glyph, dot);
        }
        float t = (1 - (focus != -1 ? folded : 0)) * dim, s = glyphSize * 0.34f * (0.5f + 0.5f * t) * (centreDown ? 0.85f : 1f);
        boolean point = true;   // the centre point, as on Time's dials (not over an app's icon)
        if (t > 0) {
            point = drawMiddleSign(c, s, t);
            if (centreDown) c.drawCircle(cx, cy, s * 1.9f, mark);
            // the middle's circle has apps with notifications: a bead at its sign's corner
            boolean circle = Middle.CIRCLE.equals(tapAction) || Middle.CIRCLE.equals(holdAction);
            float b = circle ? Math.min(1, beads(Cats.MIDDLE)) : 0;
            if (b > 0.01f) {
                dot.setAlpha(Math.round(255 * t));
                c.drawCircle(cx + s * 1.35f, cy - s * 1.35f, Math.max(1.5f, 2.6f * density) * b, dot);
            }
        }
        if (point) {
            dot.setAlpha(Math.round(255 * dim));
            c.drawCircle(cx, cy, 1.6f * density, dot);
        }
        dot.setAlpha(255);
    }

    /**
     * The middle's sign, for what a tap does, s its half size, faded by t: the recent apps' square, the
     * circle's globe, a grid for all apps, a lens for search, the shade pulled down, an app's own icon.
     * Returns whether the centre point goes on top.
     */
    private boolean drawMiddleSign(Canvas c, float s, float t) {
        int alpha = Math.round(255 * t);
        glyph.setAlpha(alpha);
        float sw = glyph.getStrokeWidth();
        glyph.setStrokeWidth(Math.max(1f, 1.4f * density));
        boolean point = true;
        try {
            switch (tapAction) {
                case Middle.CIRCLE:
                    glyph.setStrokeWidth(sw);
                    dot.setAlpha(alpha);
                    Cats.get(Cats.MIDDLE).draw(c, cx, cy, s * 2.6f, glyph, dot);
                    point = false;
                    break;
                case Middle.DRAWER: {   // four small squares
                    float q = s * 0.42f, o = s * 0.58f;
                    for (int i = -1; i <= 1; i += 2)
                        for (int j = -1; j <= 1; j += 2) {
                            dst.set(cx + i * o - q, cy + j * o - q, cx + i * o + q, cy + j * o + q);
                            c.drawRoundRect(dst, q * 0.3f, q * 0.3f, glyph);
                        }
                    point = false;
                    break;
                }
                case Middle.SEARCH: {   // a lens
                    float r = s * 0.72f, ox = cx - s * 0.22f, oy = cy - s * 0.22f;
                    c.drawCircle(ox, oy, r, glyph);
                    float d = r * 0.7071f;
                    c.drawLine(ox + d, oy + d, cx + s * 0.95f, cy + s * 0.95f, glyph);
                    point = false;
                    break;
                }
                case Middle.SHADE: {   // the shade's edge, pulled down
                    c.drawLine(cx - s, cy - s * 0.75f, cx + s, cy - s * 0.75f, glyph);
                    c.drawLine(cx - s * 0.55f, cy + s * 0.05f, cx, cy + s * 0.6f, glyph);
                    c.drawLine(cx, cy + s * 0.6f, cx + s * 0.55f, cy + s * 0.05f, glyph);
                    point = false;
                    break;
                }
                case Middle.APP:
                    if (middleIcon != null) {
                        float r = s * 1.35f;
                        dst.set(cx - r, cy - r, cx + r, cy + r);
                        bmp.setAlpha(alpha);
                        c.drawBitmap(middleIcon, null, dst, bmp);
                        point = false;
                    }
                    break;
                case Middle.NONE:
                    break;
                default:   // the recent apps: the square button
                    dst.set(cx - s, cy - s, cx + s, cy + s);
                    c.drawRoundRect(dst, s * 0.22f, s * 0.22f, glyph);
            }
        } finally {
            glyph.setStrokeWidth(sw);
            glyph.setAlpha(255);
            dot.setAlpha(255);
        }
        return point;
    }

    private int catAt(float x, float y) {
        measureRing();
        int best = -1;
        float bestD = glyphSize * 1.1f;
        for (int i = 0; i < cats.size(); i++) {
            float a = angle(i);
            float d = (float) Math.hypot(x - (cx + Math.cos(a) * radius), y - (cy + Math.sin(a) * radius));
            if (d < bestD) {
                bestD = d;
                best = i;
            }
        }
        return best;
    }

    /** The category at a point on the screen (an app dragged over the ring), or -1. */
    int catAtScreen(float rawX, float rawY) {
        if (getAlpha() < 0.5f) return -1;
        int[] loc = new int[2];
        getLocationOnScreen(loc);
        return catAt(rawX - loc[0], rawY - loc[1]);
    }

    /** An app is dragged over category i (-1: none): it shows, and the dial points at it. */
    void hover(int i) {
        if (i == hover) return;
        hover = i;
        if (i >= 0) {
            turnDial(i);
            performHapticFeedback(android.view.HapticFeedbackConstants.CLOCK_TICK);
        } else {
            turnDial(-1);
        }
        invalidate();
    }

    /** The ring's middle on the screen: the circle of apps opens from the icon, away from it. */
    float[] centreOnScreen() {
        int[] loc = new int[2];
        getLocationOnScreen(loc);
        return new float[]{loc[0] + cx, loc[1] + cy, radius};
    }

    /** Held: the circle, if that is what holding does; else what the owner chose. */
    private void holdMiddle() {
        if (!centreDown) return;
        if (Middle.CIRCLE.equals(holdAction)) {
            openMiddle(true);
            return;
        }
        centreDown = false;
        opened = true;   // the finger lifting later is not a tap
        invalidate();
        performHapticFeedback(android.view.HapticFeedbackConstants.LONG_PRESS);
        opener.middle(holdAction, true);
    }

    /** The middle opens its own circle (the browsers to start): held, or tapped if a tap does that. */
    private void openMiddle(boolean held) {
        if (!centreDown) return;
        centreDown = false;
        opened = true;
        int[] loc = new int[2];
        getLocationOnScreen(loc);
        float k = opener.openFan(Cats.get(Cats.MIDDLE), loc[0] + cx, loc[1] + cy, held);
        if (k > 0) {
            focus = MIDDLE;
            shrink = k;
        }
        invalidate();
    }

    private void open(boolean held) {
        if (down < 0 || opened) return;
        opened = true;
        int[] loc = new int[2];
        getLocationOnScreen(loc);
        float a = angle(down);
        float x = loc[0] + cx + (float) Math.cos(a) * radius, y = loc[1] + cy + (float) Math.sin(a) * radius;
        Cats.Cat cat = cats.get(down);
        int which = down;
        down = -1;
        invalidate();
        float k = opener.openFan(cat, x, y, held);
        if (k > 0) {   // the circle (Fan) now draws the ring in with it, frame by frame (fold)
            focus = which;
            shrink = k;
        } else {
            turnDial(-1);
        }
    }

    @Override
    public boolean onTouchEvent(MotionEvent e) {
        switch (e.getActionMasked()) {
            case MotionEvent.ACTION_DOWN:
                down = catAt(e.getX(), e.getY());
                opened = false;
                centreDown = down < 0 && Math.hypot(e.getX() - cx, e.getY() - cy) < Math.max(centreSize(), 28 * density)
                        && !(Middle.NONE.equals(tapAction) && Middle.NONE.equals(holdAction));
                if (centreDown) {
                    downX = e.getX();
                    downY = e.getY();
                    getParent().requestDisallowInterceptTouchEvent(true);
                    if (!Middle.NONE.equals(holdAction)) postDelayed(centreHold, Middle.CIRCLE.equals(holdAction) ? 280 : 420);
                    invalidate();
                    return true;
                }
                if (down < 0) return super.onTouchEvent(e);   // not on an icon: the page's (a swipe up)
                downX = e.getX();
                downY = e.getY();
                getParent().requestDisallowInterceptTouchEvent(true);   // no drawer swipe from an icon
                turnDial(down);
                postDelayed(hold, 160);
                invalidate();
                return true;
            case MotionEvent.ACTION_MOVE:
                if (centreDown && Math.hypot(e.getX() - downX, e.getY() - downY) > slop) {
                    removeCallbacks(centreHold);
                    if (Middle.CIRCLE.equals(holdAction)) {
                        openMiddle(true);   // a drag from the middle: its circle, as from a category
                    } else {   // not a tap after all
                        centreDown = false;
                        opened = true;
                        invalidate();
                    }
                }
                if (down >= 0 && Math.hypot(e.getX() - downX, e.getY() - downY) > slop) {
                    removeCallbacks(hold);
                    open(true);
                }
                return down >= 0 || opened || super.onTouchEvent(e);
            case MotionEvent.ACTION_UP:
                removeCallbacks(hold);
                removeCallbacks(centreHold);
                if (centreDown) {
                    if (Middle.CIRCLE.equals(tapAction)) {
                        openMiddle(false);   // a tap: the circle stays open
                        return true;
                    }
                    centreDown = false;
                    invalidate();
                    performHapticFeedback(android.view.HapticFeedbackConstants.VIRTUAL_KEY);
                    opener.middle(tapAction, false);
                    return true;
                }
                if (down >= 0) {
                    open(false);   // a tap: the apps stay open
                    return true;
                }
                return super.onTouchEvent(e);
            case MotionEvent.ACTION_CANCEL:
                removeCallbacks(hold);
                removeCallbacks(centreHold);
                centreDown = false;
                if (down >= 0) {
                    down = -1;
                    turnDial(-1);
                    invalidate();
                    return true;
                }
                return super.onTouchEvent(e);
            default:
                return down >= 0 || super.onTouchEvent(e);
        }
    }
}
