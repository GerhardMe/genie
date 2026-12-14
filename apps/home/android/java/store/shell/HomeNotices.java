package store.shell;

import android.content.ComponentName;
import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;

import java.util.Collections;
import java.util.HashSet;
import java.util.Set;

/**
 * Which apps have notifications waiting, for the dots on their icons in the ring's circles. Android
 * hands this to an app only as a notification listener the owner switches on (Settings → Notification
 * access); it keeps nothing but the apps' package names, in memory.
 */
public final class HomeNotices extends NotificationListenerService {
    private static volatile Set<String> waiting = Collections.emptySet();
    private static volatile boolean connected;
    private static Runnable changed;
    private static final Handler main = new Handler(Looper.getMainLooper());

    /** The apps with a notification the owner can clear (not the ongoing ones: music, a running timer). */
    static Set<String> waiting() {
        return waiting;
    }

    /** Called on the main thread whenever the set changes (Home redraws). */
    static void onChange(Runnable r) {
        changed = r;
    }

    static boolean allowed(Context c) {
        ComponentName me = new ComponentName(c, HomeNotices.class);
        try {
            android.app.NotificationManager nm = c.getSystemService(android.app.NotificationManager.class);
            if (nm != null) return nm.isNotificationListenerAccessGranted(me);
        } catch (RuntimeException ignored) {
        }
        String on = Settings.Secure.getString(c.getContentResolver(), "enabled_notification_listeners");
        return on != null && on.contains(me.flattenToString());
    }

    /** Android's switch for Home's notification access: straight to it where Android can (11+), else the list. */
    static void openSettings(Context c) {
        android.content.Intent i = new android.content.Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS);
        if (android.os.Build.VERSION.SDK_INT >= 30) {
            i = new android.content.Intent(Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS)
                    .putExtra(Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME,
                            new ComponentName(c, HomeNotices.class).flattenToString());
        }
        i.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            c.startActivity(i);
        } catch (RuntimeException e) {   // no detail page: the list
            try {
                c.startActivity(new android.content.Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)
                        .addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK));
            } catch (RuntimeException ignored) {
            }
        }
    }

    /** Whether Android has the listener running now (allowed, and bound). */
    static boolean connected() {
        return connected;
    }

    /**
     * Allowed but not running (Android sometimes leaves a listener unbound after an update or a crash):
     * asks Android to bind it again. Called whenever Home comes to the front.
     */
    static void rebind(Context c) {
        if (connected || !allowed(c)) return;
        try {
            requestRebind(new ComponentName(c, HomeNotices.class));
        } catch (RuntimeException ignored) {
        }
    }

    @Override
    public void onListenerConnected() {
        connected = true;
        refresh();
    }

    @Override
    public void onListenerDisconnected() {
        connected = false;
        waiting = Collections.emptySet();
        tell();
    }

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        refresh();
    }

    @Override
    public void onNotificationRemoved(StatusBarNotification sbn) {
        refresh();
    }

    private void refresh() {
        Set<String> now = new HashSet<>();
        try {
            StatusBarNotification[] all = getActiveNotifications();
            if (all != null) for (StatusBarNotification n : all) if (n.isClearable()) now.add(n.getPackageName());
        } catch (RuntimeException ignored) {   // not connected (any more)
        }
        if (now.equals(waiting)) return;
        waiting = Collections.unmodifiableSet(now);
        tell();
    }

    private static void tell() {
        main.post(() -> {
            if (changed != null) changed.run();
        });
    }
}
