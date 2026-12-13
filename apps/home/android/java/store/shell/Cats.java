package store.shell;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.graphics.Canvas;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * The ring's categories: their line icons (drawn in a 24-unit box, like the ring itself: thin, one
 * colour), which are on the ring, and which apps are in each. An app's categories are guessed (from
 * Android's app category and its name) until the owner sets them.
 */
final class Cats {
    static final class Cat {
        final String id, name;
        final String[] shapes;   // "p:<svg path, absolute M L H V C Z>", "c:cx,cy,r" (circle), "d:cx,cy,r" (dot), "r:l,t,r,b,radius"
        final String[] words;    // parts of package names that put an app here
        private Path stroke, fill;

        Cat(String id, String name, String[] shapes, String... words) {
            this.id = id;
            this.name = name;
            this.shapes = shapes;
            this.words = words;
        }

        /** Draws the icon centred at cx,cy, `size` px across. */
        void draw(Canvas c, float cx, float cy, float size, Paint line, Paint dot) {
            if (stroke == null) parse();
            float k = size / 24f;
            Matrix m = new Matrix();
            m.setScale(k, k);
            m.postTranslate(cx - size / 2f, cy - size / 2f);
            Path s = new Path(), f = new Path();
            stroke.transform(m, s);
            fill.transform(m, f);
            float w = line.getStrokeWidth();
            line.setStrokeWidth(w * k);
            c.drawPath(s, line);
            line.setStrokeWidth(w);
            c.drawPath(f, dot);
        }

        private void parse() {
            stroke = new Path();
            fill = new Path();
            for (String sh : shapes) {
                String body = sh.substring(2);
                switch (sh.charAt(0)) {
                    case 'p':
                        svg(stroke, body);
                        break;
                    case 'c': {
                        float[] v = nums(body);
                        stroke.addCircle(v[0], v[1], v[2], Path.Direction.CW);
                        break;
                    }
                    case 'd': {
                        float[] v = nums(body);
                        fill.addCircle(v[0], v[1], v[2], Path.Direction.CW);
                        break;
                    }
                    case 'r': {
                        float[] v = nums(body);
                        stroke.addRoundRect(new RectF(v[0], v[1], v[2], v[3]), v[4], v[4], Path.Direction.CW);
                        break;
                    }
                    default:
                }
            }
        }
    }

    /** Every category there is, in ring order. Icons are 24 units with a stroke of 1.6 (Home sets it). */
    /** The category held at the ring's middle. */
    static final String MIDDLE = "middle";

    static final Cat[] ALL = {
            new Cat("talk", "Communication", new String[]{"p:M6.5,16 L4.5,20 L10,16.5", "r:3,4,21,16.5,3.5"},
                    "signal", "molly", "whatsapp", "telegram", "messenger", "messaging", "sms", "mms", "dialer", "contacts",
                    "phone", "discord", "slack", "element", "threema", "session", "simplex", "briar", "jami", "teams", "zoom"),
            new Cat("money", "Economy", new String[]{"r:3,6,21,18,2", "p:M3,10 L21,10", "p:M6.5,14.5 L10.5,14.5"},
                    "vipps", "dnb", "bankid", "sparebank", "spare", "sbanken", "nordea", "handelsbanken", "bank", "pay", "wallet",
                    "finance", "money", "revolut", "paypal", "invest", "nordnet", "budget", "skatt", "tax"),
            // a train seen from the front, on its rails
            new Cat("travel", "Travel", new String[]{"r:6,3,18,16.5,3", "p:M6,10 L18,10", "d:9,13.5,1.1", "d:15,13.5,1.1",
                    "p:M9,16.5 L6.5,21", "p:M15,16.5 L17.5,21"},
                    "maps", "ruter", "entur", "vy.", "nsb", "skyss", "atb", "kolumbus", "transit", "train", "rail", "travel", "flight",
                    "airline", "booking", "airbnb", "uber", "taxi", "bolt", "osmand", "organicmaps", "navigat", "budapest"),
            new Cat("utility", "Utility", new String[]{"p:M4,7 L20,7", "p:M4,12 L20,12", "p:M4,17 L20,17",
                    "c:9,7,2", "c:15,12,2", "c:8,17,2"},
                    "settings", "documentsui", "files", "lamp", "scratchpad", "toolbox", "calc", "clock", "notes", "flashlight",
                    "torch", "scanner", "compass", "auditor", "backup", "keyboard", "authenticator", "otp", "time."),
            new Cat("media", "Media", new String[]{"r:4,3.5,20,20.5,2", "p:M8,3.5 V20.5 M16,3.5 V20.5 M4,8 H8 M4,12 H8 M4,16 H8 M16,8 H20 M16,12 H20 M16,16 H20"},
                    "video", "youtube", "newpipe", "netflix", "player", "vlc", "mpv", "nrk", "twitch", "music", "spotify",
                    "podcast", "radio", "tidal", "deezer", "antennapod", "camera", "gallery", "photo", "picture"),
            // a shield: Proton's apps are its private mail, calendar, drive, passwords and VPN
            new Cat("proton", "Proton", new String[]{"p:M12,3 L19.5,5.8 V11.5 C19.5,15.9 16.4,19.5 12,21 C7.6,19.5 4.5,15.9 4.5,11.5 V5.8 Z",
                    "d:12,11.5,1.6"},
                    "proton"),
            new Cat("games", "Games", new String[]{"r:4,4,20,20,3.5", "d:8.5,8.5,1.3", "d:12,12,1.3", "d:15.5,15.5,1.3"},
                    "game", "games", "chess", "puzzle", "sudoku", "solitaire", "anthill", "displaced"),
            new Cat("reading", "Reading", new String[]{
                    "p:M12,6.5 C9,4.8 5.5,4.8 3,5.8 L3,19 C5.5,18 9,18 12,19.5 C15,18 18.5,18 21,19 L21,5.8 C18.5,4.8 15,4.8 12,6.5 Z",
                    "p:M12,6.5 L12,19.5"},
                    "book", "kindle", "reader", "read", "epub", "pdf", "library", "comic", "manga", "wiki"),
            new Cat("health", "Health", new String[]{
                    "p:M12,20 C5.5,15.5 3,12 3,8.8 C3,6.1 5,4 7.6,4 C9.5,4 11,5.1 12,6.8 C13,5.1 14.5,4 16.4,4 C19,4 21,6.1 21,8.8 C21,12 18.5,15.5 12,20 Z"},
                    "health", "fit", "step", "workout", "sleep", "meditat", "yoga", "medic", "helse", "period", "cycle"),
            new Cat("shopping", "Shopping", new String[]{"r:5,8,19,20.5,1.5", "p:M9,8 L9,6.8 C9,3.4 15,3.4 15,6.8 L15,8"},
                    "shop", "amazon", "ebay", "finn", "market", "aliexpress", "coop", "rema", "kiwi", "ikea"),
            new Cat("mail", "Mail", new String[]{"r:3,6,21,18,2", "p:M3.5,7 L12,13 L20.5,7"},
                    "mail", "gmail", "k9", "thunderbird", "tuta", "outlook", "fairemail"),
            new Cat("news", "News", new String[]{"r:4,4,20,20,2", "p:M7.5,8.5 L16.5,8.5", "p:M7.5,12 L16.5,12", "p:M7.5,15.5 L13,15.5"},
                    "news", "rss", "feed", "vg.", "aftenposten", "guardian", "bbc", "reddit", "lemmy"),
            new Cat("food", "Food", new String[]{"p:M8,3 L8,21", "p:M5,3 L5,8 C5,10.5 11,10.5 11,8 L11,3",
                    "p:M16.5,21 L16.5,3 C19,4.5 19.5,8 19.5,11 L16.5,12"},
                    "food", "recipe", "taters", "foodora", "wolt", "restaurant", "cook", "delivery"),
            // the ring's middle (held), not a place on it: a globe, for the browsers (and Claude)
            new Cat("middle", "Middle", new String[]{"c:12,12,9", "p:M12,3 C8.5,6 8.5,18 12,21 M12,3 C15.5,6 15.5,18 12,21 M3,12 H21"},
                    "browser", "firefox", "fennec", "chrome", "chromium", "vanadium", "brave", "duckduckgo", "cromite",
                    "claude", "anthropic"),
    };
    static final String[] DEFAULT_RING = {"talk", "money", "travel", "utility", "media", "proton"};
    /** Categories that were merged into others: an app's saved choice of an old one counts for the new. */
    private static final Map<String, String> RENAMED = new HashMap<>();

    static {
        RENAMED.put("social", "talk");
        RENAMED.put("finance", "money");
        RENAMED.put("tools", "utility");
        RENAMED.put("photos", "media");
        RENAMED.put("music", "media");
        RENAMED.put("maps", "travel");
    }

    static Cat get(String id) {
        for (Cat c : ALL) if (c.id.equals(id)) return c;
        return null;
    }

    // ------------------------------------------------------------------ what is on the ring, and which apps

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("cats", Context.MODE_PRIVATE);
    }

    /** The categories on the ring, in ring order. */
    static List<Cat> ring(Context c) {
        String saved = prefs(c).getString("ring2", null);   // (ring2: the six of today; the eight before are forgotten)
        Set<String> on = new LinkedHashSet<>(Arrays.asList(saved == null ? DEFAULT_RING : saved.split(",")));
        List<Cat> out = new ArrayList<>();
        for (Cat cat : ALL) if (on.contains(cat.id) && !cat.id.equals(MIDDLE)) out.add(cat);
        return out;
    }

    static void setRing(Context c, List<String> ids) {
        prefs(c).edit().putString("ring2", String.join(",", ids)).putInt("rev", rev(c) + 1).apply();
    }

    /** Goes up with every change, so Home knows to look again. */
    static int rev(Context c) {
        return prefs(c).getInt("rev", 0);
    }

    /** An app's categories (its component, flattened): the owner's choice, else a guess. */
    static Set<String> of(Context c, String component, String pkg, PackageManager pm) {
        String saved = prefs(c).getString("app:" + component, null);
        if (saved == null) return guess(pkg, pm);
        Set<String> out = new LinkedHashSet<>();
        if (!saved.isEmpty()) for (String id : saved.split(",")) out.add(RENAMED.getOrDefault(id, id));
        return out;
    }

    static void set(Context c, String component, Set<String> ids) {
        prefs(c).edit().putString("app:" + component, String.join(",", ids)).putInt("rev", rev(c) + 1).apply();
    }

    private static Set<String> guess(String pkg, PackageManager pm) {
        Set<String> out = new LinkedHashSet<>();
        String p = pkg.toLowerCase(Locale.ROOT);
        try {
            ApplicationInfo ai = pm.getApplicationInfo(pkg, 0);
            switch (ai.category) {
                case ApplicationInfo.CATEGORY_GAME: out.add("games"); break;
                case ApplicationInfo.CATEGORY_AUDIO: out.add("media"); break;
                case ApplicationInfo.CATEGORY_VIDEO: out.add("media"); break;
                case ApplicationInfo.CATEGORY_IMAGE: out.add("media"); break;
                case ApplicationInfo.CATEGORY_SOCIAL: out.add("talk"); break;
                case ApplicationInfo.CATEGORY_NEWS: out.add("news"); break;
                case ApplicationInfo.CATEGORY_MAPS: out.add("travel"); break;
                case ApplicationInfo.CATEGORY_PRODUCTIVITY: out.add("work"); break;
                default:
            }
        } catch (PackageManager.NameNotFoundException ignored) {
        }
        // the app's own name (the part after the publisher) says the most; the rest only if that found nothing
        String[] parts = p.split("\\.");
        String last = parts[parts.length - 1] + ".";
        for (Cat cat : ALL) for (String w : cat.words) if (last.contains(w)) out.add(cat.id);
        if (out.isEmpty()) for (Cat cat : ALL) for (String w : cat.words) if ((p + ".").contains(w)) out.add(cat.id);
        if (p.contains("proton")) out.add("proton");   // all of Proton's apps (ch.protonmail…, me.proton…), whatever else they are
        return out;
    }

    /** Every category's apps (components, flattened), for the apps given as {component, package}. */
    static Map<String, List<String>> members(Context c, List<String[]> apps, PackageManager pm) {
        Map<String, List<String>> out = new HashMap<>();
        for (Cat cat : ALL) out.put(cat.id, new ArrayList<>());
        for (String[] a : apps) {
            for (String id : of(c, a[0], a[1], pm)) {
                List<String> l = out.get(id);
                if (l != null) l.add(a[0]);
            }
        }
        return out;
    }

    // ------------------------------------------------------------------ a small SVG path reader

    private static float[] nums(String s) {
        String[] parts = s.trim().split("[ ,]+");
        float[] v = new float[parts.length];
        for (int i = 0; i < parts.length; i++) v[i] = Float.parseFloat(parts[i]);
        return v;
    }

    /** Absolute M, L, H, V, C and Z, numbers separated by commas or spaces. */
    private static void svg(Path path, String d) {
        List<String> tokens = new ArrayList<>();
        StringBuilder num = new StringBuilder();
        for (char ch : d.toCharArray()) {
            if (Character.isLetter(ch)) {
                if (num.length() > 0) tokens.add(num.toString());
                num.setLength(0);
                tokens.add(String.valueOf(ch));
            } else if (ch == ',' || ch == ' ') {
                if (num.length() > 0) tokens.add(num.toString());
                num.setLength(0);
            } else {
                num.append(ch);
            }
        }
        if (num.length() > 0) tokens.add(num.toString());
        char cmd = 'M';
        float x = 0, y = 0;
        int i = 0;
        while (i < tokens.size()) {
            String t = tokens.get(i);
            if (Character.isLetter(t.charAt(0))) {
                cmd = t.charAt(0);
                i++;
                if (cmd == 'Z') {
                    path.close();
                    continue;
                }
            }
            switch (cmd) {
                case 'M':
                    x = f(tokens, i);
                    y = f(tokens, i + 1);
                    path.moveTo(x, y);
                    i += 2;
                    cmd = 'L';   // further pairs are lines
                    break;
                case 'L':
                    x = f(tokens, i);
                    y = f(tokens, i + 1);
                    path.lineTo(x, y);
                    i += 2;
                    break;
                case 'H':
                    x = f(tokens, i);
                    path.lineTo(x, y);
                    i += 1;
                    break;
                case 'V':
                    y = f(tokens, i);
                    path.lineTo(x, y);
                    i += 1;
                    break;
                case 'C':
                    path.cubicTo(f(tokens, i), f(tokens, i + 1), f(tokens, i + 2), f(tokens, i + 3),
                            f(tokens, i + 4), f(tokens, i + 5));
                    x = f(tokens, i + 4);
                    y = f(tokens, i + 5);
                    i += 6;
                    break;
                default:
                    i++;
            }
        }
    }

    private static float f(List<String> t, int i) {
        return Float.parseFloat(t.get(i));
    }
}
