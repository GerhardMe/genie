package store.shell;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** TV's own native part, called by the shell when the page is set up: window.__tv, the way to the lab and the browser. */
public final class AppNative {
    private AppNative() {
    }

    public static void attach(Activity activity, WebView web) {
        web.addJavascriptInterface(new Api(activity, web), "__tv");
    }

    /** Answers go to window.__tvReply(id, code, json); what happens in the browser to window.__tvEvent(name, json). */
    static final class Api {
        private final Activity a;
        private final WebView web;
        private final Browser browser;
        private final ExecutorService calls = Executors.newFixedThreadPool(3);
        private final ExecutorService inputs = Executors.newSingleThreadExecutor();   // in the order they came

        Api(Activity activity, WebView web) {
            a = activity;
            this.web = web;
            browser = new Browser(activity, web, this);
        }

        private void js(String code) {
            a.runOnUiThread(() -> {
                if (!a.isDestroyed()) web.evaluateJavascript(code, null);
            });
        }

        private void reply(int id, Lab.Answer r) {
            js("window.__tvReply(" + id + "," + r.code + "," + JSONObject.quote(r.body) + ")");
        }

        void event(String name, JSONObject data) {
            js("window.__tvEvent(" + JSONObject.quote(name) + "," + JSONObject.quote(data.toString()) + ")");
        }

        @JavascriptInterface
        public String state() {
            try {
                return new JSONObject().put("paired", Lab.paired(a)).put("host", Lab.host(a)).toString();
            } catch (JSONException e) {
                return "{}";
            }
        }

        /** Does this app's traffic go into a VPN (see Lab.vpn)? */
        @JavascriptInterface
        public boolean vpn() {
            return Lab.vpn();
        }

        /** Android's list of VPNs; an app can't open another app's split tunneling. */
        @JavascriptInterface
        public void vpnSettings() {
            a.runOnUiThread(() -> {
                try {
                    a.startActivity(new Intent(Settings.ACTION_VPN_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                } catch (ActivityNotFoundException ignored) {
                }
            });
        }

        @JavascriptInterface
        public void call(int id, String path, String json) {
            calls.execute(() -> reply(id, Lab.call(a, path, json)));
        }

        @JavascriptInterface
        public void input(int id, String json) {
            inputs.execute(() -> reply(id, Lab.call(a, "/input", json)));
        }

        @JavascriptInterface
        public void pairStart(int id, String host) {
            calls.execute(() -> reply(id, Lab.pairStart(host)));
        }

        @JavascriptInterface
        public void pairFinish(int id, String host, String code) {
            calls.execute(() -> reply(id, Lab.pairFinish(a, host, code, Build.MODEL)));
        }

        @JavascriptInterface
        public void forget() {
            Lab.forget(a);
        }

        /** Open the phone's Spotify app, at a search if there is one; its web player does not work in a browser inside an app. */
        @JavascriptInterface
        public void spotifyApp(int id, String search) {
            Uri to = Uri.parse(search.isEmpty() ? "spotify:" : "spotify:search:" + Uri.encode(search));
            a.runOnUiThread(() -> {
                try {
                    a.startActivity(new Intent(Intent.ACTION_VIEW, to).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                    reply(id, new Lab.Answer(200, "{}"));
                } catch (ActivityNotFoundException e) {
                    reply(id, new Lab.Answer(-1, "{\"error\":\"The Spotify app is not on this phone\"}"));
                }
            });
        }

        /** Open a page in the owner's Firefox, with a TV button; -1 if there is none on the phone. */
        @JavascriptInterface
        public void firefox(int id, String url) {
            a.runOnUiThread(() -> reply(id, new Lab.Answer(Firefox.open(a, url) ? 200 : -1, "{}")));
        }

        /** Show the browser between two heights of the page (CSS px from its top and bottom). */
        @JavascriptInterface
        public void browserShow(float top, float bottom) {
            a.runOnUiThread(() -> browser.show(top, bottom));
        }

        @JavascriptInterface
        public void browserHide() {
            a.runOnUiThread(browser::hide);
        }

        @JavascriptInterface
        public void browserOpen(String url) {
            a.runOnUiThread(() -> browser.open(url));
        }

        /** One page back; false if there is none. */
        @JavascriptInterface
        public boolean browserBack() {
            return browser.back();
        }
    }
}
