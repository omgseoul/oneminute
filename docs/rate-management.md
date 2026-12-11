# OMS 요금 관리

온라인 관리에서 요금 관리 → 매출 관리 → AI 승인·로그 순서. 요금 달력, 자동 배율, 변경 이력 탭을 제공한다. 기존 예약 금액은 수정하지 않는다.

## 운영

1. 지점 선택 후 새로고침으로 Beds24의 객실, 날짜별 재고, Daily Price 1–16, multiplier, 신규·확정 예약을 읽는다.
2. 2027년 전체(다음 연도 바로가기) 또는 임의 기간을 선택하고 요금 일괄 입력에서 대상 객실·요일·Daily Price 항목·금액을 입력한다. 서버가 기존 값을 읽어 변경 미리보기를 저장하고 사용자가 적용하면 해당 필드만 전송한다.
3. 자동 배율에서 관리할 객실, 예약률 범위, 숙박일까지 남은 일수, 선택적인 적용 날짜, 조정률을 지정한다. 규칙 중복은 저장할 수 없다.
4. 특별 기간의 기본 정책은 최저 배율 보호. 200%에 -10% 조건이 있어도 200% 유지. 고정은 항상 200%. 조정 허용을 명시적으로 고르면 180%. 할인은 전날 결과가 아닌 시즌 배율(일반일 100%)을 기준으로 재계산한다.
5. 기본 모드는 추천이며 자동 관리 객실은 선택 전까지 비어 있다. 자동 모드를 저장하면 기존 Beds24 worker를 통해 6시간마다 선택 기간을 갱신하고 배율만 적용한다. 추천 모드도 객실 선택·저장 이후 동일 주기로 자료를 수집한다. 정지는 추가 변경만 중단하며 기존 배율을 복원하지 않는다.
6. 변경 이력에서 반영 확인 또는 이전 값 복원을 사용한다. 전송 중/결과 불명인 변경이 있으면 추가 쓰기를 막는다. 다른 곳에서 수정된 값은 덮어쓰거나 복원하지 않는다.

## 자료와 계산

예약률 = 신규·확정 예약 수 / (신규·확정 예약 수 + Beds24 판매 가능 수량). 판매 중단 및 재고 제한이 반영되므로 물리적 객실 점유율과 다를 수 있다. 예약 데이터는 페이지 전체 수집 완료 후에만 저장한다. calendar 누락/판매 가능 수량 미확인/판매중지 날짜는 자동 적용에서 제외한다. 객실 유형별 또는 관리 대상으로 선택한 객실 전체를 기준으로 계산한다. 하루의 모든 선택 객실 데이터가 있어야 합산 예약률을 사용한다.

금액은 Daily Price 1 × 배율의 참고값이며 인원·숙박일수·파생요금·OTA 보정은 포함하지 않는다. API에 multiplier는 200%=2.0으로 보낸다. 수동 배율이 있고 OMS의 마지막 확인 배율과 다르면 특별 기간을 명시하기 전까지 보호한다. 기존 Yield Optimiser/외부 요금 도구와 같은 날짜를 중복 관리하지 않는다.

일별 관측 기록은 수집 시작 후 쌓인다. 전월·전년 비교는 현재 관측일의 전월·전년에 해당하는 날짜에 수집한 대응 숙박일 자료만 사용한다. 없는 자료는 null로 처리하며 0%로 대체하지 않는다. 대응일이 없는 월말은 그 달 말일로 맞춘다. 가격 변경의 인과효과를 주장하지 않는다.

## 구현·검증

`rate_control`은 service_role 전용. Edge에서 유효한 관리자 세션 및 지점의 property_settings/messages 권한을 먼저 확인한다. 클라이언트는 자격증명이나 임의 payload를 얻지 못한다. 설정 revision, 적용 전 기존값 비교, 서버 저장 미리보기의 10분 유효기간, 단일 쓰기 잠금, 응답별 성공 검사 및 재조회 일치를 사용한다. 기본가/배율 외 재고·예약 필드는 쓰기 허용하지 않는다. 부분 실패는 uncertain으로 보존하고 자동 재전송하지 않는다.

검증: `node --test tests/online/rate-model.mjs`, `node tests/online/rate-database.cjs`, `node tests/online/rate-ui.cjs`. 테스트에는 가상 예약·금액만 사용하며 실제 요금 변경은 하지 않는다.

## 2026-12-11 screen organization

The shared month/week/custom range controls now feed four independent tabs: 예약률, 요금 설정, 자동 배율, 변경 이력. Occupancy opens first, with coverage as supporting text, a dated interactive chart, folded calculation notes, and a collapsed daily heatmap. The price tab shows Daily Price 1 and multipliers; historic occupancy is never substituted for a price. Historical price estimation remains disabled. Tab switches and heatmap expansion use cached data and do not import Beds24 data.

Revenue filters persist in localStorage under `oms-revenue-filters:<ownerId>` (fallback: employee/property ID). Property access is revalidated against the latest permitted list before restoring selection. Period mode, anchor, span, custom dates, booking basis, status, channel and custom aggregation are restored across navigation; tokens and booking data are never stored in this preference.
