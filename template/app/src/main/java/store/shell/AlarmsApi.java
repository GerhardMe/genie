package store.shell;

import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.webkit.JavascriptInterface;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * genie.alarms (capability: alarms): a clock app's alarms, which ring with the app closed (see Alarms),
 * and other apps' requests to the phone's clock (set an alarm or timer, show alarms).
 */
final class AlarmsApi {
    private final MainActivity a;
    private volatile String request = "";
    private boolean askedNotifications;

    AlarmsApi(MainActivity activity) {
        a = activity;
    }

    /**
     * An alarm going off (from Alarms' notification) or another app asking the clock for something.
     * Shows the app over the lock screen for an alarm and tells the page: genie:alarm (then
     * genie.alarms.ringing()) or genie:intent (then genie.alarms.request()). False if it was neither.
     */
    boolean handle(Intent intent) {
        if (intent == null) return false;
        if (intent.hasExtra(Alarms.EXTRA_ID)) {
            intent.removeExtra(Alarms.EXTRA_ID);
            overLock(true);
            a.dispatch("alarm");
            return true;
        }
        String action = intent.getAction();
        if (action == null || !action.startsWith("android.intent.action.") || Intent.ACTION_MAIN.equals(action)) return false;
        try {
            JSONObject o = new JSONObject().put("action", action.substring("android.intent.action.".length()));
            Bundle x = intent.getExtras();
            if (x != null) {
                for (String k : new String[]{"android.intent.extra.alarm.HOUR", "android.intent.extra.alarm.MINUTES",
                        "android.intent.extra.alarm.LENGTH"}) {
                    if (x.containsKey(k)) o.put(k.substring(k.lastIndexOf('.') + 1).toLowerCase(), x.getInt(k));
                }
                String msg = x.getString("android.intent.extra.alarm.MESSAGE");
                if (msg != null) o.put("message", msg);
                o.put("skipUi", x.getBoolean("android.intent.extra.alarm.SKIP_UI", false));
                java.util.ArrayList<Integer> days = x.getIntegerArrayList("android.intent.extra.alarm.DAYS");
                if (days != null) o.put("days", new JSONArray(days));   // Calendar.SUNDAY = 1 … SATURDAY = 7
            }
            request = o.toString();
        } catch (JSONException e) {
            return false;
        }
        a.dispatch("intent");
        return true;
    }

    /** While an alarm rings: over the lock screen, the screen turned on and kept on (from the first moment,
     *  before the page has even loaded), until the alarm is stopped or snoozed. */
    private void overLock(boolean on) {
        a.setShowWhenLocked(on);
        a.setTurnScreenOn(on);
        if (on) a.getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        else a.getWindow().clearFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }

    /** Hands over the upcoming alarm moments, JSON [{id, at (epoch ms), label, kind?, text?}]. False if the system refused. */
    @JavascriptInterface
    public boolean set(String json) {
        return Alarms.set(a, json);
    }

    /** The alarm going off right now, JSON {id, at}, or "" if none. */
    @JavascriptInterface
    public String ringing() {
        SharedPreferences p = Alarms.prefs(a);
        String id = p.getString("ringing", null);
        if (id == null) return "";
        try {
            return new JSONObject().put("id", id).put("at", p.getLong("ringingAt", 0)).toString();
        } catch (JSONException e) {
            return "";
        }
    }

    /** The alarm was dismissed or snoozed: clears it, removes the notification, the lock screen comes back. */
    @JavascriptInterface
    public void done() {
        Alarms.done(a);
        a.runOnUiThread(() -> overLock(false));
    }

    /** What alarms need, JSON {notifications, fullScreen, exact}: true when allowed. */
    @JavascriptInterface
    public String access() {
        try {
            android.app.NotificationManager nm = a.getSystemService(android.app.NotificationManager.class);
            android.app.AlarmManager am = a.getSystemService(android.app.AlarmManager.class);
            return new JSONObject()
                    .put("notifications", nm.areNotificationsEnabled())
                    .put("fullScreen", Build.VERSION.SDK_INT < 34 || nm.canUseFullScreenIntent())
                    .put("exact", Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms())
                    .toString();
        } catch (Exception e) {
            return "{}";
        }
    }

    /** Asks for (or opens the settings page of) one of access()'s keys. */
    @JavascriptInterface
    public void fix(String which) {
        a.runOnUiThread(() -> {
            Uri pkg = Uri.parse("package:" + a.getPackageName());
            try {
                if ("notifications".equals(which)) {
                    if (Build.VERSION.SDK_INT >= 33 && a.checkSelfPermission("android.permission.POST_NOTIFICATIONS")
                            != PackageManager.PERMISSION_GRANTED && !askedNotifications) {
                        askedNotifications = true;
                        a.requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, MainActivity.NOTIFICATIONS);
                    } else {
                        a.startActivity(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                                .putExtra(Settings.EXTRA_APP_PACKAGE, a.getPackageName()));
                    }
                } else if ("fullScreen".equals(which) && Build.VERSION.SDK_INT >= 34) {
                    a.startActivity(new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, pkg));
                } else if ("exact".equals(which) && Build.VERSION.SDK_INT >= 31) {
                    a.startActivity(new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, pkg));
                }
            } catch (RuntimeException e) {
                a.startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, pkg));
            }
        });
    }

    /** What another app asked for (set alarm/timer, show alarms), JSON {action, hour, minutes, length, message, days, skipUi}, once. */
    @JavascriptInterface
    public String request() {
        String s = request;
        request = "";
        return s;
    }
}
