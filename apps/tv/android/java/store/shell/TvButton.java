package store.shell;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Handler;
import android.os.Looper;
import android.widget.Toast;

/** The TV button in Firefox's toolbar (Firefox.java): the page that is open there opens on the TV. */
public class TvButton extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        String url = intent.getDataString();
        if (url == null) return;
        Context app = context.getApplicationContext();
        PendingResult running = goAsync();
        new Thread(() -> {
            String said = Lab.open(app, url);
            new Handler(Looper.getMainLooper()).post(() -> {
                Toast.makeText(app, said, Toast.LENGTH_SHORT).show();
                running.finish();
            });
        }).start();
    }
}
