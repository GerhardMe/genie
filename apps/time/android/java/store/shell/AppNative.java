package store.shell;

import android.app.Activity;
import android.webkit.WebView;

/**
 * Time's own native part, called by the shell (MainActivity) when the page is set up:
 * the home-screen clocks' settings reach ClockWidget and AnalogWidget as window.__timeWidget.
 */
public final class AppNative {
    private AppNative() {
    }

    public static void attach(Activity activity, WebView web) {
        web.addJavascriptInterface(new ClockWidget.Api(activity), "__timeWidget");
    }
}
