package store.shell;

import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;

/**
 * What the ring's middle does, tapped and held: the recent apps, its circle of apps (the browsers to
 * start), all apps, search, the notifications, one app of the owner's choice, or nothing. Kept with the
 * categories, so a change there tells Home to look again (Cats.rev).
 */
final class Middle {
    static final String RECENTS = "recents", CIRCLE = "circle", DRAWER = "drawer", SEARCH = "search",
            SHADE = "shade", APP = "app", NONE = "none";
    static final String[] ACTIONS = {RECENTS, CIRCLE, DRAWER, SEARCH, SHADE, APP, NONE};
    static final String[] NAMES = {"Recent apps", "Circle of apps", "All apps", "Search", "Notifications", "An app", "Nothing"};

    private Middle() {
    }

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("cats", Context.MODE_PRIVATE);
    }

    /** What a tap does (held: what holding does). */
    static String action(Context c, boolean held) {
        String v = prefs(c).getString(held ? "middleHold" : "middleTap", null);
        for (String a : ACTIONS) if (a.equals(v)) return a;
        return held ? CIRCLE : RECENTS;
    }

    /** The app a tap (or hold) opens, when its action is APP; null if none was chosen. */
    static ComponentName app(Context c, boolean held) {
        String v = prefs(c).getString(held ? "middleHoldApp" : "middleTapApp", null);
        return v == null ? null : ComponentName.unflattenFromString(v);
    }

    static void set(Context c, boolean held, String action, ComponentName app) {
        SharedPreferences p = prefs(c);
        SharedPreferences.Editor e = p.edit().putString(held ? "middleHold" : "middleTap", action);
        if (app != null) e.putString(held ? "middleHoldApp" : "middleTapApp", app.flattenToString());
        e.putInt("rev", p.getInt("rev", 0) + 1).apply();   // Cats.rev: Home looks again
    }

    static String name(String action) {
        for (int i = 0; i < ACTIONS.length; i++) if (ACTIONS[i].equals(action)) return NAMES[i];
        return action;
    }
}
