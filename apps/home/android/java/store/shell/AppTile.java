package store.shell;

import android.content.ComponentName;
import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.text.TextPaint;
import android.text.TextUtils;
import android.view.View;

/** One app: its icon with the label under it. Drawn directly (no nested views), for the home grid and the drawer. */
final class AppTile extends View {
    /** An installed app: what the drawer lists and home items point at. */
    static final class App {
        final ComponentName cn;
        final String label;
        Bitmap icon;   // drawn for the current look and size (Home.iconFor)

        App(ComponentName cn, String label) {
            this.cn = cn;
            this.label = label;
        }
    }

    App app;
    private final TextPaint text = new TextPaint(Paint.ANTI_ALIAS_FLAG);
    private final Paint bmp = new Paint(Paint.FILTER_BITMAP_FLAG);
    private boolean labels = true;
    private int iconSize;
    private final float density;

    AppTile(Context c) {
        super(c);
        density = c.getResources().getDisplayMetrics().density;
        text.setTextSize(12 * density);
        text.setTextAlign(Paint.Align.CENTER);
        setClickable(true);
        setLongClickable(true);
        setHapticFeedbackEnabled(true);
    }

    /** onWallpaper: white text with a shadow (or dark text on a light wallpaper); otherwise the panel's text colour. */
    void bind(App a, int iconSize, boolean labels, int color, boolean shadow) {
        app = a;
        this.iconSize = iconSize;
        this.labels = labels;
        text.setColor(color);
        if (shadow) text.setShadowLayer(3 * density, 0, density, 0x99000000);
        else text.clearShadowLayer();
        setContentDescription(a == null ? null : a.label);
        requestLayout();
        invalidate();
    }

    private float textHeight() {
        return labels ? text.getFontSpacing() + 6 * density : 0;
    }

    @Override
    protected void onMeasure(int wSpec, int hSpec) {
        int w = MeasureSpec.getSize(wSpec);
        int h = MeasureSpec.getMode(hSpec) == MeasureSpec.EXACTLY ? MeasureSpec.getSize(hSpec)
                : Math.round(iconSize + textHeight() + 20 * density);
        setMeasuredDimension(w, h);
    }

    @Override
    protected void onDraw(Canvas c) {
        if (app == null) return;
        float block = iconSize + textHeight();
        float top = (getHeight() - block) / 2f;
        if (app.icon != null) c.drawBitmap(app.icon, (getWidth() - app.icon.getWidth()) / 2f, top, bmp);
        if (labels) {
            CharSequence s = TextUtils.ellipsize(app.label, text, getWidth() - 8 * density, TextUtils.TruncateAt.END);
            c.drawText(s, 0, s.length(), getWidth() / 2f, top + iconSize + 6 * density - text.ascent(), text);
        }
    }

    @Override
    public void setPressed(boolean pressed) {
        super.setPressed(pressed);
        animate().scaleX(pressed ? 0.92f : 1f).scaleY(pressed ? 0.92f : 1f).setDuration(120).start();
    }
}
