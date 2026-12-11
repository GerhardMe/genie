package store.shell;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.RectF;
import android.view.View;
import android.view.ViewGroup;

/** The home page: a grid of cols x rows cells; each child covers the cells in its Cell params. */
final class HomeGrid extends ViewGroup {
    static final class Cell extends ViewGroup.LayoutParams {
        int x, y, w, h;

        Cell(int x, int y, int w, int h) {
            super(MATCH_PARENT, MATCH_PARENT);
            this.x = x;
            this.y = y;
            this.w = w;
            this.h = h;
        }
    }

    int cols = 4, rows = 6;
    private final Paint hl = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final RectF hlRect = new RectF();
    private boolean showHl;
    private final float density;
    /** Told when a widget's size in dp changes, so it can be passed on to the widget. */
    Runnable onLaidOut;

    HomeGrid(Context c) {
        super(c);
        density = c.getResources().getDisplayMetrics().density;
        setWillNotDraw(false);
        setClipChildren(false);
    }

    float cellW() {
        return (getWidth() - getPaddingLeft() - getPaddingRight()) / (float) cols;
    }

    float cellH() {
        return (getHeight() - getPaddingTop() - getPaddingBottom()) / (float) rows;
    }

    @Override
    protected void onMeasure(int wSpec, int hSpec) {
        int w = MeasureSpec.getSize(wSpec), h = MeasureSpec.getSize(hSpec);
        setMeasuredDimension(w, h);
        float cw = (w - getPaddingLeft() - getPaddingRight()) / (float) cols;
        float ch = (h - getPaddingTop() - getPaddingBottom()) / (float) rows;
        for (int i = 0; i < getChildCount(); i++) {
            View v = getChildAt(i);
            Cell p = (Cell) v.getLayoutParams();
            v.measure(MeasureSpec.makeMeasureSpec(Math.max(0, Math.round(cw * p.w)), MeasureSpec.EXACTLY),
                    MeasureSpec.makeMeasureSpec(Math.max(0, Math.round(ch * p.h)), MeasureSpec.EXACTLY));
        }
    }

    @Override
    protected void onLayout(boolean changed, int l, int t, int r, int b) {
        float cw = cellW(), ch = cellH();
        for (int i = 0; i < getChildCount(); i++) {
            View v = getChildAt(i);
            Cell p = (Cell) v.getLayoutParams();
            int left = getPaddingLeft() + Math.round(cw * p.x), top = getPaddingTop() + Math.round(ch * p.y);
            v.layout(left, top, left + v.getMeasuredWidth(), top + v.getMeasuredHeight());
        }
        if (onLaidOut != null) post(onLaidOut);
    }

    /** Shows where a dragged item would land (ok: it fits there). */
    void highlight(int x, int y, int w, int h, boolean ok) {
        float cw = cellW(), ch = cellH(), m = 4 * density;
        hlRect.set(getPaddingLeft() + cw * x + m, getPaddingTop() + ch * y + m,
                getPaddingLeft() + cw * (x + w) - m, getPaddingTop() + ch * (y + h) - m);
        hl.setColor(ok ? 0x40FFFFFF : 0x40FF5050);
        showHl = true;
        invalidate();
    }

    void clearHighlight() {
        showHl = false;
        invalidate();
    }

    @Override
    protected void onDraw(Canvas c) {
        if (showHl) c.drawRoundRect(hlRect, 16 * density, 16 * density, hl);
    }

    @Override
    protected boolean checkLayoutParams(ViewGroup.LayoutParams p) {
        return p instanceof Cell;
    }
}
