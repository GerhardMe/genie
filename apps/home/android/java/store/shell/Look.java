package store.shell;

import android.app.WallpaperColors;
import android.app.WallpaperManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.os.Build;

/**
 * How the home screen looks, as chosen in HomeSettings: grid size, icon type and shape, colours,
 * labels. Saved in SharedPreferences; resolve() works out the actual colours for now (system dark
 * mode, wallpaper colours).
 */
final class Look {
    static final String[] ICONS = {"colour", "themed", "grey"};
    static final String[] ICON_NAMES = {"Colour", "Themed", "Greyscale"};
    static final String[] SHAPES = {"circle", "squircle", "rounded", "square", "teardrop"};
    static final String[] SHAPE_NAMES = {"Circle", "Squircle", "Rounded", "Square", "Teardrop"};
    /** Time's colours, as everything in Home's menus: two colours, by day and at night (as the phone is). */
    static final int DAY_BG = 0xFFFFFFFF, DAY_FG = 0xFF5C5C5C, NIGHT_BG = 0xFF000000, NIGHT_FG = 0xFF8E8E8E;

    int cols = 4, rows = 5;
    /** Order of the list of all apps: most used first, A to Z, or least used first. */
    String sort = "used";
    static final String[] SORTS = {"used", "name", "least"};
    static final String[] SORT_NAMES = {"Most used", "A–Z", "Least used"};
    String icons = "colour", shape = "circle";
    /**
     * Themed icons' colours: a plate and the app's sign on it. 0 follows the wallpaper (Android's own
     * themed-icon colours), the rest are fixed pairs (Time's paper first).
     */
    int iconTheme = 1;
    static final int[][] ICON_THEMES = {null, {0xFFE6E6E6, 0xFF5C5C5C}, {0xFFFFFFFF, 0xFF111111}, {0xFF1F1F1F, 0xFFEDEDED},
            {0xFFF1EBDD, 0xFF5E5446}, {0xFFE3EAE3, 0xFF465448}, {0xFFE2E7EF, 0xFF46526A}, {0xFFF6E3DA, 0xFF7A4A38},
            {0xFF22304A, 0xFFDCE4F2}};
    boolean labels = true;
    float labelShadow = 0.5f;   // 0 none .. 1 strong, behind the names on the wallpaper

    // the ring: centred, as far from the bottom as from the sides, so its size is its place; shadow and colours as Time's widgets
    float ringSize = 0.9f, ringShadow = 0.5f;
    int ringColor, ringShadowColor;   // 0: automatic (white, or dark on a light wallpaper)
    /** Ring colour pairs (line, shadow), Time's light ones and its plain white. */
    static final int[][] RING_PAIRS = {{0xFFFFFFFF, 0xFF000000}, {0xFFFFFFFF, 0xFF5C5C5C}, {0xFFF4F1EA, 0xFF5E5446},
            {0xFFEEF1EE, 0xFF465448}, {0xFFEEF1F5, 0xFF46526A}, {0xFFFBEFE9, 0xFF7A4A38}, {0xFF111111, 0xFFFFFFFF},
            {0xFF5C5C5C, 0xFFFFFFFF}};

    // resolved colours (resolve())
    boolean dark;          // panels (drawer, settings) are dark
    boolean darkHomeText;  // labels on the wallpaper are dark (light wallpaper)
    int panel, panelSolid, text, subtext, accent, field, iconBg, iconFg;

    static Look load(Context c) {
        SharedPreferences p = prefs(c);
        Look l = new Look();
        l.cols = p.getInt("cols", 4);
        l.rows = p.getInt("rows", 5);
        l.sort = p.getString("sort", "used");
        l.icons = p.getString("icons", "colour");
        l.shape = p.getString("shape", "circle");
        l.iconTheme = Math.max(0, Math.min(ICON_THEMES.length - 1, p.getInt("iconTheme", 1)));
        if ("system".equals(l.shape)) l.shape = "circle";   // was a choice: the phone's own shape, a circle here too
        l.labels = p.getBoolean("labels", true);
        l.labelShadow = p.getFloat("labelShadow", 0.5f);
        l.ringSize = p.getFloat("ringWidth", 0.9f);   // (ringSize was an older, smaller scale)
        l.ringShadow = p.getFloat("ringShadow", 0.5f);
        l.ringColor = p.getInt("ringColor", 0);
        l.ringShadowColor = p.getInt("ringShadowColor", 0);
        l.resolve(c);
        return l;
    }

    void save(Context c) {
        prefs(c).edit().putInt("cols", cols).putInt("rows", rows).putString("icons", icons)
                .putString("shape", shape).putInt("iconTheme", iconTheme).putBoolean("labels", labels)
                .putFloat("labelShadow", labelShadow).putFloat("ringWidth", ringSize).putString("sort", sort)
                .putFloat("ringShadow", ringShadow).putInt("ringColor", ringColor)
                .putInt("ringShadowColor", ringShadowColor).apply();
    }

    /** Everything the home page shows depends on: when it changes, the page is drawn again. */
    String pageKey() {
        return cols + "/" + rows + "/" + labels + "/" + labelShadow + "/" + iconKey() + "/" + darkHomeText + "/" + ringSize
                + "/" + ringShadow + "/" + ringColor + "/" + ringShadowColor + "/" + text + "/" + panel;
    }

    // ---- the ring's geometry, shared by Home, its settings and the circle of apps (Fan)

    /** The circle of apps' icons (dp), at most. */
    static final float FAN_ICON = 50;

    /** The size of a category icon on a ring of diameter d (px). */
    static float glyph(float d, float density) {
        return Math.max(20 * density, Math.min(28 * density, d * 0.085f));
    }

    /** The largest ring, a share of the width. */
    static float ringMax(float screenW, float density) {
        return 1f;   // the circles of apps run off the screen's edge where they must, so any size fits
    }

    /** The ring's size, kept within what fits. */
    float ring(float screenW, float density) {
        return Math.min(ringSize, ringMax(screenW, density));
    }

    private static android.graphics.Typeface serif, italic;

    /** Time's typeface, Newsreader (res/font), as all of Home's words are set; italic for headings. */
    static android.graphics.Typeface serif(Context c, boolean it) {
        if (serif == null) {
            serif = font(c, "home_serif", android.graphics.Typeface.SERIF);
            italic = font(c, "home_serif_italic", android.graphics.Typeface.create(serif, android.graphics.Typeface.ITALIC));
        }
        return it ? italic : serif;
    }

    private static android.graphics.Typeface font(Context c, String name, android.graphics.Typeface fallback) {
        try {
            int id = c.getResources().getIdentifier(name, "font", c.getPackageName());
            if (id != 0) return c.getResources().getFont(id);
        } catch (RuntimeException ignored) {
        }
        return fallback;
    }

    /** The names on the wallpaper, and their shadow's colour. */
    int homeText() {
        return darkHomeText ? 0xFF1F2328 : 0xFFFFFFFF;
    }

    int homeShadow() {
        return darkHomeText ? 0xFFFFFFFF : 0xFF000000;
    }

    int ringLine() {
        return ringColor != 0 ? ringColor : homeText();
    }

    int ringShadowOf() {
        return ringShadowColor != 0 ? ringShadowColor : homeShadow();
    }

    /** A Time-style drop shadow (amount 0..1) on a paint, scaled to `unit` px (the size of what casts it). */
    static void shadow(android.graphics.Paint p, float amount, int color, float unit) {
        if (amount <= 0) {
            p.clearShadowLayer();
            return;
        }
        int a = Math.round(255 * Math.min(1, 0.25f + 0.6f * amount));
        p.setShadowLayer(Math.max(1f, unit * (0.02f + 0.07f * amount) * 2), 0, unit * 0.012f, (color & 0x00FFFFFF) | (a << 24));
    }

    /**
     * A shadow for fine lines and small words (the ring, its signs, the circles of apps): close and dense,
     * sized by the line, not the ring, so a hairline still casts one you can see. amount 0 none .. 1 strong.
     */
    static void lineShadow(android.graphics.Paint p, float amount, int color, float density) {
        if (amount <= 0) {
            p.clearShadowLayer();
            return;
        }
        int a = Math.round(255 * Math.min(1, 0.45f + 0.55f * amount));
        p.setShadowLayer(density * (0.8f + 3.2f * amount), 0, density * (0.3f + 0.9f * amount), (color & 0x00FFFFFF) | (a << 24));
    }

    /** What the icons depend on: when it changes, they are drawn again. */
    String iconKey() {
        return icons + "/" + shape + "/" + iconBg + "/" + iconFg;
    }

    void resolve(Context c) {
        boolean night = (c.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK)
                == Configuration.UI_MODE_NIGHT_YES;
        dark = false;   // Time's paper: white and a soft grey, always (night unused: `night`)
        boolean wallpaperLight = false;
        if (Build.VERSION.SDK_INT >= 31) {
            try {
                WallpaperColors wc = WallpaperManager.getInstance(c).getWallpaperColors(WallpaperManager.FLAG_SYSTEM);
                wallpaperLight = wc != null && (wc.getColorHints() & WallpaperColors.HINT_SUPPORTS_DARK_TEXT) != 0;
            } catch (RuntimeException ignored) {
            }
        }
        darkHomeText = wallpaperLight;   // the names on the wallpaper follow the wallpaper
        int bg = dark ? NIGHT_BG : DAY_BG, fg = dark ? NIGHT_FG : DAY_FG;
        // as Time's CSS: soft text, fills and lines mixed from the two (more of the text at night)
        int field = mix(fg, bg, dark ? 0.17f : 0.11f);
        set(bg & 0x00FFFFFF | 0xF5000000, fg, mix(fg, bg, dark ? 0.82f : 0.78f), fg, field, field, fg);   // Time's main button: the text colour
        int[] theme = iconTheme(c, iconTheme);
        iconBg = theme[0];
        iconFg = theme[1];
    }

    /** A themed-icon colour pair {plate, sign}; 0: the wallpaper's (Android 12+), as the phone's own themed icons. */
    static int[] iconTheme(Context c, int i) {
        if (i > 0 && i < ICON_THEMES.length) return ICON_THEMES[i];
        if (Build.VERSION.SDK_INT >= 31) {
            try {
                return new int[]{c.getColor(android.R.color.system_accent1_100), c.getColor(android.R.color.system_accent1_700)};
            } catch (RuntimeException ignored) {
            }
        }
        return ICON_THEMES[1];
    }

    /** a over b: the share of a. */
    static int mix(int a, int b, float share) {
        int r = Math.round(((a >> 16) & 255) * share + ((b >> 16) & 255) * (1 - share));
        int g = Math.round(((a >> 8) & 255) * share + ((b >> 8) & 255) * (1 - share));
        int bl = Math.round((a & 255) * share + (b & 255) * (1 - share));
        return 0xFF000000 | r << 16 | g << 8 | bl;
    }

    private void set(int panel, int text, int subtext, int accent, int field, int iconBg, int iconFg) {
        this.panel = panel;
        this.panelSolid = panel | 0xFF000000;
        this.text = text;
        this.subtext = subtext;
        this.accent = accent;
        this.field = field;
        this.iconBg = iconBg;
        this.iconFg = iconFg;
    }

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("look", Context.MODE_PRIVATE);
    }
}
