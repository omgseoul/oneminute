package com.oneminute.guesthousemanager;
import org.junit.Test;
import static org.junit.Assert.*;
import java.time.ZoneId;
public class PopupNoticeTest {
 @Test public void compactLegacySuccess(){
  PopupNotice n=PopupNotice.parse("[IOT 도어락 비밀번호 등록 완료]\nSeoulnest · 객실 101\n게스트: Nur Asifah Md Hasan\n예약 #97019363 · 예약사이트 번호 6847785859\n예약사이트: Booking.com\n사이트 예약번호: 6847785859\nBeds24 예약번호: 97019363\n숙박: 2026-12-03 ~ 2026-12-04\nOMS가 생성한 비밀번호를 도어락과 Beds24 LOCK_PIN에 등록했습니다.");
  assertEquals("도어락 비밀번호 등록 완료",n.title);
  assertEquals("Seoulnest · 객실 101\nNur Asifah Md Hasan\n예약사이트: Booking.com\n숙박기간: 12.03 ~ 12.04\n예약일: 미확인",n.body);
 }
 @Test public void bookingTimeFollowsStay(){PopupNotice n=PopupNotice.parse("[IOT 도어락 비밀번호 등록 완료]\n예약사이트: Booking.com\n숙박: 2026-12-03 ~ 2026-12-04\nOMS가 생성한 비밀번호를 도어락과 Beds24 LOCK_PIN에 등록했습니다.\n예약일: 12.01 18:07");assertEquals("예약사이트: Booking.com\n숙박기간: 12.03 ~ 12.04\n예약일: 12.01 18:07",n.body);}
 @Test public void failureKeepsActionAndOrdinaryTextUnchanged(){assertNull(PopupNotice.parse("예약 #123 문의"));assertNull(PopupNotice.parse("\n"));assertTrue(PopupNotice.parse("[IOT 도어락 처리 실패]\nSeoulnest · 객실 101\n게이트웨이 연결을 확인해주세요.").body.contains("게이트웨이 연결을 확인해주세요."));}
 @Test public void timestampIsStableNotPopupOpeningTime(){ZoneId zone=ZoneId.of("Asia/Seoul");assertEquals("12.1 오후 6:14",PopupNotice.time("2026-12-01T09:14:05.232455Z",zone));assertEquals("알림 시간 정보 없음",PopupNotice.time(null,zone));assertEquals("알림 시간 정보 없음",PopupNotice.time("bad",zone));assertEquals("알림 시간 정보 없음",PopupNotice.time("0",zone));}
}
