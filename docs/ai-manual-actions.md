# AI manual Actions and retained history

The six-column workbook includes 번호(No), 분류(Category), 문의 항목(Topic), 처리 방식(Action), 객실번호(Room), 답변 내용(Answer). Legacy two/five-column imports retain a uniquely matched topic's configured Action. The migration adds 답변만 to existing rows without altering their answers, scope, or channel settings.

| Action | Behavior |
|---|---|
| 답변만 | Existing grounded-answer and staff escalation behavior; no task |
| 즉시 To do | Actual guest problem/service request queues a shared property task |
| 미해결 시 To do | Give grounded guidance; explicit unresolved/staff request or unsupported answer queues a task; otherwise wait 30 minutes for a specific resolution, then create a confirmation task |

The existing model call classifies only applicable manual topics; empty answers never become factual grounding. Manual message drafts do not enqueue work. New manual tests enqueue actual tasks from their scoped editor snapshot, including unsaved Actions, independently of live AI channel enablement. Test tasks have a `[모의테스트]` prefix and their own per-test conversation identity; repeated finish/status calls cannot duplicate them. The test dialog shows queued/registered/waiting/retry state and polls status without another AI call. Regular To do registration notifications apply; mock tests never send guest replies or emergency alerts. Old tests are not backfilled. Emergency escalation remains independent. Tasks use all active property staff with any-one completion, the guest's original question, topic, receipt time, and a safe internal conversation link. Tasks are not automatically marked complete from a guest reply.

A private durable event queue is processed once per minute by `oms-ai-actions`. Open issues deduplicate per property/channel/conversation/topic. For live conversations the worker rechecks Action/channel/conversation settings; for mock tests it validates the stored test snapshot, records errors and retries task creation without rolling back AI delivery or charging. Existing assignment notifications and To do reminders apply. `ai_action_events.error` and `ai_action_issues.error` expose registration failures to operators.

`ai_history_records` holds the latest 1,000 display/export records per property. Existing authenticated/shared-property authorization gates 20-row pagination and all-retained-row export. Operational message/outbox and credit ledgers are not deleted. No historical actions are replayed during installation.

Standard icon catalog: CHECKIN I-sign-in-alt, CHECKOUT I-sign-out-alt, UPGRADE I-arrow-up, PINSET I-key, MIDCLEAN I-broom. Copy the lines into Beds24 → Settings → Account → Preferences → Booking Info Code Presets; Booking Show Icons → Yes. Existing unrelated custom codes are retained. This does not alter doorlock passwords or add Info Items to bookings automatically.

Validation (install dependencies from tests/attendance-nfc first):

```
NODE_PATH=tests/attendance-nfc/node_modules node tests/guest-ai/actions-history.cjs
NODE_PATH=tests/attendance-nfc/node_modules node tests/guest-ai/manual-test-todos.cjs
NODE_PATH=tests/attendance-nfc/node_modules node tests/guest-ai/manual-test-todos-browser.cjs
node tests/guest-ai/actions-edge.mjs
NODE_PATH=tests/attendance-nfc/node_modules node tests/guest-ai/history-pages.cjs
NODE_PATH=tests/attendance-nfc/node_modules node tests/guest-ai/excel-chat.cjs
NODE_PATH=tests/attendance-nfc/node_modules node tests/guest-ai/settings-mobile.cjs
node tests/online/booking-icons-edge.mjs
```
