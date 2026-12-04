package com.oneminute.guesthousemanager;

import android.app.*;
import android.content.*;
import android.os.Bundle;
import android.view.View;
import android.webkit.WebView;
import android.widget.FrameLayout;
import java.lang.reflect.Field;
import java.util.concurrent.atomic.AtomicReference;

final class WebViewRecoveryProbe {
    private static final String PAGE="https://omgworks24.com/messages.html";
    static Object get(Object object,String name) throws Exception {
        Field f=object.getClass().getDeclaredField(name);f.setAccessible(true);return f.get(object);
    }
    static boolean loading(WebViewRecovery r) { try{return (Boolean)get(r,"loading");}catch(Exception e){throw new RuntimeException(e);} }
    static void timeout(WebViewRecovery r) { try{((Runnable)get(r,"timeout")).run();}catch(Exception e){throw new RuntimeException(e);} }
    static void check(boolean ok,String message){if(!ok)throw new AssertionError(message);}
    static void onMain(Instrumentation test,Runnable action) throws Exception {
        AtomicReference<Throwable> failure=new AtomicReference<>();
        test.runOnMainSync(()->{try{action.run();}catch(Throwable e){failure.set(e);}});
        if(failure.get()!=null)throw new Exception(failure.get());
    }
    static final class ControlledWebView extends WebView {
        String current=PAGE; int loads;
        ControlledWebView(Context c){super(c);}
        @Override public String getUrl(){return current;}
        @Override public void loadUrl(String url){current=url;loads++;}
        @Override public void stopLoading(){}
    }
    static void run(Instrumentation test){Bundle result=new Bundle();Activity activity=null;
        try{
            activity=test.startActivitySync(new Intent().setClassName(test.getTargetContext(),"com.oneminute.guesthousemanager.WebViewRecoveryProbeActivity").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            final Activity a=activity;
            for(int i=0;i<150&&get(a,"finishedUrl")==null;i++)Thread.sleep(100);
            check(get(a,"finishedUrl")!=null,"real WebView document finished");
            final WebView web=(WebView)get(a,"web");final WebViewRecovery recovery=(WebViewRecovery)get(a,"recovery");
            onMain(test,()->{
                check(web.getUrl().contains("?tab=staff#bot"),"fixture rewrites actual URL");
                check(!loading(recovery),"rewritten document completes recovery");
                timeout(recovery);check(web.getVisibility()==View.VISIBLE,"reading bot never turns into timeout panel");
                web.evaluateJavascript("history.back()",null);
            });
            Thread.sleep(350);
            onMain(test,()->{timeout(recovery);check(web.getVisibility()==View.VISIBLE,"same-document Back stays visible");});
            check((Integer)get(a,"documentRequests")==1,"bot Back does not reload document");
            onMain(test,()->{
                ControlledWebView controlled=new ControlledWebView(a);FrameLayout root=new FrameLayout(a);root.addView(controlled);
                WebViewRecovery r=new WebViewRecovery(a,controlled,root,PAGE);
                try{
                    r.resume();r.started(PAGE);controlled.current=PAGE+"?tab=staff";r.finished(controlled.current);
                    timeout(r);check(controlled.getVisibility()==View.VISIBLE&&!loading(r),"query rewrite completes without commit callback");
                    r.started(PAGE);r.visible(PAGE);timeout(r);check(!loading(r),"visible body cancels timeout while assets remain pending");
                    r.started(PAGE);r.finished("https://omgworks24.com/app.html");check(loading(r),"stale completion ignored");
                    r.pause();timeout(r);check(loading(r)&&controlled.getVisibility()==View.VISIBLE,"background timeout cannot hide page");
                    r.resume();timeout(r);check(!loading(r)&&controlled.getVisibility()==View.INVISIBLE,"real foreground timeout presents recovery");
                    String diagnostic=a.getSharedPreferences("oms_webview_recovery",0).getString("last_failure","");
                    check(diagnostic.contains("시간초과")&&diagnostic.contains("messages.html")&&!diagnostic.contains("tab="),"sanitized failure details saved");
                    try{((android.widget.Button)get(r,"retry")).performClick();}catch(Exception e){throw new RuntimeException(e);}
                    check(controlled.loads==1&&loading(r),"retry starts a guarded request even without started callback");
                    timeout(r);check(!loading(r),"retry cannot remain loading forever");
                    r.started(PAGE+"?token=synthetic-secret#pin=1234");r.httpError(PAGE+"?token=synthetic-secret#pin=1234",503);
                    r.finished(PAGE);check(controlled.getVisibility()==View.INVISIBLE,"HTTP error page completion cannot dismiss failure");
                    diagnostic=a.getSharedPreferences("oms_webview_recovery",0).getString("last_failure","");check(diagnostic.contains("503")&&!diagnostic.contains("secret")&&!diagnostic.contains("1234"),"HTTP diagnostics omit secrets");
                }finally{r.destroy();controlled.destroy();}
            });
            result.putString("oms_webview_recovery","ok");test.finish(-1,result);
        }catch(Throwable e){result.putString("oms_webview_recovery","failed: "+e);test.finish(0,result);}
        finally{if(activity!=null){final Activity a=activity;test.runOnMainSync(a::finish);}}
    }
}
