package store.shell;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.net.Uri;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;

/**
 * What a web app has saved: localStorage and IndexedDB, which only a page at the app's own address can read. So there is an empty page here
 * with only carry.js in it, and none of the app's own. What an app keeps natively isn't included: Time's alarms and widgets are made
 * from its page's settings, and the TV remote's key stays a secret (the new one is paired anew).
 */
final class HandOverData {
    private static final String AT = "https://" + MainActivity.HOST + "/__handover/";
    private static final String PAGE = "<!doctype html><script src=\"carry.js\"></script><script>"
            + "Carry.out(line => { if (!__handover.line(line)) throw new Error('stopped'); }).then(() => __handover.done(), e => __handover.failed(String(e && e.message || e)));</script>";

    private HandOverData() {
    }

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    static void write(Activity a, String caller, HandOver.Out out) {
        WebView web = new WebView(a);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(false);
        web.getSettings().setBlockNetworkLoads(true);
        web.addJavascriptInterface(new Object() {
            @JavascriptInterface
            public boolean line(String json) {
                try {
                    out.line(json);
                    return true;
                } catch (IOException e) {
                    out.failed(e);
                    return false;
                }
            }

            @JavascriptInterface
            public void done() { out.done(); }

            @JavascriptInterface
            public void failed(String why) { out.failed(new IOException(why)); }
        }, "__handover");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                try {
                    if (url.toString().equals(AT)) return new WebResourceResponse("text/html", "utf-8", new ByteArrayInputStream(PAGE.getBytes(StandardCharsets.UTF_8)));
                    if (url.toString().equals(AT + "carry.js")) return new WebResourceResponse("text/javascript", "utf-8", a.getAssets().open("carry.js"));
                } catch (IOException ignored) {
                }
                return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", null, new ByteArrayInputStream(new byte[0]));
            }

            @Override
            public boolean onRenderProcessGone(WebView view, android.webkit.RenderProcessGoneDetail detail) {
                out.failed(new IOException("the phone is short of memory"));
                return true;
            }
        });
        a.addContentView(web, new FrameLayout.LayoutParams(1, 1));
        web.loadUrl(AT);
    }
}
