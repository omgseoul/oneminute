package com.oneminute.guesthousemanager;

import android.app.Activity;
import android.graphics.Color;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.content.SharedPreferences;
import android.util.Log;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.Gravity;
import android.view.View;
import android.webkit.WebView;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

/** Native UI remains available even when DNS cannot load a single web asset. */
final class WebViewRecovery {
    private static final long LOAD_TIMEOUT_MS = 25000;
    private static final long[] DELAYS = {2000, 5000, 10000, 20000};
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final WebView web;
    private final LinearLayout panel;
    private final TextView message;
    private final Button retry;
    private final ConnectivityManager connectivity;
    private final SharedPreferences diagnostics;
    private String lastFailure = "";
    private String target;
    private boolean failed, loading, resumed, destroyed, registered;
    private int attempts;
    private boolean networkValidated;
    private long lastAttempt;
    private final Runnable scheduledRetry = () -> reconnect(false);
    private final Runnable timeout = this::onTimeout;
    private void armTimeout() {
        handler.removeCallbacks(timeout);
        if (resumed && loading && !destroyed) handler.postDelayed(timeout, LOAD_TIMEOUT_MS);
    }
    private void onTimeout() {
        if (destroyed || !resumed || !loading) return;
        // Mark failure first: stopLoading can itself emit onPageFinished.
        fail(target, "로딩 시간초과 (25초)");
        web.stopLoading();
    }
    private final ConnectivityManager.NetworkCallback networkCallback = new ConnectivityManager.NetworkCallback() {
        @Override public void onCapabilitiesChanged(Network network, NetworkCapabilities caps) {
            final boolean valid = caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED);
            handler.post(() -> {
                boolean restored = valid && !networkValidated;
                networkValidated = valid;
                if (restored && failed && resumed) { attempts = 0; scheduleRetry(1000); }
            });
        }
        @Override public void onLost(Network network) { handler.post(() -> networkValidated = false); }
    };
    WebViewRecovery(Activity activity, WebView webView, FrameLayout root, String initialUrl) {
        web = webView; target = initialUrl;
        diagnostics = activity.getSharedPreferences("oms_webview_recovery", 0);
        panel = new LinearLayout(activity); panel.setOrientation(LinearLayout.VERTICAL);
        panel.setGravity(Gravity.CENTER); panel.setPadding(40, 40, 40, 40);
        panel.setBackgroundColor(Color.rgb(244,247,252));
        TextView title = new TextView(activity); title.setText("OMS에 연결하지 못했습니다");
        title.setTextSize(22); title.setTextColor(Color.rgb(24,49,83)); title.setGravity(Gravity.CENTER);
        message = new TextView(activity); message.setTextSize(15); message.setGravity(Gravity.CENTER);
        message.setTextColor(Color.rgb(109,123,144)); message.setPadding(0,28,0,28);
        retry = new Button(activity); retry.setText("다시 연결"); retry.setOnClickListener(v -> reconnect(true));
        panel.addView(title); panel.addView(message); panel.addView(retry);
        root.addView(panel, new FrameLayout.LayoutParams(-1,-1)); panel.setVisibility(View.GONE);
        connectivity = (ConnectivityManager) activity.getSystemService(Activity.CONNECTIVITY_SERVICE);
        try { connectivity.registerDefaultNetworkCallback(networkCallback); registered = true; }
        catch (SecurityException ignored) { /* Manual/resume/timer recovery still works. */ }
    }
    void started(String url) {
        if (destroyed || !WebViewNavigation.trusted(url)) return;
        target = url; loading = true; failed = false;
        handler.removeCallbacks(scheduledRetry); handler.removeCallbacks(timeout);
        armTimeout();
    }
    void finished(String url) { complete(url); }
    void visible(String url) { complete(url); }
    private void complete(String url) {
        if (destroyed || failed || !loading
                || !WebViewNavigation.acceptsCompletion(target, url, web.getUrl())) return;
        // Body committed or document finished: delayed assets must not hide a usable page.
        target = web.getUrl(); loading = false; attempts = 0;
        handler.removeCallbacks(timeout); handler.removeCallbacks(scheduledRetry);
        panel.setVisibility(View.GONE); web.setVisibility(View.VISIBLE); retry.setEnabled(true);
    }
    void networkError(String url, int code) {
        String reason;
        switch (code) {
            case -2: reason = "서버 주소 확인 실패"; break;
            case -6: reason = "서버 연결 실패"; break;
            case -7: reason = "데이터 수신 중 연결 끊김"; break;
            case -8: reason = "연결 시간초과"; break;
            case -11: reason = "보안 연결 실패"; break;
            default: reason = "페이지 연결 오류";
        }
        fail(url, reason + " (" + code + ")");
    }
    void httpError(String url, int code) { fail(url, "서버 응답 오류 (HTTP " + code + ")"); }
    private void fail(String url, String reason) {
        if (destroyed || !loading || !WebViewNavigation.trusted(url)
                || !WebViewNavigation.sameDocument(target, url)) return;
        failed = true; loading = false; handler.removeCallbacks(timeout);
        lastFailure = reason + "\n" + WebViewNavigation.safePage(url) + " · "
                + new SimpleDateFormat("MM.dd HH:mm:ss", Locale.KOREAN).format(new Date());
        // No query, fragment, token, credentials or provider response is persisted.
        diagnostics.edit().putString("last_failure", lastFailure).putLong("failed_at", System.currentTimeMillis()).apply();
        Log.w("OMSWebRecovery", lastFailure);
        web.setVisibility(View.INVISIBLE); panel.setVisibility(View.VISIBLE); retry.setEnabled(true);
        message.setText(lastFailure + (attempts < DELAYS.length
                ? "\n잠시 후 자동으로 다시 연결합니다."
                : "\n자동 연결을 잠시 멈췄습니다. 다시 연결을 눌러주세요."));
        if (resumed && attempts < DELAYS.length) scheduleRetry(DELAYS[attempts]);
    }
    private void scheduleRetry(long delay) {
        if (destroyed || !failed || loading || !resumed || attempts >= DELAYS.length) return;
        handler.removeCallbacks(scheduledRetry);
        handler.postDelayed(scheduledRetry, Math.max(delay, 2000 - (SystemClock.elapsedRealtime()-lastAttempt)));
    }
    private void reconnect(boolean manual) {
        if (destroyed || !resumed || loading || !failed) return;
        if (manual) attempts = 0;
        if (attempts >= DELAYS.length) return;
        attempts++; lastAttempt = SystemClock.elapsedRealtime(); loading = true; failed = false;
        handler.removeCallbacks(scheduledRetry); retry.setEnabled(false);
        message.setText("OMS에 다시 연결하는 중…\n" + lastFailure);
        armTimeout(); web.loadUrl(target);
    }
    void resume() { resumed = true; armTimeout(); if (failed) { attempts = 0; scheduleRetry(500); } }
    void pause() { resumed = false; handler.removeCallbacks(scheduledRetry); handler.removeCallbacks(timeout); }
    void destroy() {
        destroyed = true; handler.removeCallbacksAndMessages(null);
        if (registered) { connectivity.unregisterNetworkCallback(networkCallback); registered = false; }
    }
}
