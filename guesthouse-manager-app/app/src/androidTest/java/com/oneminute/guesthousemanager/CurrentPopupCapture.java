package com.oneminute.guesthousemanager;
import android.app.*;import android.content.*;import android.os.*;import android.graphics.Bitmap;import android.view.*;import android.widget.*;import java.io.FileOutputStream;
/** Capture unchanged production popup views with synthetic messages only. */
final class CurrentPopupCapture {
 static void run(Instrumentation test){Bundle out=new Bundle();Context c=test.getTargetContext();Activity activity=null;
  String[] names={"01-lock","02-auto-failure","03-overdue","04-approval","05-briefing"};
  String[] senders={"매니저","매니저","To do 알림","근태관리","매니저"};
  String[] types={"general","general","general","attendance_approval","general"};
  String[] expected={"도어락 비밀번호 등록 완료","새 메세지 도착","지연된 업무","결재 요청","메시지 브리핑"};
  String[] messages={
   "[IOT 도어락 비밀번호 등록 완료]\nSeoulnest · 객실 402\n게스트: 예시 게스트\n숙박: 2026-12-04 ~ 2026-12-06\n예약일: 12.03 20:26",
   "[자동메시지 발송실패]\nSeoulnest · 객실 203\n게스트: 예시 게스트\n메시지: 체크인 비밀번호 안내 (1일 전)\n사유: 비밀번호 확인 불가. 발송하지 않았습니다.\n미해결 알림 · 해결 전까지 1시간마다 알립니다.",
   "To do 알림\n1일 지연: 냉장고 점검",
   "출퇴근 시간 수정 요청\n근무일: 2026-12-03\n기존: 09:00 ~ 18:00\n요청: 09:00 ~ 18:30",
   "[메시지 브리핑] 12.03 19:00 ~ 12.04 09:00\n■ 예약관리\n보고할 사항 없음\n\n■ 현장관리\n보고할 사항 없음\n\n■ 청소\n보고할 사항 없음\n\n■ 체크인 명단 · 2026-12-04\n402 · 예시 게스트 A · 2026-12-04~2026-12-06 · Airbnb · 비번 설정\n404 · 예시 게스트 B · 2026-12-04~2026-12-06 · Booking.com · 비번 설정\n406 · 예시 게스트 C · 2026-12-04~2026-12-06 · Booking.com · 비번 설정"
  };
  try{
   java.util.Locale.setDefault(java.util.Locale.KOREAN);java.util.TimeZone.setDefault(java.util.TimeZone.getTimeZone("Asia/Seoul"));
   c.getSharedPreferences("omg_push",0).edit().putString("role","staff").putString("member_id","local-popup-capture").commit();
   for(int i=0;i<names.length;i++){
    NativeMessagePopupQueue.clear(c);
    Intent intent=new Intent(c,MessageAlertActivity.class).putExtra("alertId","synthetic-capture-"+i).putExtra("senderLabel",senders[i]).putExtra("message",messages[i]).putExtra("messageType",types[i]).putExtra("notificationAt","2026-12-04T00:01:00Z");
    activity=test.startActivitySync(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));test.waitForIdleSync();Thread.sleep(700);
    final Activity screen=activity; final String title=expected[i];
    test.runOnMainSync(()->MessagePopupQueueProbe.check(MessagePopupQueueProbe.text(screen.getWindow().getDecorView(),title)!=null,"Actual title: "+title));
    Bitmap shot=test.getUiAutomation().takeScreenshot();if(shot==null)throw new AssertionError("Missing native screenshot");
    try(FileOutputStream f=c.openFileOutput(names[i]+".png",0)){shot.compress(Bitmap.CompressFormat.PNG,100,f);}shot.recycle();
    test.runOnMainSync(screen::finish);test.waitForIdleSync();Thread.sleep(300);activity=null;
   }
   out.putString("oms_popup_capture","ok");test.finish(-1,out);
  }catch(Throwable e){out.putString("oms_popup_capture","failed: "+e);test.finish(0,out);}finally{NativeMessagePopupQueue.clear(c);c.getSharedPreferences("omg_push",0).edit().clear().commit();if(activity!=null){final Activity a=activity;test.runOnMainSync(a::finish);}}
 }
}
