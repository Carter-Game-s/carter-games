# Community overhaul — persistent implementation checkpoint

Started 2026-12-10 on master after fast-forward pull to 77989fe. Production initially 80a2254. Root disk 76%, 32 GiB available. Preserve existing source patches, rollback releases and community data.

## Current status — December 12

Production14885c733a302b393d4196a83d100ce502b8be89 is deployed and verified. Relationship review/interactive graph, room foundation/scoped moderation, cases foundation, stable login-name separation, existing moderator capabilities, room bulk removal/reconnect recovery, and audited private-room message review are implemented. The full requested overhaul is not complete. Source-only case-history pagination is in validation. See IMPLEMENTATION-CHECKPOINT.md and the latest /opt/carter-games-production/PROGRESS.md entry before acting on older notes.

## Original architecture and confirmed issues (historical)
Next.js App Router, React, Bun execution, node:sqlite WAL, single-process SSE and Nginx Proxy Manager. Global chat has SSE; public rooms poll every four seconds. Existing stable player IDs, accounts, usernames, messages, warnings, reports, labels, moderation records and rooms must survive. Existing moderator-key and limited community-moderator authorization must remain.

Confirmed: room send bypasses main locked state; warnings are hidden in rooms; duplicate room sends throw instead of returning success; room user rate queries lack index; room schema creation repeated on reads. Account cookies currently contain stable player IDs; a moderator-visible identifier must never be accepted as an authenticated bearer credential. Prioritize session correction before new permission APIs.

## Implementation checklist
Status vocabulary: pending, implementing, tested, deployed. No untested feature is complete.

- [x] Phase 1 (deployed and verified): centralized policy; platform/main/selected/individual pauses, overlap, expiry, actor/reason/audit; direct API enforcement; live propagation; warning visibility; session isolation.
- [ ] Phase 2 (partial: lazy chat, indexed queries, bounded fan-out and actual baselines/comparisons deployed; broader performance goals remain): reproducible performance baseline, frontend/database/realtime optimization, measured comparison.
- [x] Phase 3 core foundation (deployed and verified; remaining advanced room workflows continue under later phases): persistent room membership, visibility, invitations, granular room permissions, ownership, archive, discovery/navigation and live subscriptions.
- [ ] Phase 4 (scoped restrictions, existing-role capabilities and dashboard foundation deployed; full warnings/acknowledgment/appeals and role hierarchy remain): independent scoped sanctions, warnings/acknowledgment, granular RBAC/hierarchy, dashboard, reports, appeals.
- [ ] Phase 5 (interactive graph/evidence review and cases foundation deployed; multi-assignee, delegated permissions, unlink/history/appeal/retention workflows remain): evidence-only relationship review and interactive graph, audited restricted access, cases and append-only collaboration.
- [ ] Phase 6 (partial: pins/unread/preferences/mobile controls exist; complete structured replies/mentions/blocking/notifications remain): replies/mentions/pins, unread state, notifications/blocking, accessible/mobile interfaces.
- [ ] Phase 7 (per-release automated/browser/security/health checks exist; comprehensive final acceptance and physical Safari/Android/privileged live CRUD remain): comprehensive regression/security/performance/browser validation, production release and verified rollback.

## Safety and migration
Private verified SQLite backup and config copies taken before modifications, under /opt/carter-games-production/backups (not Git). Additive schema changes only; do not reset tables. Rollback uses a verified capability-enforcing release plus service restart; minimum floor1d25214, immediate verified rollback for the current batch14885c7. Never reactivate capability-unaware code with community APIs enabled. Retain all additive tables, identity guard and data. Restoring a DB backup requires stopping writes and administrator coordination, as it discards newer messages. Do not restore automatically.

## Benchmarks
Baseline and limited comparisons are recorded below and in the latest checkpoint. Broader optimization remains ongoing. Measure real HTTP and SQLite timings and bundle payloads; do not equate synthetic timings with end-user gains. Browser verification must test separate identities and deny unauthorized API requests. Use staging database and loopback service for destructive moderation tests; never pause actual player conversations merely to test.

## Checkpoints
- 2026-12-10: pulled master, inspected schema/services/frontend. Verified backup integrity. Implementation in progress; no overhaul changes deployed yet.

Baseline captured against unchanged production 80a2254 using fresh Chromium profiles, unthrottled VPS network, one observation per viewport (not statistically representative):

| Viewport | DOMContentLoaded | Room switch | Room-history requests in 8.5 s | JS transferred |
| --- | ---: | ---: | ---: | ---: |
| Desktop 1280×900 | 1858 ms | 211 ms | 3 | 231031 B |
| Chromebook-sized 1366×768 | 421 ms | 126 ms | 3 | 231031 B |
| Mobile 390×844 | 1086 ms | 124 ms | 3 | 231031 B |

An isolated in-memory SQLite sender-query benchmark (100k synthetic messages, 300 users; median of seven 1000-query batches) measured 240.324 ms without the sender index and 11.496 ms with it (95.2% reduction in this query cost). Reproduce with `bun benchmarks/community-query.ts`. This does not imply a corresponding overall page-load improvement.

First-batch verification checkpoint:
- Shared persisted policy checks added to sends, room creation and access. Four pause scopes; reason, actor, optional expiry, independent revocation and append-only new-policy audit. Legacy main-only lock kept and clearly labeled.
- Main and room messages share content and flood policy; room retry IDs are idempotent. Shared legacy account mutes/bans read afresh, avoiding stale callers.
- One SSE connection survives room switching; public room messages update through it, replacing 4-second polling. Warnings visible in either chat view.
- Random 256-bit session credentials replace account-ID bearer cookies; stored only as SHA-256 hashes. Logout revokes the token and drains that identity's streams. Session validation also runs at heartbeat. Up to 20 retained tokens per account. Legacy anonymous cookies migrate once; registered accounts must sign in again rather than accept public IDs as credentials.
- Targeted policy/API/widget and process-restart tests passed. Full suite passed 180 tests; lint, typecheck and production build passed. Additional final scope/privacy regression is being checked before commit.
- Private loopback production-build staging on 3190 with an isolated SQLite database passed two-browser desktop/mobile messaging and pause API enforcement, immediate banners, revocation, session logout and no horizontal overflow. Observed send-to-visible latencies 263 ms desktop, 435 ms mobile (one sample each). Room switching did not open a second SSE; just one history request over 8.5 seconds, versus three previously. These are functional/small-sample measurements, not universal latency claims.
- All-chart relationship review, expanded room architecture and most requested moderation/dashboard functions remain pending; do not mark the overall overhaul complete.

Migration details: schema initialization now applies additive tables/indexes in one SQLite IMMEDIATE transaction, rolling back and closing the failed connection on error. Existing tables/IDs/messages are retained. New tables: community_sessions, community_legacy_sessions, community_restrictions, community_audit. New indexes: token user/expiry, active restriction lookup, room-message sender. Main-only access bans do not block unrelated room HTTP history/sends; live broadcasts consult scoped access too. Platform access bans drain the affected live streams immediately. Account IDs are not session secrets.

Final first-batch review: additional API regression confirms a main-only account access ban blocks main history but permits unrelated room history and sending. Global access bans now close active streams, and message broadcasts filter scoped access. Additive migrations are transactional. Latest build, targeted security/persistence tests and shutdown/widget regressions passed. Staging rerun follows the final build before push.

Release 1: e54131b7ed85087e3adab0dfefb57918a6539bbe pushed, GitHub validation 48654003930 passed, production updater completed and exact active revision verified. Live Cookie Clicker save/input/reload and native/packed 2048 input/reload passed desktop/mobile. Public games, Movies and soundboard HTTP routing healthy. Public room-history checks observed 3→1 requests over 8.5 seconds; room-switch samples 211→215 / 126→192 / 124→113 ms across desktop/Chromebook-sized/mobile. No consistent switching speedup established. JS transfer grew 1016 B in the first batch. No secrets included in Git. Production progress log updated.

Performance batch 2 (in progress): source includes request-triggered chat code loading and connection creation, preserving the mounted widget across shell navigation after activation. Broadcast authorization is computed once per event for connected account IDs, while HTTP actions retain authoritative individual checks. The isolated 280-identity fan-out benchmark measured 4907.880→172.359 ms per 100 broadcasts (median of five batches; 96.49% lower synthetic authorization cost). Reproduce with `bun benchmarks/community-fanout.ts`. Added policy-equivalence and lazy-launcher regressions; targeted 13-test run and typecheck passed. Lint and production build passed. Full suite passed 184 tests in 36 files. Loopback desktop/mobile two-user tests passed, including pause enforcement, logout and no repeated room polling. Idle verification observed zero chat requests/streams before activation and one stream after activation.

The reusable `tools/test-community-browser.mjs` is deliberately restricted to loopback targets. Run only with an isolated staging DB and private test administrator key file: COMMUNITY_TEST_URL, COMMUNITY_TEST_ADMIN_KEY_FILE and PW_BROWSER_PATH select the fixture and Chromium executable. Never reuse production credentials or run its pause commands against live conversations.

Room foundation checkpoint (source only, not deployed): new room schema/service, membership-enforced HTTP/SSE, hashed expiring invitations, local granular capabilities, scoped moderation, transfer/archive/soft deletion, reports/pins, directory/controls. Backend and stream privacy tests pass; final type/lint/full tests and browser checks still required. COMMUNITY_PRIVATE_ROOMS defaults off so an access-enforcing compatible rollback floor can be deployed before enabling private creation. Never fall back to a pre-membership release with community APIs enabled after private data exists. Graph/cases/platform RBAC/full warning and appeals workflows remain pending.


Current December 11 status: room foundation deployed in 99ddbfd/c31dbb2, private creation enabled and live private-only desktop/mobile tests passed. Original architecture/issue notes above are historical; rooms now use one membership-filtered SSE connection and opaque sessions. Relationship backend b6493c5 passed CI. Interactive evidence-review graph passed actual desktop/mobile staging workflows; UI commit/deployment next. Full suite 212 tests passed. Cases, expanded platform RBAC, full warnings/appeals and remaining community workflows are still pending. See IMPLEMENTATION-CHECKPOINT.md and the production PROGRESS.md for the current release and exact next steps.
