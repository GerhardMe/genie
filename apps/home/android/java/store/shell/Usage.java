package store.shell;

import android.content.Context;
import android.content.SharedPreferences;

import java.util.HashMap;
import java.util.Map;

/**
 * How much each app is used, counted by Home itself (each open from the page, the ring or the list):
 * a score that goes up by one per open and halves every two weeks, so it follows what is used now.
 * No permission needed, nothing sent anywhere.
 */
final class Usage {
    private static final double HALF_LIFE = 14 * 86_400_000d;

    private Usage() {
    }

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("usage", Context.MODE_PRIVATE);
    }

    static void opened(Context c, String component) {
        SharedPreferences p = prefs(c);
        long now = System.currentTimeMillis();
        double score = decayed(p.getFloat("s:" + component, 0), p.getLong("t:" + component, now), now) + 1;
        p.edit().putFloat("s:" + component, (float) score).putLong("t:" + component, now).apply();
    }

    /** Every app's score now. */
    static Map<String, Double> scores(Context c) {
        Map<String, Double> out = new HashMap<>();
        long now = System.currentTimeMillis();
        Map<String, ?> all = prefs(c).getAll();
        for (Map.Entry<String, ?> e : all.entrySet()) {
            if (!e.getKey().startsWith("s:") || !(e.getValue() instanceof Float)) continue;
            String k = e.getKey().substring(2);
            Object t = all.get("t:" + k);
            out.put(k, decayed((Float) e.getValue(), t instanceof Long ? (Long) t : now, now));
        }
        return out;
    }

    private static double decayed(double score, long then, long now) {
        return score * Math.pow(0.5, Math.max(0, now - then) / HALF_LIFE);
    }
}
