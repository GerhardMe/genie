package store.genie;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;

final class Notify {
    private static final String CHANNEL = "store";

    private static NotificationManager nm(Context ctx) {
        NotificationManager nm = ctx.getSystemService(NotificationManager.class);
        nm.createNotificationChannel(new NotificationChannel(CHANNEL,
                ctx.getString(R.string.app_name) + " updates", NotificationManager.IMPORTANCE_DEFAULT));
        return nm;
    }

    private static void post(Context ctx, int id, String title, String text) {
        Intent open = new Intent(ctx, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        PendingIntent pi = PendingIntent.getActivity(ctx, 0, open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification n = new Notification.Builder(ctx, CHANNEL)
                .setSmallIcon(android.R.drawable.stat_sys_download_done)
                .setContentTitle(title)
                .setContentText(text)
                .setContentIntent(pi)
                .setAutoCancel(true)
                .build();
        try {
            nm(ctx).notify(id, n);
        } catch (SecurityException ignored) { // notifications not allowed
        }
    }

    static void updated(Context ctx, String name) {
        post(ctx, ("u" + name).hashCode(), name + " was updated", "Installed automatically");
    }

    static void needsConfirmation(Context ctx, String name) {
        post(ctx, ("c" + name).hashCode(), "Update ready: " + name, "Tap to open " + ctx.getString(R.string.app_name) + " and update");
    }

    static void newApps(Context ctx, String names, int count) {
        post(ctx, 1, count == 1 ? "New app: " + names : count + " new apps", names);
    }

    static void updatesAvailable(Context ctx, int count) {
        post(ctx, 2, count == 1 ? "1 update available" : count + " updates available", "Tap to update");
    }
}
