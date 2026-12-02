package com.oneminute.guesthousemanager;
import org.junit.Test;
import static org.junit.Assert.*;
public class BriefingRosterTest {
 @Test public void legacyRowsKeepOnlyRoomNameAndSite(){
  BriefingRoster b=BriefingRoster.parse("[메시지 브리핑] 12.01 19:00 ~ 12.02 09:00\n■ 예약관리\n보고할 사항 없음\n\n■ 체크인 명단 · 2026-12-02\nR2 · 9023 HIU TING SHUM · 2026-12-02~2026-12-05 · Booking.com · 비번 설정 / 발송 예정\n504 · 19Nerea Valera Barroso · 2026-12-02~2026-12-08 · Airbnb · 비번 미설정\n\n■ 청소\n확인 필요");
  assertNotNull(b);assertEquals(2,b.rows.size());assertArrayEquals(new String[]{"R2","9023 HIU TING SHUM","Booking.com"},b.rows.get(0));assertArrayEquals(new String[]{"504","19Nerea Valera Barroso","Airbnb"},b.rows.get(1));assertTrue(b.before.contains("예약관리"));assertTrue(b.after.contains("확인 필요"));
 }
 @Test public void unrelatedOrInvalidTextFallsBackWithoutLosingContent(){assertNull(BriefingRoster.parse("일반 메시지"));assertNull(BriefingRoster.parse("[메시지 브리핑]\n■ 체크인 명단 · 2026-12-02\n오늘 체크인 예정 게스트 없음"));assertNull(BriefingRoster.parse("[메시지 브리핑]\n■ 체크인 명단 · 2026-12-02\n확인할 내용"));}
}
