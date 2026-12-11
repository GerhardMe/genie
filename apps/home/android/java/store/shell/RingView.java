package store.shell;

import android.animation.ValueAnimator;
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
import java.util.List;

/**
 * The ring, the heart of Home: a hairline circle in Time's style, broken where the category icons sit,
 * filling its view (Home places it: centred, as far from the bottom as from the sides). Holding a
 * category opens its apps around it (Home.openFan); a tap opens them too and leaves them open.
 * Coming home it draws itself: the arcs sweep round, the icons arrive one after another.
 */
final class RingView extends View {
    interface Opener {
        /** held: the finger is still down (the apps follow it); else a tap opened them. */
        /** Opens its circle; false if it can't now. */
        boolean openFan(Cats.Cat cat, float rawX, float rawY, boolean held);

        /** The app in the middle was tapped (x, y: its middle on the screen; size: its icon's). */
        void openCentre(int x, int y, int size);
    }

    private List<Cats.Cat> cats = new ArrayList<>();
    private final Paint line = new Paint(Paint.ANTI_ALIAS_FLAG), glyph = new Paint(Paint.ANTI_ALIAS_FLAG),
            dot = new Paint(Paint.ANTI_ALIAS_FLAG), mark = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final RectF oval = new RectF();
    private final float density;
    private final int slop;
    private final Opener opener;
    private Look look;
    private float cx, cy, radius, glyphSize, intro = 1;
    private int down = -1;   // the category pressed, or -1
    private float downX, downY;
    private boolean opened, centreDown;
    private Bitmap centre;   // the app in the middle, drawn as its icon (a browser, unless chosen otherwise)
    private final Paint bmp = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
    private final RectF dst = new RectF();
    private ValueAnimator introAnim, focusAnim;
    private int focus = -1;     // the category whose circle is open: the others fold into dots
    private float folded;       // 0 all icons, 1 all but the open one dots
    private final Runnable hold = () -> open(true);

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
        mark.setColor(Look.ACCENT);
        setLongClickable(true);
    }

    /** A category's size on the ring (px): its circle draws the sign at the same place and size. */
    float glyphSize() {
        measureRing();
        return glyphSize;
    }

    /** The open category's circle is closing: the others unfold again. */
    void unfocus() {
        foldTo(0);
    }

    private void foldTo(float target) {
        if (focusAnim != null) focusAnim.cancel();
        focusAnim = ValueAnimator.ofFloat(folded, target);
        focusAnim.setDuration(target > 0 ? 180 : 240);
        focusAnim.setInterpolator(new android.view.animation.DecelerateInterpolator());
        focusAnim.addUpdateListener(a -> {
            folded = (float) a.getAnimatedValue();
            if (folded <= 0) focus = -1;
            invalidate();
        });
        focusAnim.start();
    }

    /** The app in the middle, or null for just a point. */
    void setCentre(Bitmap icon) {
        centre = icon;
        invalidate();
    }

    /** Its icon's size: a little larger than a category's. */
    float centreSize() {
        measureRing();
        return glyphSize * 1.7f;
    }

    /** The categories, and the look: colours and shadow. */
    void bind(List<Cats.Cat> cats, Look look) {
        this.cats = cats;
        this.look = look;
        int fg = look.ringLine();
        line.setColor(fg);
        line.setAlpha(170);
        line.setStrokeWidth(Math.max(1f, 1.2f * density));
        mark.setStrokeWidth(Math.max(1.5f, 1.6f * density));
        glyph.setColor(fg);
        dot.setColor(fg);
        setContentDescription("Ring: " + cats.size() + " categories");
        invalidate();
    }

    /** Draws itself in: the arcs sweep round and the icons arrive in turn (on coming home). */
    void playIntro() {
        if (introAnim != null) introAnim.cancel();
        introAnim = ValueAnimator.ofFloat(0, 1);
        introAnim.setDuration(650);
        introAnim.setInterpolator(new DecelerateInterpolator(1.8f));
        introAnim.addUpdateListener(a -> {
            intro = (float) a.getAnimatedValue();
            invalidate();
        });
        introAnim.start();
    }

    private void measureRing() {
        float size = Math.min(getWidth(), getHeight());
        glyphSize = Math.max(20 * density, Math.min(28 * density, size * 0.085f));
        radius = size / 2f - glyphSize * 1.15f;
        cx = getWidth() / 2f;
        cy = getHeight() / 2f;
        if (look != null) {   // the shadow scales with the ring, as Time's clocks do
            for (Paint p : new Paint[]{line, glyph, dot}) Look.shadow(p, look.ringShadow, look.ringShadowOf(), size / 2f);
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
        int n = cats.size();
        oval.set(cx - radius, cy - radius, cx + radius, cy + radius);
        if (n == 0) {
            c.drawArc(oval, -90, 360 * intro, false, line);
            return;
        }
        // the circle in arcs, a gap around each icon; coming home each arc grows from its start
        float gap = (float) Math.toDegrees(2 * Math.asin(Math.min(1, glyphSize * 0.85f / radius)));
        float step = 360f / n;
        for (int i = 0; i < n; i++) {
            float a = (float) Math.toDegrees(angle(i)) + gap / 2, sweep = (step - gap) * intro;
            if (sweep > 0) c.drawArc(oval, a, sweep, false, line);
        }
        for (int i = 0; i < n; i++) {
            float t = clamp((intro - 0.5f * i / n) * 2);   // one after another
            if (t <= 0) continue;
            float a = angle(i), x = cx + (float) Math.cos(a) * radius, y = cy + (float) Math.sin(a) * radius;
            if (i == focus && folded > 0) continue;   // its circle draws it now
            float f = focus >= 0 ? folded : 0;       // the others fold into dots while a circle is open
            float s = glyphSize * (0.6f + 0.4f * t) * (i == down ? 1.15f : 1f) * (1 - f);
            int alpha = Math.round(255 * t * (1 - f));
            glyph.setAlpha(alpha);
            dot.setAlpha(alpha);
            if (s > 1) cats.get(i).draw(c, x, y, s, glyph, dot);
            if (f > 0) {
                dot.setAlpha(Math.round(255 * f));
                c.drawCircle(x, y, 2.2f * density * f, dot);
            }
            if (i == down) {   // pressed: a fine blue arc round it
                c.drawArc(new RectF(x - glyphSize, y - glyphSize, x + glyphSize, y + glyphSize), -90, 360, false, mark);
            }
        }
        glyph.setAlpha(255);
        dot.setAlpha(255);
        if (centre == null) {
            c.drawCircle(cx, cy, 1.6f * density * intro, dot);   // the centre, as on Time's dials
        } else {   // the app in the middle grows in last
            float t = clamp(intro * 2 - 1), s = centreSize() / 2f * (0.6f + 0.4f * t) * (centreDown ? 0.92f : 1f);
            bmp.setAlpha(Math.round(255 * t));
            dst.set(cx - s, cy - s, cx + s, cy + s);
            c.drawBitmap(centre, null, dst, bmp);
            if (centreDown) c.drawCircle(cx, cy, s + 5 * density, mark);
        }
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

    /** The ring's middle on the screen: the circle of apps opens from the icon, away from it. */
    float[] centreOnScreen() {
        int[] loc = new int[2];
        getLocationOnScreen(loc);
        return new float[]{loc[0] + cx, loc[1] + cy, radius};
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
        if (opener.openFan(cat, x, y, held)) {
            focus = which;
            foldTo(1);
        }
    }

    @Override
    public boolean onTouchEvent(MotionEvent e) {
        switch (e.getActionMasked()) {
            case MotionEvent.ACTION_DOWN:
                down = catAt(e.getX(), e.getY());
                opened = false;
                centreDown = down < 0 && centre != null && Math.hypot(e.getX() - cx, e.getY() - cy) < centreSize() * 0.75f;
                if (centreDown) {
                    downX = e.getX();
                    downY = e.getY();
                    invalidate();
                    return true;
                }
                if (down < 0) return super.onTouchEvent(e);   // not on an icon: a long press is the page's menu
                downX = e.getX();
                downY = e.getY();
                getParent().requestDisallowInterceptTouchEvent(true);   // no drawer swipe from an icon
                postDelayed(hold, 160);
                invalidate();
                return true;
            case MotionEvent.ACTION_MOVE:
                if (centreDown && Math.hypot(e.getX() - downX, e.getY() - downY) > slop * 2) {
                    centreDown = false;
                    invalidate();
                }
                if (down >= 0 && Math.hypot(e.getX() - downX, e.getY() - downY) > slop) {
                    removeCallbacks(hold);
                    open(true);
                }
                return down >= 0 || super.onTouchEvent(e);
            case MotionEvent.ACTION_UP:
                removeCallbacks(hold);
                if (centreDown) {
                    centreDown = false;
                    invalidate();
                    int[] loc = new int[2];
                    getLocationOnScreen(loc);
                    int size = Math.round(centreSize());
                    opener.openCentre(Math.round(loc[0] + cx - size / 2f), Math.round(loc[1] + cy - size / 2f), size);
                    return true;
                }
                if (down >= 0) {
                    open(false);   // a tap: the apps stay open
                    return true;
                }
                return super.onTouchEvent(e);
            case MotionEvent.ACTION_CANCEL:
                removeCallbacks(hold);
                centreDown = false;
                if (down >= 0) {
                    down = -1;
                    invalidate();
                    return true;
                }
                return super.onTouchEvent(e);
            default:
                return down >= 0 || super.onTouchEvent(e);
        }
    }
}
