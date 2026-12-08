package store.genie;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.provider.Settings;
import android.telephony.TelephonyManager;

import java.io.InterruptedIOException;
import java.net.ConnectException;
import java.net.NoRouteToHostException;
import java.net.SocketException;
import java.net.UnknownHostException;
import javax.net.ssl.SSLException;

/** Why there's no usable internet, in words a person understands. */
final class Net {
    enum Problem {
        NONE(null, null),
        AIRPLANE("Airplane mode is on", "Turn off airplane mode or connect to Wi-Fi, then try again."),
        ROAMING("You're roaming", "Mobile data roaming is off, so Genie can't download anything. Connect to Wi-Fi, or turn on data roaming if you don't mind the cost."),
        OFFLINE("No internet connection", "Connect to Wi-Fi or turn on mobile data, then try again."),
        NO_INTERNET("Connected, but no internet", "The network you're on isn't reaching the internet. If it's Wi-Fi that needs a sign-in page (hotels, trains, cafés), open it and sign in first.");

        final String title, message;
        Problem(String title, String message) { this.title = title; this.message = message; }
    }

    private Net() {}

    static Problem check(Context ctx) {
        ConnectivityManager cm = ctx.getSystemService(ConnectivityManager.class);
        Network n = cm == null ? null : cm.getActiveNetwork();
        NetworkCapabilities caps = n == null ? null : cm.getNetworkCapabilities(n);
        if (caps != null && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)) {
            return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED) ? Problem.NONE : Problem.NO_INTERNET;
        }
        if (Settings.Global.getInt(ctx.getContentResolver(), Settings.Global.AIRPLANE_MODE_ON, 0) != 0) return Problem.AIRPLANE;
        try {
            TelephonyManager tm = ctx.getSystemService(TelephonyManager.class);
            if (tm != null && tm.isNetworkRoaming()) return Problem.ROAMING;
        } catch (RuntimeException ignored) { }
        return Problem.OFFLINE;
    }

    /** A short, friendly reason for a failed download or sync. */
    static String explain(Context ctx, Exception e) {
        Problem p = check(ctx);
        if (p != Problem.NONE) return p.title + ".";
        if (e instanceof UnknownHostException || e instanceof ConnectException || e instanceof NoRouteToHostException)
            return "Couldn't reach the store. Check your connection and try again.";
        if (e instanceof InterruptedIOException || e instanceof SocketException)
            return "The connection dropped. Try again.";
        if (e instanceof SSLException)
            return "Couldn't connect securely. If you're on public Wi-Fi, sign in to it first.";
        String m = e.getMessage();
        return m != null ? m : e.toString();
    }
}
