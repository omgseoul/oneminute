package com.oneminute.guesthousemanager;
import org.junit.Test;
import static org.junit.Assert.*;
public class AutoMessageReportTest {
 private static final String MESSAGE="[자동메시지 예외 발송 완료]\nSeoulnest · 객실 101\n예약 #97252177 · 채널 예약번호 6556235522\n예약사이트: Booking.com\n게스트: Lawrence Harvey-McMahon\n예약일: 2026.12.06 11:36\n체크인: 2026.12.06\n체크아웃: 2026.12.08\n메시지: 체크인 비밀번호 안내 (1일 전)\n설정된 발송 시점: 2026.12.05 09:00\n설정된 발송 시점 이후에 접수된 당일·임박 예약으로, 예약 확인 후 메시지를 발송했습니다.\n발송: 2026.12.06 11:42\n게스트에게 발송 완료되었습니다. 추가로 보내지 않아도 됩니다.";
 @Test public void actualDatesAndCompleteResult(){
  AutoMessageReport r=AutoMessageReport.parse(MESSAGE.replace("\n","\\n"));
  assertNotNull(r);assertTrue(r.complete);assertEquals("2026.12.06 11:36",r.fields.get(6)[1]);
  assertEquals("PMS예약번호",r.fields.get(4)[0]);assertArrayEquals(new String[]{"체크인","2026.12.06"},r.fields.get(7));assertArrayEquals(new String[]{"체크아웃","2026.12.08"},r.fields.get(8));
  assertEquals("예약일",r.fields.get(6)[0]);assertEquals("2026.12.05 09:00",r.scheduled);assertEquals("2026.12.06 11:42",r.sent);
  assertEquals("발송 완료 · 추가 발송 불필요",r.result);assertTrue(r.reason.contains("예약 확인 후"));
 }
 @Test public void missingDateAndFailureNeverInventSuccess(){
  AutoMessageReport r=AutoMessageReport.parse(MESSAGE.replace("예약일: 2026.12.06 11:36\n", ""));
  assertEquals("미확인",r.fields.get(6)[1]);
  AutoMessageReport failed=AutoMessageReport.parse("[자동메시지 발송실패]\nNest · 객실 203\n예약 #123\n사유: 비밀번호 확인 불가\n직원 확인 필요");
  assertEquals("미확인",failed.fields.get(7)[1]);assertEquals("미확인",failed.fields.get(8)[1]);
  assertFalse(failed.complete);assertEquals("비밀번호 확인 불가",failed.reason);assertEquals("직원 확인 필요",failed.result);
 }
 @Test public void unrelatedAndAbbreviatedMessagesUseOriginalView(){
  assertNull(AutoMessageReport.parse("일반 메시지"));assertNull(AutoMessageReport.parse("[자동메시지 발송실패]\n사유: 확인 불가"));
 }
}
