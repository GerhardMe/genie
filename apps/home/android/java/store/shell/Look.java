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
    static final String[] SHAPES = {"system", "circle", "squircle", "rounded", "square", "teardrop"};
    static final String[] SHAPE_NAMES = {"System", "Circle", "Squircle", "Rounded", "Square", "Teardrop"};
    static final String[] SCHEMES = {"auto", "light", "dark", "black", "wallpaper"};
    static final String[] SCHEME_NAMES = {"Auto", "Light", "Dark", "Black", "Wallpaper"};

    int cols = 4, rows = 5;
    /** Order of the list of all apps: most used first, A to Z, or least used first. */
    String sort = "used";
    static final String[] SORTS = {"used", "name", "least"};
    static final String[] SORT_NAMES = {"Most used", "A–Z", "Least used"};
    /** Arch's blue: a touch of it where the finger points (the line to the chosen app). */
    static final int ACCENT = 0xFF1793D1;
    String icons = "colour", shape = "system", scheme = "auto";
    boolean labels = true;
    float labelShadow = 0.5f;   // 0 none .. 1 strong, behind the names on the wallpaper

    // the ring: centred, as far from the bottom as from the sides, so its size is its place; shadow and colours as Time's widgets
    float ringSize = 0.8f, ringShadow = 0.5f;
    int ringColor, ringShadowColor;   // 0: automatic (white, or dark on a light wallpaper)
    /** Ring colour pairs (line, shadow), Time's light ones and its plain white. */
    static final int[][] RING_PAIRS = {{0xFFFFFFFF, 0xFF000000}, {ACCENT, 0xFF0B1E2B}, {0xFFFFFFFF, 0xFF5C5C5C}, {0xFFF4F1EA, 0xFF5E5446},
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
        l.shape = p.getString("shape", "system");
        l.scheme = p.getString("scheme", "auto");
        l.labels = p.getBoolean("labels", true);
        l.labelShadow = p.getFloat("labelShadow", 0.5f);
        l.ringSize = p.getFloat("ringSize", 0.8f);
        l.ringShadow = p.getFloat("ringShadow", 0.5f);
        l.ringColor = p.getInt("ringColor", 0);
        l.ringShadowColor = p.getInt("ringShadowColor", 0);
        l.resolve(c);
        return l;
    }

    void save(Context c) {
        prefs(c).edit().putInt("cols", cols).putInt("rows", rows).putString("icons", icons)
                .putString("shape", shape).putString("scheme", scheme).putBoolean("labels", labels)
                .putFloat("labelShadow", labelShadow).putFloat("ringSize", ringSize).putString("sort", sort)
                .putFloat("ringShadow", ringShadow).putInt("ringColor", ringColor)
                .putInt("ringShadowColor", ringShadowColor).apply();
    }

    /** Everything the home page shows depends on: when it changes, the page is drawn again. */
    String pageKey() {
        return cols + "/" + rows + "/" + labels + "/" + labelShadow + "/" + iconKey() + "/" + darkHomeText + "/" + ringSize
                + "/" + ringShadow + "/" + ringColor + "/" + ringShadowColor + "/" + text + "/" + panel;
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

    /** What the icons depend on: when it changes, they are drawn again. */
    String iconKey() {
        return icons + "/" + shape + "/" + iconBg + "/" + iconFg;
    }

    void resolve(Context c) {
        boolean night = (c.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK)
                == Configuration.UI_MODE_NIGHT_YES;
        dark = scheme.equals("dark") || scheme.equals("black") || ((scheme.equals("auto") || scheme.equals("wallpaper")) && night);
        boolean wallpaperLight = false;
        if (Build.VERSION.SDK_INT >= 31) {
            try {
                WallpaperColors wc = WallpaperManager.getInstance(c).getWallpaperColors(WallpaperManager.FLAG_SYSTEM);
                wallpaperLight = wc != null && (wc.getColorHints() & WallpaperColors.HINT_SUPPORTS_DARK_TEXT) != 0;
            } catch (RuntimeException ignored) {
            }
        }
        darkHomeText = scheme.equals("light") || (!scheme.equals("dark") && !scheme.equals("black") && wallpaperLight);

        if (scheme.equals("black")) {
            set(0xF7000000, 0xFFE8EAED, 0xFF9AA0A6, 0xFF8AB4F8, 0xFF1C1C1E, 0xFF1C1C1E, 0xFFE8EAED);
        } else if (scheme.equals("wallpaper") && Build.VERSION.SDK_INT >= 31) {
            if (dark) {
                set(c.getColor(android.R.color.system_neutral1_900) & 0x00FFFFFF | 0xF2000000,
                        c.getColor(android.R.color.system_neutral1_50), c.getColor(android.R.color.system_neutral2_200),
                        c.getColor(android.R.color.system_accent1_200), c.getColor(android.R.color.system_neutral2_800),
                        c.getColor(android.R.color.system_neutral1_800), c.getColor(android.R.color.system_accent1_100));
            } else {
                set(c.getColor(android.R.color.system_neutral1_50) & 0x00FFFFFF | 0xF2000000,
                        c.getColor(android.R.color.system_neutral1_900), c.getColor(android.R.color.system_neutral2_600),
                        c.getColor(android.R.color.system_accent1_600), c.getColor(android.R.color.system_neutral2_100),
                        c.getColor(android.R.color.system_accent1_100), c.getColor(android.R.color.system_accent1_700));
            }
        } else if (dark) {
            set(0xF0181A1F, 0xFFE6E8EB, 0xFF9BA3AE, 0xFF4493F8, 0xFF262A31, 0xFF2A3140, 0xFFC8D6F0);
        } else {
            set(0xF2F6F7F8, 0xFF1F2328, 0xFF59636E, 0xFF1F6FEB, 0xFFE6E9ED, 0xFFDCE6F5, 0xFF1F3A66);
        }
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
