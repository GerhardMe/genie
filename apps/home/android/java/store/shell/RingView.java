package store.shell;

import android.animation.ValueAnimator;
import android.content.Context;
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
        void openFan(Cats.Cat cat, float rawX, float rawY, boolean held);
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
    private boolean opened;
    private ValueAnimator introAnim;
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
            float s = glyphSize * (0.6f + 0.4f * t) * (i == down ? 1.15f : 1f);
            int alpha = Math.round(255 * t);
            glyph.setAlpha(alpha);
            dot.setAlpha(alpha);
            cats.get(i).draw(c, x, y, s, glyph, dot);
            if (i == down) {   // pressed: a fine blue arc round it
                c.drawArc(new RectF(x - glyphSize, y - glyphSize, x + glyphSize, y + glyphSize), -90, 360, false, mark);
            }
        }
        glyph.setAlpha(255);
        dot.setAlpha(255);
        c.drawCircle(cx, cy, 1.6f * density * intro, dot);   // the centre, as on Time's dials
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
        down = -1;
        invalidate();
        opener.openFan(cat, x, y, held);
    }

    @Override
    public boolean onTouchEvent(MotionEvent e) {
        switch (e.getActionMasked()) {
            case MotionEvent.ACTION_DOWN:
                down = catAt(e.getX(), e.getY());
                opened = false;
                if (down < 0) return super.onTouchEvent(e);   // not on an icon: a long press is the page's menu
                downX = e.getX();
                downY = e.getY();
                getParent().requestDisallowInterceptTouchEvent(true);   // no drawer swipe from an icon
                postDelayed(hold, 160);
                invalidate();
                return true;
            case MotionEvent.ACTION_MOVE:
                if (down >= 0 && Math.hypot(e.getX() - downX, e.getY() - downY) > slop) {
                    removeCallbacks(hold);
                    open(true);
                }
                return down >= 0 || super.onTouchEvent(e);
            case MotionEvent.ACTION_UP:
                removeCallbacks(hold);
                if (down >= 0) {
                    open(false);   // a tap: the apps stay open
                    return true;
                }
                return super.onTouchEvent(e);
            case MotionEvent.ACTION_CANCEL:
                removeCallbacks(hold);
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
