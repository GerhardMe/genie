package store.shell;

import android.graphics.Insets;
import android.os.Build;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.view.inputmethod.InputMethodManager;
import android.webkit.JavascriptInterface;
import android.widget.FrameLayout;

/**
 * genie.screen: the window around the page. Keeping the screen on, brightness, the soft keyboard,
 * and the system bars: hidden (fullscreen, statusBar(false)), drawn over the page (underStatusBar),
 * and their colour, which is normally picked up from the page's own top and bottom edges (genie.js).
 */
final class ScreenApi {
    private final MainActivity a;
    private final FrameLayout root;
    private final int cutoutMode;
    private boolean immersive;   // fullscreen(true): system bars hidden, content under the cutout too
    private boolean hideStatus;  // statusBar(false): only the status bar hidden, navigation kept
    private boolean underStatus; // underStatusBar(true): page reaches the top edge, status bar drawn over it
    private volatile int insetTop; // height of the status bar area the page is under, in CSS px
    private int barColor;          // colour behind the status bar: the page's own colour at the top edge
    private int navColor;          // and behind the navigation bar, from the bottom edge
    private boolean barColorSet;   // the page chose it with barColor(), so stop guessing
    private int shownBar, shownNav; // what the bars show right now, on the way to barColor / navColor
    private int fadeToken;           // the fade in progress (a newer one cancels it)
    private static final long FADE_MS = 600;   // as a page's own colour transitions (Time: .6s)

    ScreenApi(MainActivity activity, FrameLayout root) {
        a = activity;
        this.root = root;
        cutoutMode = a.getWindow().getAttributes().layoutInDisplayCutoutMode;
        barColor = navColor = shownBar = shownNav = a.getColor(R.color.app_background);
        root.setBackgroundColor(barColor);
        a.getWindow().setNavigationBarContrastEnforced(false);   // see applyBars
        a.getWindow().setStatusBarContrastEnforced(false);

        // Android 15+ draws apps edge-to-edge; keep content clear of the system bars and keyboard
        // (except where the app asked to use that space: fullscreen / statusBar / underStatusBar).
        if (Build.VERSION.SDK_INT >= 30) {
            root.setOnApplyWindowInsetsListener((v, insets) -> {
                if (Build.VERSION.SDK_INT < 35 && !immersive && !hideStatus && !underStatus) {   // the window fits the bars itself
                    v.setPadding(0, 0, 0, 0);
                    return insets;
                }
                Insets i = insets.getInsets(WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                if (immersive) v.setPadding(0, 0, 0, 0);
                else v.setPadding(i.left, hideStatus || underStatus ? 0 : i.top, i.right, i.bottom);
                int top = underStatus && !immersive ? Math.round(i.top / a.getResources().getDisplayMetrics().density) : 0;
                if (top != insetTop) { insetTop = top; a.dispatch("insets"); }
                return WindowInsets.CONSUMED;
            });
        }
    }

    /** Keep the screen from sleeping while this app is in front. */
    @JavascriptInterface
    public void keepOn(boolean on) {
        a.runOnUiThread(() -> {
            if (on) a.getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            else a.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        });
    }

    /** Screen brightness for this window only, 0..1; a negative value returns to the system setting. */
    @JavascriptInterface
    public void brightness(float level) {
        a.runOnUiThread(() -> {
            WindowManager.LayoutParams lp = a.getWindow().getAttributes();
            lp.screenBrightness = level < 0 ? WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE : Math.min(1f, level);
            a.getWindow().setAttributes(lp);
        });
    }

    /** Focus the page and raise the soft keyboard (e.g. to start typing straight away on open). */
    @JavascriptInterface
    public void showKeyboard() {
        a.runOnUiThread(() -> {
            a.web.requestFocus();
            InputMethodManager imm = a.getSystemService(InputMethodManager.class);
            if (imm != null) imm.showSoftInput(a.web, 0);
        });
    }

    /** True fullscreen: hides the status and navigation bars (a swipe from the edge shows them briefly). */
    @JavascriptInterface
    public void fullscreen(boolean on) {
        a.runOnUiThread(() -> { immersive = on; applyBars(); });
    }

    /** Hide (false) or show (true) just the status bar; the navigation buttons stay. The page then reaches the top edge. */
    @JavascriptInterface
    public void statusBar(boolean visible) {
        a.runOnUiThread(() -> { hideStatus = !visible; applyBars(); });
    }

    /** Let the page reach the top edge with the status bar drawn over it (transparent, light icons). */
    @JavascriptInterface
    public void underStatusBar(boolean on) {
        a.runOnUiThread(() -> { underStatus = on; applyBars(); });
    }

    /** How far down the status bar reaches over the page, in CSS px (0 unless underStatusBar is on). */
    @JavascriptInterface
    public int insetTop() {
        return insetTop;
    }

    /** The colour behind the status and navigation bars ("#rrggbb" or "rgb(...)"); the icons turn dark or
     *  light to suit it. Normally picked up from the page; call this if the page changes theme by itself. */
    @JavascriptInterface
    public void barColor(String css) {
        Integer c = parseColor(css);
        if (c == null) return;
        a.runOnUiThread(() -> { barColorSet = true; barColor = navColor = c; fadeBars(); });
    }

    /** From genie.js: the colours at the page's top and bottom edges. */
    @JavascriptInterface
    public void autoBarColor(String top, String bottom) {
        Integer c = parseColor(top), n = parseColor(bottom);
        if (c == null) return;
        int nav = n == null ? c : n;
        a.runOnUiThread(() -> { if (!barColorSet && (c != barColor || nav != navColor)) { barColor = c; navColor = nav; fadeBars(); } });
    }

    void refocused() {
        if (immersive || hideStatus || underStatus) applyBars();
    }

    /** The bars glide to their new colours, in step with the page's own colour change. Driven frame by frame
     *  (Choreographer, not ValueAnimator): a ValueAnimator jumps straight to the end when the phone's animations
     *  are turned down or off in its settings, while the page's own CSS transition still fades. */
    private void fadeBars() {
        final int fromBar = shownBar, fromNav = shownNav, toBar = barColor, toNav = navColor;
        final int token = ++fadeToken;   // a newer fade takes over from this one
        if (fromBar == toBar && fromNav == toNav) { applyBars(); return; }
        final android.animation.ArgbEvaluator mix = new android.animation.ArgbEvaluator();
        final long start = android.os.SystemClock.uptimeMillis();
        android.view.Choreographer.getInstance().postFrameCallback(new android.view.Choreographer.FrameCallback() {
            @Override
            public void doFrame(long frameTimeNanos) {
                if (token != fadeToken) return;
                float t = Math.min(1f, (android.os.SystemClock.uptimeMillis() - start) / (float) FADE_MS);
                float f = (float) (0.5 - 0.5 * Math.cos(Math.PI * t));   // ease in and out
                shownBar = (int) mix.evaluate(f, fromBar, toBar);
                shownNav = (int) mix.evaluate(f, fromNav, toNav);
                paintBars();
                if (t < 1f) android.view.Choreographer.getInstance().postFrameCallback(this);
            }
        });
    }

    @SuppressWarnings("deprecation")
    private void applyBars() {
        boolean any = immersive || hideStatus || underStatus;
        Window w = a.getWindow();
        WindowManager.LayoutParams lp = w.getAttributes();
        lp.layoutInDisplayCutoutMode = any && Build.VERSION.SDK_INT >= 30
                ? WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
                : any ? WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES : cutoutMode;
        w.setAttributes(lp);
        // No system scrim behind the bars: with three-button navigation Android would otherwise draw its
        // own translucent backdrop there and colour the buttons for it, ignoring the app's colour.
        w.setNavigationBarContrastEnforced(false);
        w.setStatusBarContrastEnforced(false);
        if (Build.VERSION.SDK_INT >= 30) {
            if (Build.VERSION.SDK_INT < 35) w.setDecorFitsSystemWindows(!any);
            WindowInsetsController c = w.getInsetsController();
            if (c != null) {
                c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                if (immersive) {
                    c.hide(WindowInsets.Type.systemBars());
                } else {
                    c.show(WindowInsets.Type.navigationBars());
                    if (hideStatus) c.hide(WindowInsets.Type.statusBars());
                    else c.show(WindowInsets.Type.statusBars());
                }
            }
        } else {
            w.getDecorView().setSystemUiVisibility(immersive
                    ? View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN
                      | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                      | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                    : hideStatus ? View.SYSTEM_UI_FLAG_FULLSCREEN : 0);
        }
        paintBars();
        root.requestApplyInsets();
    }

    /** Just the bars' colours (each frame of a fade): behind them, and their icons dark or light to suit. */
    @SuppressWarnings("deprecation")
    private void paintBars() {
        Window w = a.getWindow();
        if (Build.VERSION.SDK_INT >= 30) {
            if (Build.VERSION.SDK_INT < 35) {
                w.setStatusBarColor(underStatus ? android.graphics.Color.TRANSPARENT : shownBar);
                w.setNavigationBarColor(shownNav);
            }
            WindowInsetsController c = w.getInsetsController();
            if (c != null) {
                int lightStatus = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS;
                int lightNav = WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                // a light background needs dark icons
                c.setSystemBarsAppearance((isLight(shownBar) && !underStatus ? lightStatus : 0) | (isLight(shownNav) ? lightNav : 0),
                        lightStatus | lightNav);
            }
        }
        root.setBackground(new android.graphics.drawable.GradientDrawable(   // status colour at the top, nav colour at the bottom
                android.graphics.drawable.GradientDrawable.Orientation.TOP_BOTTOM, new int[] { shownBar, shownBar, shownNav, shownNav }));
    }

    private static boolean isLight(int c) {
        int r = (c >> 16) & 255, g = (c >> 8) & 255, b = c & 255;
        return 0.299 * r + 0.587 * g + 0.114 * b > 150;
    }

    /** "#rgb", "#rrggbb", "rgb(r, g, b)" or "rgba(r, g, b, a)" to an opaque colour; null if it can't tell. */
    private static Integer parseColor(String css) {
        if (css == null) return null;
        String s = css.trim().toLowerCase(java.util.Locale.ROOT);
        try {
            if (s.startsWith("#")) {
                String h = s.substring(1);
                if (h.length() == 3 || h.length() == 4)
                    h = "" + h.charAt(0) + h.charAt(0) + h.charAt(1) + h.charAt(1) + h.charAt(2) + h.charAt(2);
                if (h.length() == 8) h = h.substring(0, 6);
                if (h.length() != 6) return null;
                return 0xff000000 | Integer.parseInt(h, 16);
            }
            if (s.startsWith("rgb")) {
                String[] p = s.substring(s.indexOf('(') + 1, s.indexOf(')')).split("[,\\s/]+");
                int r = Math.round(Float.parseFloat(p[0])), g = Math.round(Float.parseFloat(p[1])), b = Math.round(Float.parseFloat(p[2]));
                return 0xff000000 | (Math.max(0, Math.min(255, r)) << 16) | (Math.max(0, Math.min(255, g)) << 8) | Math.max(0, Math.min(255, b));
            }
        } catch (RuntimeException e) {
            return null;
        }
        return null;
    }
}
