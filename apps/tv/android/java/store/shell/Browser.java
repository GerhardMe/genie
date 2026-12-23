package store.shell;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.graphics.Bitmap;
import android.net.Uri;
import android.view.View;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import org.json.JSONException;
import org.json.JSONObject;

/**
 * The other way to browse, next to Firefox (Firefox.java): a browser over the middle of the app's page, which draws the bars around it. YouTube and most sites refuse to be a
 * frame in a page, so it is a WebView of its own. The sites get no way into the app: it only watches where they go, and
 * a YouTube video that is tapped goes to the TV instead of opening here.
 */
final class Browser {
    private final Activity a;
    private final WebView page;
    private final AppNative.Api api;
    private WebView web;              // made when it is first used
    private volatile boolean canBack;
    private String sent;              // the video that was just sent

    Browser(Activity activity, WebView page, AppNative.Api api) {
        a = activity;
        this.page = page;
        this.api = api;
    }

    void show(float top, float bottom) {
        make();
        float d = a.getResources().getDisplayMetrics().density;
        FrameLayout.LayoutParams p = new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT);
        p.topMargin = Math.round(top * d);
        p.bottomMargin = Math.round(bottom * d);
        web.setLayoutParams(p);
        if (web.getVisibility() != View.VISIBLE) {
            web.setVisibility(View.VISIBLE);
            web.onResume();
        }
    }

    void hide() {
        if (web == null || web.getVisibility() != View.VISIBLE) return;
        web.setVisibility(View.GONE);
        web.onPause();
        page.requestFocus();
    }

    void open(String url) {
        Uri u = Uri.parse(url);
        if (!isWeb(u)) return;
        make();
        web.loadUrl(url);
    }

    boolean back() {
        if (!canBack) return false;
        a.runOnUiThread(() -> { if (web != null && web.canGoBack()) web.goBack(); });
        return true;
    }

    private static boolean isWeb(Uri u) {
        return u.getHost() != null && ("https".equals(u.getScheme()) || "http".equals(u.getScheme()));
    }

    /** The address of one YouTube video (watch page, short or live)? */
    static boolean isVideo(String url) {
        Uri u = Uri.parse(url);
        String host = u.getHost(), path = u.getPath();
        if (host == null || path == null) return false;
        if (host.equals("youtu.be")) return path.length() > 1;
        if (!host.equals("youtube.com") && !host.endsWith(".youtube.com")) return false;
        return path.equals("/watch") && u.getQueryParameter("v") != null || path.matches("/(shorts|live)/[\\w-]{11}/?");
    }

    private void tell(boolean loading) {
        canBack = web.canGoBack();
        try {
            api.event("page", new JSONObject().put("url", web.getUrl()).put("title", web.getTitle()).put("loading", loading));
        } catch (JSONException ignored) {
        }
    }

    private void toTv(String url) {
        if (url.equals(sent)) return;   // one tap can show up twice
        sent = url;
        page.postDelayed(() -> { if (url.equals(sent)) sent = null; }, 1500);
        try {
            api.event("video", new JSONObject().put("url", url));
        } catch (JSONException ignored) {
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void make() {
        if (web != null) return;
        web = new WebView(a);
        web.setVisibility(View.GONE);
        ((FrameLayout) page.getParent()).addView(web);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMediaPlaybackRequiresUserGesture(true);
        s.setBuiltInZoomControls(true);
        s.setDisplayZoomControls(false);
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(true);
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onReceivedTitle(WebView v, String title) {
                tell(v.getProgress() < 100);
            }
        });
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                if (!isWeb(r.getUrl())) return true;   // "open in our app"
                if (r.isForMainFrame() && isVideo(r.getUrl().toString())) {
                    toTv(r.getUrl().toString());
                    return true;
                }
                return false;
            }

            @Override
            public void onPageStarted(WebView v, String url, Bitmap icon) {
                tell(true);
            }

            @Override
            public void onPageFinished(WebView v, String url) {
                tell(false);
            }

            /** YouTube changes pages by itself, without loading: this is where a tapped video shows up. */
            @Override
            public void doUpdateVisitedHistory(WebView v, String url, boolean reload) {
                if (isVideo(url)) {
                    v.evaluateJavascript("document.querySelectorAll('video').forEach(v => { v.pause(); v.muted = true })", null);
                    toTv(url);
                    if (v.canGoBack()) v.goBack();
                    else v.loadUrl("https://m.youtube.com/");
                }
                tell(v.getProgress() < 100);
            }
        });
    }
}
