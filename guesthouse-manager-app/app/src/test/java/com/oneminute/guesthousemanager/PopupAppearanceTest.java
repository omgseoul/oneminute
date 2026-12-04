package com.oneminute.guesthousemanager;
import org.junit.Test;
import static org.junit.Assert.*;
public class PopupAppearanceTest {
 @Test public void categoriesAndFailureReasons(){
  assertEquals(PopupAppearance.Tone.BLUE,PopupAppearance.of("일반 대화","general","직원","normal").tone);
  assertEquals(PopupAppearance.Tone.RED,PopupAppearance.of("일반 대화","general","직원","urgent").tone);
  PopupAppearance failed=PopupAppearance.of("[자동메시지 발송실패]\n사유: 비밀번호 확인 불가","general","매니저","normal");
  assertEquals(PopupAppearance.Tone.RED,failed.tone);assertEquals("자동메시지 발송실패",failed.title);assertTrue(failed.body.contains("비밀번호 확인 불가"));
  assertEquals(PopupAppearance.Tone.GRAY,PopupAppearance.of("[자동메시지 발송 완료]\n완료","general","매니저","normal").tone);
  assertEquals(PopupAppearance.Tone.GRAY,PopupAppearance.of("[IOT 도어락 비밀번호 등록 완료]\n지점","general","매니저","normal").tone);
  assertEquals(PopupAppearance.Tone.RED,PopupAppearance.of("[IOT 도어락 처리 실패]\n지점","general","매니저","normal").tone);
  assertEquals(PopupAppearance.Tone.GRAY,PopupAppearance.of("시간 수정 요청","attendance_approval","매니저","normal").tone);
 }
 @Test public void briefingIsGrayRegardlessOfBotSound(){
  assertEquals(PopupAppearance.Tone.GRAY,PopupAppearance.of("[메시지 브리핑] 기간\n보고할 사항 없음","general","매니저","urgent").tone);
 }
 @Test public void onlyActualOverdueReminderIsRed(){
  assertEquals(PopupAppearance.Tone.RED,PopupAppearance.of("To do 알림\n2일 지연: 점검","general","매니저","normal").tone);
  assertEquals(PopupAppearance.Tone.BLUE,PopupAppearance.of("To do 알림\n오늘: 점검","general","매니저","normal").tone);
  assertEquals(PopupAppearance.Tone.BLUE,PopupAppearance.of("어제 발송 실패를 해결했습니다","general","직원","normal").tone);
 }
 @Test public void sourceBranchNeverFallsBackToRecipientsHome(){
  assertEquals("매니저 · Seoulnest",PopupAppearance.sender("매니저 · 브리핑","Seoulnest"));
  assertEquals("매니저 · Seoulnest",PopupAppearance.sender("매니저 · Seoulnest","Seoulnest"));
  assertEquals("매니저",PopupAppearance.sender("매니저",null));
 }
}
