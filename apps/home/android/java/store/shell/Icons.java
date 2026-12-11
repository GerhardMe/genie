package store.shell;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.ColorMatrix;
import android.graphics.ColorMatrixColorFilter;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PorterDuff;
import android.graphics.PorterDuffColorFilter;
import android.graphics.RectF;
import android.graphics.drawable.AdaptiveIconDrawable;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.Drawable;
import android.os.Build;

/**
 * Draws an app's icon in the chosen shape and type. Adaptive icons are cut from their layers (the
 * visible part is the middle two thirds); old square icons sit on a plate of the shape.
 * Themed: the app's monochrome layer (Android 13+) or its foreground's silhouette, in the scheme's colours.
 */
final class Icons {
    private Icons() {
    }

    static Bitmap draw(Drawable d, Look look, int s) {
        Bitmap b = Bitmap.createBitmap(s, s, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(b);
        boolean themed = look.icons.equals("themed");
        Path clip = shape(look.shape, s);
        if (d instanceof AdaptiveIconDrawable) {
            AdaptiveIconDrawable a = (AdaptiveIconDrawable) d;
            Drawable mono = themed && Build.VERSION.SDK_INT >= 33 ? a.getMonochrome() : null;
            c.save();
            c.clipPath(clip);
            if (themed) {
                c.drawColor(look.iconBg);
                Drawable fg = mono != null ? mono : a.getForeground();
                if (fg != null) {
                    fg = fg.mutate();
                    fg.setColorFilter(new PorterDuffColorFilter(look.iconFg, PorterDuff.Mode.SRC_IN));
                    layer(c, fg, s);
                }
            } else {
                if (a.getBackground() != null) layer(c, a.getBackground(), s);
                if (a.getForeground() != null) layer(c, a.getForeground(), s);
            }
            c.restore();
        } else if (d != null) {
            c.save();
            c.clipPath(clip);
            c.drawColor(themed ? look.iconBg : 0xFFFFFFFF);
            c.restore();
            int pad = Math.round(s * 0.17f);
            Drawable icon = d.mutate();
            if (themed) icon.setColorFilter(new PorterDuffColorFilter(look.iconFg, PorterDuff.Mode.SRC_IN));
            icon.setBounds(pad, pad, s - pad, s - pad);
            icon.draw(c);
        }
        if (look.icons.equals("grey")) {
            Bitmap g = Bitmap.createBitmap(s, s, Bitmap.Config.ARGB_8888);
            ColorMatrix m = new ColorMatrix();
            m.setSaturation(0);
            Paint p = new Paint(Paint.FILTER_BITMAP_FLAG);
            p.setColorFilter(new ColorMatrixColorFilter(m));
            new Canvas(g).drawBitmap(b, 0, 0, p);
            b.recycle();
            b = g;
        }
        return b;
    }

    /**
     * An app as one colour, for the ring's middle: its monochrome layer (Android 13+) or its foreground's
     * silhouette, no background; an icon that has neither: a globe in fine lines (a web page, any app).
     */
    static Bitmap mono(Drawable d, int color, int s, float stroke) {
        Bitmap b = Bitmap.createBitmap(s, s, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(b);
        Drawable fg = null;
        if (d instanceof AdaptiveIconDrawable) {
            AdaptiveIconDrawable a = (AdaptiveIconDrawable) d;
            if (Build.VERSION.SDK_INT >= 33) fg = a.getMonochrome();
            if (fg == null) fg = a.getForeground();
        }
        if (fg != null) {
            fg = fg.mutate();
            fg.setColorFilter(new PorterDuffColorFilter(color, PorterDuff.Mode.SRC_IN));
            int o = Math.round(s * 0.25f);   // the layer's middle, a little larger: no background to fill
            int g = Math.round(s * 0.1f);
            fg.setBounds(-o - g, -o - g, s + o + g, s + o + g);
            fg.draw(c);
            return b;
        }
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        p.setStyle(Paint.Style.STROKE);
        p.setStrokeWidth(stroke);
        p.setColor(color);
        float r = s * 0.36f, cx = s / 2f;
        c.drawCircle(cx, cx, r, p);
        c.drawOval(cx - r * 0.42f, cx - r, cx + r * 0.42f, cx + r, p);
        c.drawLine(cx - r, cx, cx + r, cx, p);
        float y = r * 0.5f, x = (float) Math.sqrt(r * r - y * y);
        c.drawLine(cx - x, cx - y, cx + x, cx - y, p);
        c.drawLine(cx - x, cx + y, cx + x, cx + y, p);
        return b;
    }

    /** An adaptive icon's layer: 108 units of which the middle 72 show. */
    private static void layer(Canvas c, Drawable d, int s) {
        int o = Math.round(s * 0.25f);
        d.setBounds(-o, -o, s + o, s + o);
        d.draw(c);
    }

    static Path shape(String name, int s) {
        Path p = new Path();
        RectF r = new RectF(0, 0, s, s);
        switch (name) {
            case "circle":
                p.addCircle(s / 2f, s / 2f, s / 2f, Path.Direction.CW);
                break;
            case "square":
                p.addRect(r, Path.Direction.CW);
                break;
            case "rounded":
                p.addRoundRect(r, s * 0.24f, s * 0.24f, Path.Direction.CW);
                break;
            case "teardrop": {
                float big = s / 2f, small = s * 0.12f;
                p.addRoundRect(r, new float[]{big, big, big, big, small, small, big, big}, Path.Direction.CW);
                break;
            }
            case "squircle": {
                float h = s / 2f;
                for (int i = 0; i <= 72; i++) {
                    double t = i * Math.PI * 2 / 72, cos = Math.cos(t), sin = Math.sin(t);
                    float x = (float) (h + h * Math.signum(cos) * Math.pow(Math.abs(cos), 0.5));
                    float y = (float) (h + h * Math.signum(sin) * Math.pow(Math.abs(sin), 0.5));
                    if (i == 0) p.moveTo(x, y);
                    else p.lineTo(x, y);
                }
                p.close();
                break;
            }
            default: {   // the system's own icon shape
                AdaptiveIconDrawable mask = new AdaptiveIconDrawable(new ColorDrawable(0xFFFFFFFF), null);
                mask.setBounds(0, 0, s, s);
                p.set(mask.getIconMask());
            }
        }
        return p;
    }
}
