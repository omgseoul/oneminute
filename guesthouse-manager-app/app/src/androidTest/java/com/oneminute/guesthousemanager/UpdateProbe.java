package com.oneminute.guesthousemanager;
import android.app.Instrumentation;
import android.os.Bundle;
public class UpdateProbe extends Instrumentation {
 private String phase;
 @Override public void onCreate(Bundle args) { super.onCreate(args); phase=args.getString("phase", "verify"); start(); }
 @Override public void onStart() {
  if("webview-recovery".equals(phase)){WebViewRecoveryProbe.run(this);return;}
  if("unified-popup".equals(phase)){UnifiedPopupProbe.run(this);return;}
  if("staff-schedule".equals(phase)){StaffScheduleProbe.run(this);return;}
  if("chat-queue".equals(phase)){ChatQueueProbe.run(this);return;}
  if("guest-design".equals(phase)){GuestMessageDesignProbe.run(this);return;}
  if("reminder-design".equals(phase)){ReminderDesignProbe.run(this);return;}
  if("login-ime".equals(phase)){LoginImeProbe.run(this);return;}
  if("work-confirmation".equals(phase)){WorkConfirmationProbe.run(this);return;}
  if("popup-queue".equals(phase)){MessagePopupQueueProbe.run(this);return;}
  if("badge".equals(phase)){NativeMessageBadgeProbe.run(this);return;}
  if("chat".equals(phase)){NativeStaffChatProbe.run(this);return;}
  if("chat-layout".equals(phase)){NativeStaffChatProbe.runLayout(this);return;}
  if("chat-handoff".equals(phase)){NativeStaffChatProbe.runHandoff(this);return;}
  Bundle result=new Bundle();
  android.content.SharedPreferences prefs=getTargetContext().getSharedPreferences("oms_update_probe",0);
  if("seed".equals(phase))prefs.edit().putString("marker","continuity-ok").commit();
  boolean ok="continuity-ok".equals(prefs.getString("marker",""));
  result.putString("oms_update",ok?"ok":"failed");finish(ok?-1:0,result);
 }
}
