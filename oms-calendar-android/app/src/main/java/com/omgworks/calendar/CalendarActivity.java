package com.omgworks.calendar;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.TimePickerDialog;
import android.os.Bundle;
import android.content.Intent;
import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.LinearLayout;
import android.widget.FrameLayout;
import android.view.View;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import android.widget.Switch;
import android.widget.Button;
import android.widget.Toast;
import java.util.Locale;
import java.util.regex.Pattern;

public final class CalendarActivity extends Activity {
    static final String ORIGIN = "https://omgworks24.com";
    static final String HOME = ORIGIN + "/calendar.html?app=calendar";
    private static final Pattern UUID = Pattern.compile("[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}");
    private WebView web;
    private boolean taskEntry, resetHistory;
    private String launchUrl;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(false);
        web.addJavascriptInterface(new Bridge(), "OMSCalendarAndroid");
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (!request.isForMainFrame()) return true;
                if (!trusted(url)) {
                    if ("https".equals(url.getScheme())) {
                        try { startActivity(new Intent(Intent.ACTION_VIEW, url)); }
                        catch (android.content.ActivityNotFoundException ignored) { }
                    }
                    return true;
                }
                if ("/app.html".equals(url.getPath())) {
                    if (taskEntry && web.getUrl() != null && "/mission.html".equals(Uri.parse(web.getUrl()).getPath())) onBackPressed();
                    else view.loadUrl(launchUrl);
                    return true;
                }
                return false;
            }
            @Override public void onPageFinished(WebView view, String url) {
                if (resetHistory && trusted(Uri.parse(url)) && ("/mission.html".equals(Uri.parse(url).getPath()) || "/calendar.html".equals(Uri.parse(url).getPath()))) {
                    view.clearHistory(); resetHistory = false;
                }
            }
        });
        FrameLayout root = new FrameLayout(this);
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        root.setBackgroundColor(0xfff4f7fc);
        ViewCompat.setOnApplyWindowInsetsListener(root, CalendarActivity::applySafeArea);
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        setContentView(root);
        WindowCompat.getInsetsController(getWindow(), root).setAppearanceLightStatusBars(true);
        WindowCompat.getInsetsController(getWindow(), root).setAppearanceLightNavigationBars(true);
        root.post(() -> ViewCompat.requestApplyInsets(root));
        launch(getIntent());
    }

    static WindowInsetsCompat applySafeArea(View root, WindowInsetsCompat insets) {
        androidx.core.graphics.Insets safe = insets.getInsets(WindowInsetsCompat.Type.systemBars()
                | WindowInsetsCompat.Type.displayCutout() | WindowInsetsCompat.Type.ime());
        root.setPadding(safe.left, safe.top, safe.right, safe.bottom);
        // The WebView receives an already-safe viewport, including its fixed headers and dialogs.
        return WindowInsetsCompat.CONSUMED;
    }

    static Intent taskIntent(android.content.Context context, String id, boolean create) {
        return new Intent(context, CalendarActivity.class)
                .setData(Uri.parse("oms-calendar://todo/" + (create ? "new" : id)))
                .putExtra("tasks", true).putExtra("task_id", id).putExtra("create", create)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
    }
    static String taskUrl(Intent intent) {
        Uri.Builder url = Uri.parse(ORIGIN + "/mission.html").buildUpon().appendQueryParameter("app", "todo");
        if ("completed".equals(intent.getStringExtra("task_view"))) url.appendQueryParameter("task_view", "completed");
        String scope=intent.getStringExtra("task_scope");
        if ("personal".equals(scope)||"business".equals(scope)) url.appendQueryParameter("task_scope",scope);
        String property=intent.getStringExtra("task_property");
        if(property!=null&&(UUID.matcher(property).matches()||"all".equals(property)))url.appendQueryParameter("task_property",property);
        if(intent.hasExtra("task_roles"))url.appendQueryParameter("task_roles",String.valueOf(intent.getIntExtra("task_roles",3)&3));
        String id = intent.getStringExtra("task_id");
        if (id != null && UUID.matcher(id).matches()) url.appendQueryParameter("task", id);
        if (intent.getBooleanExtra("create", false)) url.appendQueryParameter("create", "1");
        return url.build().toString();
    }
    static Intent dateIntent(Context context, java.time.LocalDate date) {
        return new Intent(context, CalendarActivity.class)
                .setData(Uri.parse("oms-calendar://day/" + date))
                .putExtra("calendar_date", date.toString())
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
    }

    static String calendarUrl(Intent intent) {
        String date = intent.getStringExtra("calendar_date");
        if (date != null && date.matches("[0-9]{4}-[0-9]{2}-[0-9]{2}")) {
            try { return HOME + "&date=" + java.time.LocalDate.parse(date); }
            catch (java.time.DateTimeException ignored) { /* Open the main calendar. */ }
        }
        return HOME;
    }

    private void launch(Intent intent) {
        taskEntry = intent.getBooleanExtra("tasks", false);
        launchUrl = taskEntry ? taskUrl(intent) : calendarUrl(intent);
        resetHistory = true;
        web.loadUrl(launchUrl);
    }
    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent); setIntent(intent); launch(intent);
    }

    private boolean trusted(Uri uri) {
        return uri != null && "https".equals(uri.getScheme()) && "omgworks24.com".equals(uri.getHost())
                && (uri.getPort() == -1 || uri.getPort() == 443);
    }

    private boolean trustedCurrentPage() {
        String url = web.getUrl();
        return url != null && trusted(Uri.parse(url));
    }

    private final class Bridge {
        @JavascriptInterface public boolean usesNativeSafeArea() { return true; }
        @JavascriptInterface public String getAppInfo() {
            try { android.content.pm.PackageInfo p=getPackageManager().getPackageInfo(getPackageName(),0);return new org.json.JSONObject().put("version_code",android.os.Build.VERSION.SDK_INT>=28?p.getLongVersionCode():p.versionCode).put("version_name",p.versionName).toString(); }catch(Exception e){return "{}";}
        }
        @JavascriptInterface public void checkForUpdate() { runOnUiThread(()->{if(trustedCurrentPage())AppUpdateInstaller.install(CalendarActivity.this,ORIGIN+"/downloads/oms-calendar-update.json");}); }
        @JavascriptInterface public void setSession(String token, String role, String id, String property, String timezone) {
            runOnUiThread(() -> {
                if (!trustedCurrentPage() || token == null || !UUID.matcher(token).matches()
                        || id == null || !UUID.matcher(id).matches() || property == null || !UUID.matcher(property).matches()) return;
                CalendarRefresh.bind(CalendarActivity.this, token, role, id, property, timezone);
            });
        }
        @JavascriptInterface public void clearSession() {
            runOnUiThread(() -> { if (trustedCurrentPage()) CalendarRefresh.clear(CalendarActivity.this); });
        }
        @JavascriptInterface public void exitToLauncher() {
            runOnUiThread(() -> { if (trustedCurrentPage()) finishAndRemoveTask(); });
        }
        @JavascriptInterface public void refreshWidgets() {
            runOnUiThread(() -> { if (trustedCurrentPage()) CalendarRefresh.schedule(CalendarActivity.this, true); });
        }
        @JavascriptInterface public void openSettings() {
            runOnUiThread(() -> { if (trustedCurrentPage()) settings(); });
        }
    }

    @Override protected void onResume(){super.onResume();AppUpdateInstaller.resume(this);}

    private void settings() {
        SharedPreferences prefs = CalendarRefresh.preferences(this);
        LinearLayout content = new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        int pad = (int)(22 * getResources().getDisplayMetrics().density);
        content.setPadding(pad, 0, pad, 0);
        addReminder(content, prefs, "events", "오늘 일정 알림", 9 * 60);
        addReminder(content, prefs, "tasks", "지연 To do 알림", 10 * 60);
        new AlertDialog.Builder(this).setTitle("OMS Calendar 알림 설정").setView(content)
                .setPositiveButton("닫기", null).show();
    }

    private void addReminder(LinearLayout content, SharedPreferences prefs, String kind, String label, int defaultTime) {
        Switch enabled = new Switch(this);
        enabled.setText(label);
        enabled.setChecked(prefs.getBoolean(kind + "_enabled", false));
        enabled.setOnCheckedChangeListener((button, on) -> {
            prefs.edit().putBoolean(kind + "_enabled", on).apply();
            if (on && android.os.Build.VERSION.SDK_INT >= 33
                    && checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
                requestPermissions(new String[]{android.Manifest.permission.POST_NOTIFICATIONS}, 1);
            }
            CalendarRefresh.schedule(this, true);
        });
        content.addView(enabled);
        Button time = new Button(this);
        int minutes = prefs.getInt(kind + "_time", defaultTime);
        time.setText(formatTime(minutes));
        time.setOnClickListener(view -> {
            int current = prefs.getInt(kind + "_time", defaultTime);
            new TimePickerDialog(this, (picker, hour, minute) -> {
                int value = hour * 60 + minute;
                prefs.edit().putInt(kind + "_time", value).apply();
                time.setText(formatTime(value));
                CalendarRefresh.schedule(this, true);
                Toast.makeText(this, "알림 시각을 저장했습니다.", Toast.LENGTH_SHORT).show();
            }, current / 60, current % 60, true).show();
        });
        content.addView(time);
    }

    private static String formatTime(int minutes) {
        return String.format(Locale.KOREA, "%02d:%02d", minutes / 60, minutes % 60);
    }

    @Override public void onBackPressed() {
        if (trustedCurrentPage() && "/mission.html".equals(Uri.parse(web.getUrl()).getPath())) {
            web.evaluateJavascript("Boolean(window.OMSWidgetNavigation && window.OMSWidgetNavigation.back())", result -> {
                if (!"true".equals(result)) finishAndRemoveTask();
            });
        } else if (taskEntry) {
            if (web.getUrl() != null && "/login.html".equals(Uri.parse(web.getUrl()).getPath())) finishAndRemoveTask();
            else { resetHistory = true; web.loadUrl(ORIGIN + "/mission.html?scope=mine&app=todo"); }
        } else if (web.canGoBack()) web.goBack(); else finishAndRemoveTask();
    }
}
