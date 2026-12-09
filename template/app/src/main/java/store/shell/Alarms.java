package store.shell;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Alarms for apps with the alarms capability in app.yml (a clock app).
 *
 * The page hands over a list of upcoming moments ({id, at, label, kind}, at = epoch ms) with
 * genie.alarms.set(). The earliest one still in the future is given to AlarmManager.setAlarmClock,
 * which wakes the phone even in Doze and shows the next alarm on the lock screen. When it goes off,
 * this receiver posts a full-screen notification that opens the app over the lock screen with the
 * alarm's id; the page then does the ringing (sound, light) itself. The list is kept, so the next
 * one is armed again right away, and after a reboot, a clock change or an update.
 * An entry with kind "notify" only posts a plain notification (e.g. a bedtime reminder).
 */
public class Alarms extends BroadcastReceiver {
    static final String ACTION_FIRE = "store.shell.ALARM_FIRE";
    static final String EXTRA_ID = "genie_alarm";
    static final String CHANNEL = "alarms";
    static final int NOTIFICATION = 7301;
    private static final String PREFS = "genie_alarms";

    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    /** Stores the page's list and arms the earliest future entry. False if the system refused. */
    static boolean set(Context c, String json) {
        prefs(c).edit().putString("list", json == null ? "[]" : json).apply();
        return arm(c);
    }

    static boolean arm(Context c) {
        AlarmManager am = c.getSystemService(AlarmManager.class);
        PendingIntent fire = PendingIntent.getBroadcast(c, 1,
                new Intent(c, Alarms.class).setAction(ACTION_FIRE),
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        am.cancel(fire);
        JSONObject next = next(c, System.currentTimeMillis());
        if (next == null) {
            prefs(c).edit().remove("armed").remove("armedAt").apply();
            return true;
        }
        long at = next.optLong("at");
        prefs(c).edit().putString("armed", next.optString("id")).putLong("armedAt", at).apply();
        PendingIntent show = PendingIntent.getActivity(c, 2,
                new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        try {
            am.setAlarmClock(new AlarmManager.AlarmClockInfo(at, show), fire);
            return true;
        } catch (SecurityException e) {
            return false;
        }
    }

    /** The earliest entry after `now`, or null. */
    static JSONObject next(Context c, long now) {
        JSONObject best = null;
        try {
            JSONArray arr = new JSONArray(prefs(c).getString("list", "[]"));
            for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.optJSONObject(i);
                if (o == null) continue;
                long at = o.optLong("at");
                if (at > now && (best == null || at < best.optLong("at"))) best = o;
            }
        } catch (org.json.JSONException ignored) {
        }
        return best;
    }

    @Override
    public void onReceive(Context c, Intent intent) {
        String action = intent.getAction();
        if (ACTION_FIRE.equals(action)) {
            SharedPreferences p = prefs(c);
            String id = p.getString("armed", "");
            long at = p.getLong("armedAt", System.currentTimeMillis());
            JSONObject e = entry(c, id, at);
            String label = e == null ? "" : e.optString("label", "");
            if (e != null && "notify".equals(e.optString("kind"))) {
                arm(c);
                remind(c, label, e.optString("text", ""));
                return;
            }
            p.edit().putString("ringing", id).putLong("ringingAt", at).apply();
            arm(c);   // the next one, so a repeating alarm keeps going even if the page never opens
            ring(c, id, label);
        } else {
            arm(c);   // boot, clock or time zone change, app update
        }
    }

    private static JSONObject entry(Context c, String id, long at) {
        try {
            JSONArray arr = new JSONArray(prefs(c).getString("list", "[]"));
            for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.optJSONObject(i);
                if (o != null && id.equals(o.optString("id")) && o.optLong("at") == at) return o;
            }
        } catch (org.json.JSONException ignored) {
        }
        return null;
    }

    /** A plain notification (default sound), e.g. "Time for bed". Tapping it opens the app. */
    static void remind(Context c, String title, String text) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        nm.createNotificationChannel(new NotificationChannel("reminders", "Reminders", NotificationManager.IMPORTANCE_DEFAULT));
        PendingIntent pi = PendingIntent.getActivity(c, 4,
                new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification n = new Notification.Builder(c, "reminders")
                .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
                .setContentTitle(title == null || title.isEmpty() ? c.getApplicationInfo().loadLabel(c.getPackageManager()) : title)
                .setContentText(text)
                .setCategory(Notification.CATEGORY_REMINDER)
                .setAutoCancel(true)
                .setContentIntent(pi)
                .build();
        try {
            nm.notify(NOTIFICATION + 1, n);
        } catch (SecurityException ignored) {
        }
    }

    /** Full-screen notification: opens the app over the lock screen (or a heads-up if the phone is in use). */
    static void ring(Context c, String id, String label) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        NotificationChannel ch = new NotificationChannel(CHANNEL, "Alarms", NotificationManager.IMPORTANCE_HIGH);
        ch.setSound(null, null);   // the app makes the sound itself, gradually
        ch.enableVibration(false);
        ch.setBypassDnd(true);
        ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(ch);
        Intent open = new Intent(c, MainActivity.class).putExtra(EXTRA_ID, id)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_NO_USER_ACTION);
        PendingIntent pi = PendingIntent.getActivity(c, 3, open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        CharSequence app = c.getApplicationInfo().loadLabel(c.getPackageManager());
        Notification n = new Notification.Builder(c, CHANNEL)
                .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
                .setContentTitle(label == null || label.isEmpty() ? app : label)
                .setContentText("Tap to open")
                .setCategory(Notification.CATEGORY_ALARM)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setOngoing(true)
                .setAutoCancel(true)
                .setContentIntent(pi)
                .setFullScreenIntent(pi, true)
                .build();
        try {
            nm.notify(NOTIFICATION, n);
        } catch (SecurityException ignored) {   // notifications not allowed: the page warns about it
        }
    }

    static void done(Context c) {
        prefs(c).edit().remove("ringing").remove("ringingAt").apply();
        c.getSystemService(NotificationManager.class).cancel(NOTIFICATION);
    }
}
