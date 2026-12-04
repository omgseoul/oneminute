package com.oneminute.guesthousemanager;
import android.app.*;import android.content.*;import android.os.*;import android.view.*;import android.widget.*;
import android.graphics.Bitmap;import java.io.FileOutputStream;
final class UnifiedPopupProbe {
 static void run(Instrumentation test){Bundle result=new Bundle();Context c=test.getTargetContext();Activity activity=null;
  try{
   c.getSharedPreferences("omg_push",0).edit().putString("role","staff").putString("member_id","synthetic-popup-design").commit();NativeMessagePopupQueue.clear(c);
   String[] messages={"[IOT 도어락 비밀번호 등록 완료]\nSeoulnest · 객실 402\n게스트: 예시 게스트\n숙박: 2026-12-04 ~ 2026-12-06\n예약일: 12.03 20:26","[자동메시지 발송실패]\n203호 · 예시 게스트\n체크인 비밀번호 안내\n사유: 비밀번호 확인 불가","To do 알림\n1일 지연: 냉장고 점검","출퇴근 시간 수정 요청\n기존 09:00 ~ 18:00\n요청 09:00 ~ 18:30","[메시지 브리핑] 12.03 19:00 ~ 12.04 09:00\n■ 청소\n보고할 사항 없음\n■ 체크인 명단 · 2026-12-04\n402 · 예시 게스트 A · 2026-12-04~2026-12-06 · Airbnb · 비번 설정","안녕하세요. 일반 메시지입니다."};
   String[] tones={"GRAY","RED","RED","GRAY","GRAY","BLUE"};Intent first=null;
   for(int i=0;i<messages.length;i++){
    Intent item=new Intent(c,MessageAlertActivity.class).putExtra("alertId","synthetic-unified-"+i).putExtra("senderLabel","매니저").putExtra("propertyName","Seoulnest").putExtra("priority",i==4?"urgent":"normal").putExtra("message",messages[i]).putExtra("messageType",i==3?"attendance_approval":"general").putExtra("notificationAt","2026-12-04T00:01:00Z");
    NativeMessagePopupQueue.offer(c,item);if(i==0)first=item;
   }
   activity=test.startActivitySync(first.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));final Activity a=activity;
   for(int i=0;i<messages.length;i++){
    test.waitForIdleSync();Thread.sleep(300);View root=a.getWindow().getDecorView(),avatar=root.findViewWithTag("popup-avatar-"+tones[i]);
    MessagePopupQueueProbe.check(avatar!=null&&avatar.getWidth()==PopupHeader.dp(c,52)&&avatar.getHeight()==PopupHeader.dp(c,52),"52dp avatar and category "+i);
    MessagePopupQueueProbe.check(root.findViewWithTag("popup-band-"+tones[i])!=null,"Matching color band "+i);
    MessagePopupQueueProbe.check(MessagePopupQueueProbe.text(root,"매니저 · Seoulnest")!=null,"Queue retains source branch "+i);
    View header=root.findViewWithTag("popup-header"),scroll=root.findViewWithTag("popup-body-scroll"),actions=root.findViewWithTag("popup-actions");
    MessagePopupQueueProbe.check(header.getBottom()<=scroll.getTop()&&scroll.getBottom()<=actions.getTop(),"Header, body and buttons do not overlap "+i);
    MessagePopupQueueProbe.check(actions.getHeight()==PopupHeader.dp(c,44),"Consistent button height "+i);
    Bitmap image=test.getUiAutomation().takeScreenshot();try(FileOutputStream file=new FileOutputStream(new java.io.File(c.getExternalFilesDir(null),"native-unified-popup-"+i+".png"))){image.compress(Bitmap.CompressFormat.PNG,100,file);}
    test.runOnMainSync(()->MessagePopupQueueProbe.text(a.getWindow().getDecorView(),"확인").performClick());
   }
   result.putString("oms_unified_popup","ok");test.finish(-1,result);
  }catch(Throwable e){result.putString("oms_unified_popup","failed: "+e);test.finish(0,result);}
  finally{NativeMessagePopupQueue.clear(c);c.getSharedPreferences("omg_push",0).edit().clear().commit();if(activity!=null){final Activity a=activity;test.runOnMainSync(a::finish);}}
 }
}
