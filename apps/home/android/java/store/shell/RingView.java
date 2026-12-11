package store.shell;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.RectF;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewConfiguration;

import java.util.ArrayList;
import java.util.List;

/**
 * The ring on the home page, in Time's style: a hairline circle, broken where the category icons sit.
 * Holding a category opens its apps around it (Home.openFan); a plain tap opens them too and leaves
 * them open. A long press anywhere else on it moves it or opens its menu, like a widget.
 */
final class RingView extends View {
    interface Opener {
        /** held: the finger is still down (the apps follow it); else a tap opened them. */
        void openFan(Cats.Cat cat, float rawX, float rawY, boolean held);
    }

    private List<Cats.Cat> cats = new ArrayList<>();
    private final Paint line = new Paint(Paint.ANTI_ALIAS_FLAG), glyph = new Paint(Paint.ANTI_ALIAS_FLAG),
            dot = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final RectF oval = new RectF();
    private final float density;
    private final int slop;
    private final Opener opener;
    private float cx, cy, radius, glyphSize;
    private int down = -1;   // the category pressed, or -1
    private float downX, downY;
    private boolean opened;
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
        setLongClickable(true);
    }

    /** dark: dark lines (a light wallpaper); otherwise white with a soft shadow. */
    void bind(List<Cats.Cat> cats, boolean dark) {
        this.cats = cats;
        int fg = dark ? 0xFF2A2D31 : 0xFFFFFFFF;
        line.setColor(fg);
        line.setAlpha(dark ? 120 : 150);
        line.setStrokeWidth(Math.max(1f, 1.2f * density));
        glyph.setColor(fg);
        dot.setColor(fg);
        int shadow = dark ? 0 : 0x66000000;
        for (Paint p : new Paint[]{line, glyph, dot}) {
            if (shadow == 0) p.clearShadowLayer();
            else p.setShadowLayer(2.5f * density, 0, 0.6f * density, shadow);
        }
        setContentDescription("Ring: " + cats.size() + " categories");
        invalidate();
    }

    private void measureRing() {
        float size = Math.min(getWidth(), getHeight());
        glyphSize = Math.max(22 * density, Math.min(30 * density, size * 0.085f));
        cx = getWidth() / 2f;
        cy = getHeight() / 2f;
        radius = size / 2f - glyphSize * 1.15f;
    }

    /** Where category i sits: from the top, clockwise. */
    private float angle(int i) {
        return (float) (-Math.PI / 2 + i * 2 * Math.PI / Math.max(1, cats.size()));
    }

    @Override
    protected void onDraw(Canvas c) {
        measureRing();
        if (radius <= 0) return;
        int n = cats.size();
        oval.set(cx - radius, cy - radius, cx + radius, cy + radius);
        if (n == 0) {
            c.drawCircle(cx, cy, radius, line);
            return;
        }
        // the circle in arcs, with a gap around each icon
        float gap = (float) Math.toDegrees(2 * Math.asin(Math.min(1, glyphSize * 0.85f / radius)));
        float step = 360f / n;
        for (int i = 0; i < n; i++) {
            float a = (float) Math.toDegrees(angle(i)) + gap / 2, sweep = step - gap;
            if (sweep > 0) c.drawArc(oval, a, sweep, false, line);
        }
        for (int i = 0; i < n; i++) {
            float a = angle(i), x = cx + (float) Math.cos(a) * radius, y = cy + (float) Math.sin(a) * radius;
            float s = i == down ? glyphSize * 1.15f : glyphSize;
            cats.get(i).draw(c, x, y, s, glyph, dot);
        }
        c.drawCircle(cx, cy, 1.6f * density, dot);   // the centre, as on Time's dials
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
                if (down < 0) return super.onTouchEvent(e);   // not on an icon: long press moves the ring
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
