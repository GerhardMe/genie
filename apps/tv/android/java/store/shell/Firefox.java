package store.shell;

import android.app.Activity;
import android.app.PendingIntent;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;

import java.util.ArrayList;

/**
 * The owner's own Firefox, with its logins and extensions, over the app as a "custom tab": Back returns here, and its
 * toolbar has a TV button (TvButton). The names are those of androidx.browser, which this app does without.
 */
final class Firefox {
    private static final String[] APPS = {"org.mozilla.firefox", "org.mozilla.fennec_fdroid", "org.ironfoxoss.ironfox",
            "org.mozilla.firefox_beta", "org.mozilla.fenix"};
    private static final String EXTRA = "android.support.customtabs.extra.", ACTION = "android.support.customtabs.customaction.";

    private Firefox() {
    }

    /** False if there is no Firefox on the phone. */
    static boolean open(Activity a, String url) {
        Uri u = Uri.parse(url);
        if (u.getHost() == null || !("https".equals(u.getScheme()) || "http".equals(u.getScheme()))) return false;
        // mutable: Firefox adds the address of the page that is open when the button is tapped
        PendingIntent toTv = PendingIntent.getBroadcast(a, 0, new Intent(a, TvButton.class),
                PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0));

        Bundle session = new Bundle();
        session.putBinder(EXTRA + "SESSION", null);   // this is what makes it a custom tab
        Bundle button = new Bundle();
        button.putInt(ACTION + "ID", 0);
        button.putParcelable(ACTION + "ICON", icon(a.getResources().getDisplayMetrics().density));
        button.putString(ACTION + "DESCRIPTION", "Show on the TV");
        button.putParcelable(ACTION + "PENDING_INTENT", toTv);
        Bundle item = new Bundle();
        item.putString(ACTION + "MENU_ITEM_TITLE", "Show on the TV");
        item.putParcelable(ACTION + "PENDING_INTENT", toTv);
        ArrayList<Bundle> menu = new ArrayList<>();
        menu.add(item);

        Intent i = new Intent(Intent.ACTION_VIEW, u)
                .putExtras(session)
                .putExtra(EXTRA + "ACTION_BUTTON_BUNDLE", button)
                .putExtra(EXTRA + "TINT_ACTION_BUTTON", true)
                .putParcelableArrayListExtra(EXTRA + "MENU_ITEMS", menu);
        for (String app : APPS) {
            try {
                a.startActivity(i.setPackage(app));
                return true;
            } catch (ActivityNotFoundException | SecurityException ignored) {
            }
        }
        return false;
    }

    /** A TV with a play sign, 24dp; Firefox gives it the colour of its toolbar. */
    private static Bitmap icon(float density) {
        int size = Math.round(24 * density);
        Bitmap b = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(b);
        c.scale(size / 24f, size / 24f);
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        p.setColor(Color.WHITE);
        Path play = new Path();
        play.moveTo(10, 8);
        play.lineTo(10, 14);
        play.lineTo(15, 11);
        play.close();
        c.drawPath(play, p);
        p.setStyle(Paint.Style.STROKE);
        p.setStrokeWidth(2);
        p.setStrokeCap(Paint.Cap.ROUND);
        c.drawRoundRect(3, 4, 21, 18, 2, 2, p);
        c.drawLine(8.5f, 21, 15.5f, 21, p);
        return b;
    }
}
