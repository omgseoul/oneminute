package com.oneminute.guesthousemanager;

import android.app.Activity;
import android.os.Bundle;
import android.graphics.Bitmap;
import android.webkit.*;
import android.widget.FrameLayout;
import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;

/** Offline main-frame fixture. Never part of a production APK. */
public final class WebViewRecoveryProbeActivity extends Activity {
    WebView web;
    WebViewRecovery recovery;
    volatile String finishedUrl;
    volatile int documentRequests;
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        FrameLayout root = new FrameLayout(this);
        web = new WebView(this); root.addView(web); setContentView(root);
        String start = "https://omgworks24.com/messages.html";
        recovery = new WebViewRecovery(this, web, root, start);
        web.getSettings().setJavaScriptEnabled(true);
        web.setWebViewClient(new WebViewClient() {
            @Override public void onPageStarted(WebView view,String url,Bitmap icon) { recovery.started(url); }
            @Override public void onPageCommitVisible(WebView view,String url) { recovery.visible(url); }
            @Override public void onPageFinished(WebView view,String url) { recovery.finished(url);finishedUrl=url; }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view,WebResourceRequest req) {
                String html;
                if (req.isForMainFrame()) {
                    documentRequests++;
                    html="<!doctype html><html><head><meta name='viewport' content='width=device-width,initial-scale=1'></head><body><h1>봇 채팅방</h1><p>정상 안내 내용</p><script>history.replaceState({},'',location.pathname+'?tab=staff');history.pushState({omgBot:true},'',location.href+'#bot');</script><img src='/slow-fixture.svg'></body></html>";
                } else { try { Thread.sleep(800); } catch(InterruptedException ignored) {} html="<svg xmlns='http://www.w3.org/2000/svg' width='1' height='1'/>"; }
                return new WebResourceResponse(req.isForMainFrame()?"text/html":"image/svg+xml","UTF-8",new ByteArrayInputStream(html.getBytes(StandardCharsets.UTF_8)));
            }
            @Override public void onReceivedError(WebView view,WebResourceRequest req,WebResourceError error) {
                if(req.isForMainFrame()) recovery.networkError(req.getUrl().toString(),error.getErrorCode());
            }
        });
        web.loadUrl(start);
    }
    @Override public void onResume(){super.onResume();if(recovery!=null)recovery.resume();}
    @Override public void onPause(){if(recovery!=null)recovery.pause();super.onPause();}
    @Override public void onDestroy(){if(recovery!=null)recovery.destroy();if(web!=null)web.destroy();super.onDestroy();}
}
