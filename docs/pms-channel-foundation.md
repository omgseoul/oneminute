# Channex preparation foundation

## Delivered before an account exists

PMS → **채널 연동 준비** (`pms-channel-preparation.html`) lets an owner inspect a property and explicitly refresh a preparation snapshot. Both `property_settings` and `messages` permissions are enforced on the server. All data access uses the existing OMS session authorization; table access and internal import are denied to browser roles.

The importer reads only existing local `online_connections`, `online_bookings`, `rate_settings` and `rate_days`. There are **no external API calls**. It writes four new private tables only. The production Beds24 path remains unchanged. The importer does not read trial stays, guest messages, PINs, payment data, credential vaults or inventory `name2` (which can contain a PIN).

| Identity | Meaning | Rule |
|---|---|---|
| OMS UUID | Stable property-scoped entity identity | Generated once; repeat imports retain it |
| Provider binding | Beds24 or future Channex internal ID | Scoped by property, provider, provider-property, entity kind |
| Site reservation number | `apiReference` / `ota_reservation_code` | Keep as a string, including leading zeros; never fall back to provider ID |

Physical unit bindings use `roomId:unitId`. Units are not OTA room types. Repeated OTA reference numbers do not merge bookings (one reservation can contain several rooms). Source reconnection retires previous bindings without deleting IDs. Cached bookings with a missing/mismatching provider-property ID are excluded and reported. Cache absence is **not** interpreted as an OTA cancellation.

`pms_entity` is a preparation snapshot, **not yet the authoritative PMS booking/inventory ledger**. It intentionally contains only minimal operational fields, not guest names. Existing guest-facing functions still use their current tables. There are no live synchronization triggers or automatic activation. A refresh date does not mean that Beds24 was freshly fetched. Existing cache timestamps and missing values must be checked. Rate rows are observations, not certified sell rates; date endpoints do not prove gap-free coverage. Beds24 base prices and multipliers are preserved without guessing rate-plan mappings.

## Offline adapter contract

`supabase/functions/_shared/channel-contract.mjs` implements identity extraction, property-isolated ARI validation and batching. It is not connected to a sender or live UI price changes. Availability and restrictions use separate payloads. Final sell prices use decimal **strings**, avoiding Channex's integer/minor-unit representation. Unsupported currencies require explicit precision configuration. One planning operation is limited to the next 365 property-local calendar days (an OMS policy, not a claimed Channex maximum). Unknown mappings, unknown prices, currency mismatches and past dates are rejected. Repeated changes to one cell are coalesced. HTTP 200 with warnings is marked for review. “Accepted” means queued at Channex, not verified on the OTA.

## Dependency audit and next work

| Existing OMS area | Current dependence | Required replacement / gate |
|---|---|---|
| PMS calendar | `pms_trial`, separate simulation data | Native production booking/assignment ledger; never silently promote trial stays |
| Property inventory | `online_connections.properties`, Beds24 room/unit IDs | Review canonical room types, unit quantities, capacity and mapping |
| Reservations | `online_bookings`, reconciliation, Beds24 booking IDs | Durable Channex revision inbox, save-before-ACK, dedupe, retry and fallback feed polling |
| Rates | `rate_days`, `rates.mjs`, Beds24 calendar writes | Native final sell rates/restrictions + reviewed rate plans; persistent outbox, delta batches, throttling and retries |
| Guest messages / AI | Beds24 message threads, outbox and automation triggers | Provider adapter and exact channel capability check; preserve sent history and suppress migration replay |
| PIN / web check-in | OTA reference policy already enforced; booking linkage still provider-specific | Bind to OMS booking ID while retaining issued PINs, old check-in links and delivery state |
| Future bookings / blocks | Cached history may be partial or stale | Fresh full future-booking/block reconciliation; exceptions reviewed before cutover |
| Channel ownership | Beds24 currently publishes | One writer per property/channel; no simultaneous competing rate/inventory writers |

### Next implementation order

1. Review the preparation report, source mismatch cases and missing refs; prove future-reservation and room/rate coverage. Direct bookings need an OMS-generated guest reference, not a fabricated OTA reference.
2. Build a native production PMS ledger, quantities, manual blocks, room assignment and revision/audit rules. Define Beds24 as the current source of truth during this phase.
3. Add a durable revision inbox and transactional processing/ACK worker; suppress replay of guest messages and PIN creation during migration. Separate revisions from booking IDs and preserve multiroom records.
4. Add the persistent outbound queue, idempotent latest-state updates, bounded retries, backoff/Retry-After, dead-letter review and change audit. No delivery may be enabled without verified mappings and an explicit property cutover.
5. After staging signup, create test property/room types/rate plans, verify auth and actual API payloads, webhooks/feed recovery, cancellations/modifications, currency/occupancy restrictions and mappings.
6. Channel messages: current detailed docs list Booking.com, Airbnb and Expedia. Agoda message support is not confirmed; obtain channel-specific confirmation before replacing existing AI messaging. Listing creation/content editing are not assumed available.
7. Channex certification from actual PMS screens; offline tests are not certification. Confirm production terms and live OTA ownership/authorization.
8. Pilot one property. Match future reservations using channel + site reference + room/date details with manual exceptions; keep existing PINs, links and sent messages. Reconcile inventory, prices and actual OTA displays. Record cutover cursor, final Beds24 feed reconciliation and rollback owner. Existing bookings' later changes/cancellations must remain routable.
9. Expand only after pilot stability. Retire Beds24 only when future reservations, messaging, AI, check-in and locks have a proven replacement.

## Verified documentation (2026-12-23)

- [Start integration](https://channex.io/start-integration)
- [Connect first property / migration](https://channex.io/connect-first-property)
- [ARI fields and partial warnings](https://docs.channex.io/api-v.1-documentation/ari)
- [Current and planned rate limits](https://docs.channex.io/api-v.1-documentation/rate-limits): current ARI limit is 10 requests/minute/property for each of availability and restrictions; other expanded limits on that page are explicitly planned. Recheck at implementation time.
- [Booking data](https://docs.channex.io/api-v.1-documentation/bookings-collection)
- [Messages](https://docs.channex.io/api-v.1-documentation/messages-collection)
- [Certification](https://docs.channex.io/api-v.1-documentation/pms-certification-tests)

## Validation and rollback

Run `npm ci --prefix tests/attendance-nfc --ignore-scripts`, then `NODE_PATH=tests/attendance-nfc/node_modules node tests/pms/channel-foundation.cjs`, `node --test tests/pms/channel-contract.mjs`, and the browser test after Playwright Chromium installation. CI checks PostgreSQL transactions/auth, stable IDs, source scoping, preservation of source tables/PINs/messages, offline ARI contracts and 320/390/760/1280px layouts. Synthetic fixtures only.

Rollback: remove the preparation link/page if needed; stop calling the preparation RPC. Existing Beds24 functionality has no dependency on the added schema. Keep prepared IDs for future reconciliation; no operational data rewrite is needed. This change does not register an account, connect an OTA, enable a sender, change a rate, send a message or generate a PIN.
