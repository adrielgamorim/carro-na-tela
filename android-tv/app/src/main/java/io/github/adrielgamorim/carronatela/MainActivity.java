package io.github.adrielgamorim.carronatela;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

/**
 * The site in a full-screen WebView. Unlike the TV's browser, which turns the
 * remote's arrows into a mouse pointer, a WebView hands them to the page, so
 * the site's TV mode (src/services/remoteNavigation.ts) moves the focus.
 * Back goes to the page first: it closes an open gallery or comparison.
 */
public class MainActivity extends Activity {
    private static final String SITE = "https://carro-na-tela.agimenescomercial.workers.dev/";
    private static final String HOST = Uri.parse(SITE).getHost();

    private WebView web;
    private boolean offline;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#101614"));
        setContentView(web);

        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        // The site turns on its TV mode for this agent (src/services/tvMode.ts).
        settings.setUserAgentString(settings.getUserAgentString() + " CarroNaTelaTV/" + versionName());

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (HOST.equals(url.getHost())) return false;
                // Listings, sources and press releases: the TV's browser, when it has one.
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, url));
                    return true;
                } catch (ActivityNotFoundException error) {
                    return false;
                }
            }

            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                // The page engine crashed or was stopped to free memory: start
                // the screen again instead of letting the app close.
                if (view != web) return true;
                ((ViewGroup) web.getParent()).removeView(web);
                if (web != null) web.destroy();
                web = null;
                recreate();
                return true;
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) showOffline();
            }
        });

        if (savedInstanceState != null) web.restoreState(savedInstanceState);
        else web.loadUrl(SITE + "?tv=1");
        web.requestFocus(View.FOCUS_DOWN);
    }

    private String versionName() {
        try {
            return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
        } catch (Exception error) {
            return "?";
        }
    }

    private void showOffline() {
        offline = true;
        String text = getString(R.string.offline);
        String page = "<!doctype html><meta name=viewport content='width=device-width'>"
                + "<body style='margin:0;display:flex;height:100vh;align-items:center;justify-content:center;"
                + "background:#101614;color:#eef3ee;font:28px sans-serif;text-align:center;padding:0 10%'>"
                + "<p>" + text + "</p>";
        web.loadDataWithBaseURL(null, page, "text/html", "utf-8", null);
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        // Between a page engine crash and the screen starting again there is no page.
        if (web == null) return super.dispatchKeyEvent(event);
        if (event.getKeyCode() == KeyEvent.KEYCODE_BACK) {
            if (event.getAction() == KeyEvent.ACTION_UP) goBack();
            return true;
        }
        // On the offline page, OK tries again.
        if (event.getAction() == KeyEvent.ACTION_UP
                && (event.getKeyCode() == KeyEvent.KEYCODE_DPAD_CENTER || event.getKeyCode() == KeyEvent.KEYCODE_ENTER)
                && offline) {
            offline = false;
            web.loadUrl(SITE + "?tv=1");
            return true;
        }
        return super.dispatchKeyEvent(event);
    }

    /** The page closes its dialog if one is open; otherwise back in history, or leave the app. */
    private void goBack() {
        web.evaluateJavascript(
                "window.carroNaTelaBack ? String(window.carroNaTelaBack()) : 'false'",
                handled -> {
                    if ("\"true\"".equals(handled)) return;
                    if (web.canGoBack()) web.goBack();
                    else finish();
                });
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (web != null) web.saveState(outState);
    }

    @Override
    protected void onDestroy() {
        web.destroy();
        super.onDestroy();
    }
}
