# Community overhaul changelog — December 10, 2026

This document covers the current overhaul. It does not mark the entire requested project complete.

## Deployed release

**Commit:** e54131b7ed85087e3adab0dfefb57918a6539bbe (master).
**Production:** https://play.pageflare.net, release e54131b7ed85.az5Uu9.
**Hosted validation:** GitHub Actions run 48654003930 passed.

### Repository and operations
- Fast-forwarded master from 80a2254 to 77989fe before implementation, bringing in the existing player-account/community-moderator branch.
- Inspected SQLite schema, account/session handlers, room handlers, SSE, moderation UI, production service and updater.
- Took private SQLite/configuration backups; verified SQLite integrity before deployment and took another fresh DB backup immediately before updating.
- Used the existing updater and private internal application port. Preserved HTTPS, proxy configuration, private-browser patches, environment files, game assets, rollback releases and persistent data.
- Verified exact active production revision and checked service logs after restart.
- Created persistent implementation checklist docs/COMMUNITY-OVERHAUL.md and updated the production PROGRESS.md.

### Centralized enforcement and pause bug
- Added one server policy layer consulted by main messages, room messages, access checks and room creation.
- Added independent database-backed platform, main-only and selected-room restriction scopes. Selecting one room provides the individual-room scope.
- Platform pauses apply to existing and subsequently created rooms, guests and accounts.
- Added reasons, issuing actor, creation time, optional expiration and independent revocation.
- Added an append-only audit table for new policy issue/revoke actions.
- Expiration is evaluated against server time on each relevant action. Connected clients receive policy changes and expiry refreshes over SSE.
- Removing one restriction does not remove another overlapping restriction.
- Kept legacy main-only locking and slow-mode behavior; relabeled the main-only control explicitly.
- Added administrator emergency controls for scoped pauses and supported community restrictions. The full requested emergency-control suite is still incomplete.
- Added infrastructure for independently scoped account mutes/access bans. Existing legacy account mutes/bans remain enforced.
- Reads current player restrictions from storage rather than trusting stale caller objects.
- Main-only access restrictions permit unrelated room history/sends.
- Platform access bans close affected streams; live message broadcasts filter scoped access bans.

### Session security and moderator protection
- Replaced stable account-ID bearer cookies with cryptographically random 256-bit session credentials.
- Stores SHA-256 token hashes, creation and expiration timestamps; no plaintext session credentials in the session table.
- Added session revocation on logout and immediate connection draining for that identity.
- Revalidates sessions at stream heartbeat and caps retained session credentials per identity.
- Added one-time migration for legacy anonymous cookies to preserve existing anonymous identity records.
- Rejects registered account IDs as login credentials. Old registered sessions must sign in again.
- Preserves accounts, password hashes, display names, IDs, roles and moderation records.
- Prevents limited community moderators from warning/muting other community moderators; full administrator review is required.
- Preserves same-origin request checks, request-size limits, login/request rate limits and existing moderator-key authorization.

### Main and room chat reliability
- Replaced room-history polling every four seconds with live room-message events over the existing SSE stream.
- Room switching no longer recreates the SSE connection.
- Added room-message deduplication in the interface and idempotent retry handling on the server.
- Main and room sends now share content validation and a combined flood budget.
- Room moderator warnings display inside room views instead of being hidden by the main-chat-only notice condition.
- Added scoped policy banners to affected views; paused send controls reflect server state.
- Fixed room-clear/delete event parsing and prevented main-message deletion events from removing unrelated room messages with matching numeric IDs.
- Added a room-message sender index and removed repeated room-schema initialization from ordinary reads.
- Fixed moderation-page compatibility with responses lacking optional activity-statistics data.

### Database compatibility
- Added community_sessions, community_legacy_sessions, community_restrictions and community_audit.
- Added session user/expiry, active restriction and room sender indexes.
- Schema initialization uses an IMMEDIATE transaction, rolls back failures and closes the failed connection.
- No database reset or deletion of existing community records.

### Verified results
- Local full suite: 180 passing tests, plus subsequent targeted scope, persistence, API, widget and shutdown regressions.
- Type checking, lint and production builds passed; hosted validation passed.
- Isolated loopback production-build tests used two separate users on desktop/mobile Chromium: live room exchange, pause banner propagation, direct-API denial, revocation and logout passed.
- Public live regression: Cookie Clicker initialized, clicking increased cookies, saving/reloading retained progress; native/packed 2048 initialized, accepted input and reloaded on desktop/mobile.
- Production games, Movies and soundboard HTTPS routes returned healthy responses. HTTP health alone is not claimed as playback/gameplay verification.
- Room-history requests over 8.5 seconds: 3 before, 1 after, in each tested viewport (one initial request; no periodic polling).
- Room-switch single samples, before→after: desktop 211→215 ms; Chromebook-sized 126→192 ms; mobile 124→113 ms. No consistent switching-latency improvement established.
- JS transferred in the first public comparison: 231031→232047 bytes.
- Isolated indexed room-sender query benchmark: median 1000-query batch 240.324→11.496 ms, 95.2% lower query cost, with 100k synthetic messages and 300 users. This is not a page-load speedup claim.

## Deployed performance batch — 9d3c7ef

- Loads the heavier chat module and creates the chat session/stream only when requested.
- Opens the panel on the first click and keeps it mounted across shared-shell navigation afterward.
- Added retryable module-loading error feedback.
- Defers history reads until the session identity is ready.
- Batches broadcast recipient authorization instead of running a policy-query pair per connection; individual HTTP actions remain authoritative.
- Added equivalence tests comparing batch authorization with individual policy evaluation.
- Added a lazy-launcher regression and reproducible fan-out benchmark.
- Added tools/test-community-browser.mjs for repeatable isolated two-user tests. It refuses non-loopback targets to prevent accidental production-wide pause tests.
- Targeted 13-test run, lint, type checking and production build passed. Full suite passed 184 tests in 36 files. Final isolated two-user browser checks passed on desktop and mobile, including messaging, pause enforcement, revocation and logout.
- Staging confirmed zero chat requests/streams before activation and one stream after activation. Initial staging JS transfer 224281 B; after chat activation 231534 B. Public verification after deployment measured 232047→225969 bytes before chat activation (about 2.62% lower), zero chat requests/streams before activation, and 233234 bytes after activation. Live desktop/mobile Cookie Clicker save/input/reload and native/packed 2048 input/reload passed again. Active production is 9d3c7efeba2bcabde5eb7f7d92e4ba9285a794bf; GitHub run 48656735744 passed.
- Synthetic fan-out benchmark: median of five 100-broadcast batches, 280 identities, 4907.880→172.359 ms (96.49% lower measured authorization cost).

## Not yet implemented or fully verified

- Expanded public/private/invite-only room architecture, memberships, invitations, granular room roles, ownership transfer, archiving, discovery/sidebar and notification preferences.
- Complete unified sanction metadata, warning history/severity/acknowledgment, appeals, expanded granular RBAC/hierarchy and redesigned moderation workspace.
- Integrated room reporting/moderation queues, room-specific pins/replies/mentions, blocking and remaining chat quality-of-life features.
- Privacy-conscious account relationship records/reviews, interactive graph and moderation case management.
- Full observability, all requested performance metrics, virtualized large lists, and the complete requested regression matrix.
- Physical Chromebook, physical Android/iPhone and Safari testing. Current mobile results use Chromium emulation.
- Existing provider-dependent game export limitations documented in the previous progress log remain unresolved by this community overhaul.

## Backup and rollback

Verified backups are private under /opt/carter-games-production/backups. Keep all existing backups and rollback releases. To roll back application code, restore the previous release symlink and restart carter-games-production; preserve additive database tables. Do not automatically restore an older DB because that would discard subsequent messages. Old releases do not understand new hashed-session cookies, so rollback can require signing in again. Prefer a forward security fix where possible.

## Resources

Root volume approximately 125 GiB, 76% used, 31 GiB available at the last checkpoint. No production data, credentials, backups or rollback releases deleted.

## Room moderation foundation — verified release candidate

- Added persistent room settings/memberships, local owner/moderator permissions and individual grants, descriptions/categories/icons/rules, limits, discovery/filtering, favorites/recent rooms, notification preferences and unread tracking.
- Added membership enforcement for private/invite-only history, details, sends and live events. One transport has individually authorized room subscriptions; inaccessible private policy metadata is redacted.
- Added hashed, expiring, use-limited, revocable invitations using URL fragments so invitation codes do not reach normal request logs.
- Added ownership transfer, archiving, soft deletion, scoped mutes/bans/kicks/pauses/slow mode, independent revocation, protected-account/hierarchy checks and explicit platform-vs-room sanction authority.
- Added room message reports/evidence, private reporter IDs, report resolution, pin/delete actions and room audit views.
- Retired insecure legacy guest-ID credential exchange before making member IDs visible. Opaque sessions and all stored identity/content records are retained; older unmigrated guests must start a new session or sign in to a saved account.
- Added bounded 8 KiB request handling for valid multibyte rules; message length remains 500 characters. Room retry IDs now persist across uncertain delivery.
- Full suite passed 202 tests/38 files. Final build/lint/types passed. Actual desktop/mobile two-user private and global moderation browser flows passed, including landscape and keyboard-sized composer bounds. Backup-clone migration preserved 17 prior content/identity/session tables; legacy retirement flags intentionally changed.
- Private creation remains disabled by default until this access-enforcing release is verified as the rollback floor. Deployment hash/status is recorded in the production progress log after activation.
- Alternate-account graph and expanded platform moderation dashboard remain unimplemented; these are the next priorities.


## December 11 — room foundation deployed

99ddbfd and c31dbb2 implement persistent membership, public/private/invite-only access enforcement, granular room grants, secure expiring/revocable fragment invitations, directory/preferences/unread cursors, scoped moderation, reporting/pinning/deletion, ownership transfer and non-destructive archive/delete. Additive migration and quick_check run before release activation. Legacy UUID guest credentials retired; opaque sessions and all existing content/accounts retained. Private creation enabled only after c31 became the minimum safe rollback floor. Live private-only desktop/mobile multi-session workflow and keyboard/landscape checks passed; no destructive global tests on production. Local full suite 202 tests passed before the subsequent migration-gate regression, lint/types/build passed; hosted runs 48672078657 and 48672882114 passed. Physical Safari remains unverified. Relationship graph and expanded platform dashboard remain the next implementation batch, not completed by this release.

## December 11 — relationship review backend and graph

Backend commit b6493c5 adds restricted, audited human relationship review: pending/suspected/confirmed/insufficient/dismissed states, evidence classifications, confidence, reasons, independent review history, stale-edit protection, bounded search/pagination and evidence retention. The interactive dashboard workspace adds account/relationship selection, zoom/pan/fit/fullscreen, status/account filters, expandable neighborhoods, collapsible branches, an accessible list, account/evidence sidebars and mobile layouts. No IP/device tracking, automatic associations, or sanction transfer. Legacy identity dates remain unknown; only new identities get actual creation timestamps. No new dependency or public port.

Local full suite: 212 tests / 39 files passed, including nine relationship regressions. Lint/types and final production build passed. A private backup clone migration retained all 27 existing tables unchanged. Staging test selector failures (wrapped select labels and an empty Next route-announcer) were corrected without weakening application-error checks. Production remains c31 pending staging completion, commit, hosted CI and deployment. See docs/RELATIONSHIP-REVIEWS.md for access, retention, API, rollback and explicit limitations. Full platform RBAC, cases/appeals and broader dashboard sections are still unfinished.


December 11, 12:49 UTC — graph production activation verified: 345e27d0c60b88f9c7ab0345717d49d0cb218b05, release 345e27d0c60b.645ILm. Hosted 48784956805 passed; pre-activation transactional migration and quick_check passed, service active/enabled, exact SHA and public HTTPS/graph unauthorized denial verified. Live desktop/mobile gameplay passed (/tmp/carter-graph-live-gameplay.log); live private-only multi-session messaging and moderation/invites/access tests passed (/tmp/carter-graph-live-rooms.log). No new runtime errors observed. Full privileged graph workflow was tested in staging; no plaintext production moderator key available, so privileged public graph CRUD is not claimed verified. No credential rotation or production test relationships. Current graph includes actual human review/data persistence, not a mockup. Broader dashboard/cases/platform grants/appeals remain unfinished. Root usage 78%, ~29 GiB free.


## December 11 — expanded room administration and audit workspace

Backend 0b399b7 adds bounded, audited full-administrator directory/inspection/action/audit APIs. UI adds actual Rooms and Audit Logs sections, visibility/search/pagination, private inspection without joining, reused room settings/permissions/moderation/report/invitation/history controls and read-only structured audit details. Main emergency controls are labeled Emergency. All controls use working server endpoints. Credential inputs now wait for hydration, fixing early mobile key-input loss.

216 full tests passed; the added readiness regression and related targeted tests passed. Final lint/types/build passed. Desktop/mobile administrator workflows and original player-facing room workflows passed staging. No checks disabled; a concurrent-run inventory timeout passed serially without changes. Five warm loopback samples measured compact room inspection at 29.564 ms / 1,925 B versus 50.978 ms / 19,347 B with the legacy global overview. No general public-site speed claim. See MODERATION-WORKSPACE.md for API, operational details, evidence and limitations. UI commit/hosted CI/deployment next; production remains verified 345e27d until activation.


December 11, 13:20 UTC — dashboard release 5469bdfb2a1338f22d3bd437b4cd9a1fce017260 active. Hosted 48789540597 passed 217 tests plus lint/types/build. Fresh backup verified; no schema changes for this release. Exact SHA, active/enabled service, public route and all four new admin API unauthorized 403s verified. Live desktop/mobile gameplay and private-only chat/moderation/invite/access/keyboard/landscape tests passed (/tmp/carter-workspace-live-gameplay.log, /tmp/carter-workspace-live-rooms.log). Privileged root workflows passed staging; absent plaintext production moderator key means privileged live CRUD remains unverified. No key rotation, credential disclosure or fake production records.

## December 11 — moderation case foundation and scoped graphs

Backend 98fb264 adds protected persistent cases, statuses/priorities/assignment/resolution, optimistic metadata versions, independent append-only notes and audit timeline, validated bounded evidence snapshots, case pagination and server-scoped relationship data. Related relationships associate their documented participants without confirming ownership or transferring sanctions. UI adds a real Cases workspace, metadata/notes/evidence/history controls, scoped interactive case graphs, active-case indicators and relationship-to-case navigation. No new dependencies/services/ports.

Local full suite 226 passed, subsequent targeted regressions 22 passed. Backend hosted 48794234652 passed 228; final UI suite will contain 230 after two graph regressions. Final lint/types/build passed. Desktop/mobile case and global graph workflows passed, including actual curved edge selection, XSS-safe text, two-context notes/conflicts, evidence preservation, case resolution and associated-case navigation. Staging process restart retained all case records. Migration clone retained all 30 prior tables unchanged. Vertical SVG edges previously had zero-width interaction boxes; curved card-border paths fix selection. Small clusters now fit the available canvas.

UI commit/CI/deployment next; production remains verified 5469 until activation. This is a root-only case foundation, not complete platform RBAC, warnings, reports/appeals or every original case requirement. See MODERATION-CASES.md for limits and rollback.


December 11, 13:58 UTC — case foundation deployed: 85beef07c284311c7956c4ebcd2e41b9952ff60b at /opt/carter-games-production/releases/85beef07c284.ovXVt1. Hosted 48795875460 passed 230 tests/41 files, lint/types/build. Fresh backup verified; transactional additive four-table migration and quick_check passed before activation. Exact active SHA, service active/enabled, public HTTPS and all six unauthorized case API 403s verified. /tmp/carter-cases-live-gameplay.log and /tmp/carter-cases-live-rooms.log passed desktop/mobile gameplay plus private-only multi-session messaging/access/invites/moderation/keyboard/landscape checks. No demonstration cases/relationships seeded in production. Privileged live case CRUD remains unverified without an existing production key; staging workflows and actual process restart persistence passed. Immediate rollback 5469 retains the additive tables; never restore an old DB automatically. Prefer a case-capable ongoing floor for protecting case-only inactive guest participants.

## December 11 — permanent sign-in names and retained alias review

Backend f229cf6 freezes the saved login credential while display names/reset remain functional. Registration/rename changes and previous-name records are atomic. Saved names are reserved against impersonation/duplicate registration; anonymous generation checks both namespaces. Existing password hashes/salts, IDs, sessions, roles, room/warning/sanction/case links remain. Moderator public labels use current display names. A database guard protects against older username-mutating code paths. Current saved names are preserved; no historical credentials are reconstructed.

Adds owner-only login-name responses/account stream updates, explicit saved-name account display, administrator-only audited prior-name search/profile and bounded history (20 changes/90 days). Account registration checks platform access bans. Profile selection preserves the graph view. No new dependency/service/port/environment.

Hosted backend 48800624985 passed 241 tests / 42 files; full local 239 plus final 11 targeted identity checks passed, build/types/lint passed. Real desktop/mobile account flows across sessions, reserved-name protection, privileged history review, promotion labels and unauthorized denial passed. Existing two-user messaging/pause/logout/no-polling regressions and actual process-restart identity persistence passed. Clone migration retained all 34 earlier tables unchanged. UI commit/CI/deployment next; production remains 85beef0 until activation. See IDENTITY-CONTINUITY.md for retention and rollback constraints.


December 11, 14:33 UTC — identity release 79e1a1669c88d3c68adbefd0692814be2e589ab7 deployed at /opt/carter-games-production/releases/79e1a1669c88.1hhPLS. Hosted 48802450819 passed 241 tests/42 files, lint/types/build. Fresh backup and clone verification retained all 34 previous tables unchanged; permanent-login guard/name-history migration and quick_check passed before activation. Exact active SHA, service active/enabled, public history API unauthorized 403 and deployed schema/guard verified. Live desktop/mobile gameplay plus private-only multi-session messaging/access/invites/moderation/keyboard/landscape tests passed (/tmp/carter-identity-live-gameplay.log, /tmp/carter-identity-live-rooms.log). Registered-account/root-history workflows passed staging, including separate sessions and restart; no existing production password or moderator key is available, so registered/root live CRUD is not claimed. No demo registered accounts were created in production. Preferred rollback floor is now identity-capable code; keep its database guard rather than restoring/mutating saved login names.

## December 11 — granular existing moderator action grants (release pending)

Backend 552d9b1 passed hosted CI and 249 tests. Adds server-authoritative per-moderator allow/deny/default decisions, independent restoration, dashboard revocation, demotion/peer safeguards, audited changes and working report reopening. Full administrators retain separate authority; private room/case/relationship/site-owner powers are not delegated. Permissions UI and actual desktop/mobile restricted-staff workflows passed isolated staging. Readiness-gated editing establishes a verified rollback floor before changes are allowed. No credentials, existing roles or user records rewritten; clone retained all 35 earlier tables unchanged. UI commit/deployment/activation pending. See MODERATOR-CAPABILITIES.md for exact scope and rollback constraints.


## December 11, 23:53 UTC — moderator permissions deployed and enabled

Verified release 1d2521482c829492d89d38801c70d5df597b1c07 is active at /opt/carter-games-production/releases/1d2521482c82.KeqCIU. Hosted CI48900224299 passed all249 tests/43 files, lint/types/build; final staging desktop/mobile and restart tests passed. Fresh verified backup: backups/permissions-20261211T234809Z. Updater additive migration and integrity check passed. Active/enabled systemd, exact revision, public HTTPS200, capability health protocol and production error journal verified. Live desktop/mobile gameplay and private-only multi-session room checks passed (/tmp/carter-permissions-live-gameplay.log, /tmp/carter-permissions-live-rooms.log).

Guarded active-release helper enabled permission editing; readiness1, existing grants0, quick_check ok. No staff grants changed for production testing. Root/staff CRUD and denial tested isolated staging, not privileged live without existing credential. 1d25214 or newer is now the capability-enforcing rollback floor. Do not roll back to cap-unaware code with community APIs enabled; retain all DB data and guard tables. No data restore needed or performed.

Next source-only batch: transactional bulk room-message removal (1–50, existing grants, full scope validation, soft hide/evidence/audit), compatible private SSE batch delivery, authoritative loaded-ID reconciliation on reconnect, mobile selection controls. Five backend/reconciliation and one stream regression passed; full lint/types/tests/build/browser verification pending. No new dependencies/schema/ports.


## December 11, 23:59 UTC — room bulk removal and reconnect recovery verified

Source milestone ready for commit: existing room delete-messages grant now supports atomic 1–50 message soft hides, all-ID scope validation, pin clearing, evidence preservation and audit. Accessible mobile-wrapping selection UI adds reason/confirmation. One compatible SSE batch uses existing private audience checks; old clients receive individual legacy events. Loaded-ID reconciliation removes missed deletions after reconnect; bounded tombstones prevent stale in-flight HTTP resurrection and old-room paging responses are ignored.

Full local suite254/44 files passed, plus new reconnect integration test and final targeted7/3 files passed (expected hosted255/45). Lint/types/production build passed. Actual staging desktop/mobile three-context tests passed selection/removal, member API denial, actual interrupted SSE/missed-event recovery, private discovery/invites/messaging/mute/revoke/moderator/ban/archive/delete and keyboard-sized/landscape bounds (/tmp/carter-bulk-browser-final.log). Test harness first used an exact status locator that missed appended online counts; corrected; actual TCP interruption now verified through a temporary loopback-only proxy. Fresh desktop/mobile global relationship graph regression passed (/tmp/carter-bulk-graph-regression.log). No new dependencies/schema/ports in production.

Commit/push, hosted CI and pinned deployment next. Production remains healthy1d25214, permission editing enabled with no grants changed. Retain that capability-aware rollback floor. Next development: protected paginated room-message review in administrator inspector, with purpose/reason, private access audit, hidden evidence labels and scoped bulk actions. Then warnings/appeals/report/case and broader role hierarchy requirements remain.


## December 12, 00:08 UTC — room bulk release verified in production

af124aa458b5d1dd8c172a69a165f5e52f9efbc5 active at releases/af124aa458b5.RMeMNT. Hosted CI48902390655 passed255 tests/45 files, lint/types/build. Backup backups/room-bulk-20261212T000203Z verified; updater migration/integrity succeeded. Exact revision, active/enabled service, HTTPS200, capability protocol, retained ready1 and DB quick_check passed; no production error-level journal entries. Live owned-private desktop/mobile selection/bulk removal, ordinary member API denial, multi-session messaging/access/invites/moderation/archive/delete and keyboard-sized/landscape bounds passed (/tmp/carter-bulk-live-rooms.log). Live CookieClicker input/save/reload, native2048 invalid-save recovery/directional input and packed2048 play/reload passed desktop/mobile (/tmp/carter-bulk-live-gameplay.log). Actual dropped-SSE/missed-delete recovery passed staging, not claimed as a destructive public-network test. No staff grants altered. Immediate rollback1d25214 remains capability-aware; retain all DB data.

Dashboard message review remains SOURCE ONLY. Lint/types passed; new4 private-evidence authorization/purpose/pagination/audit/scope tests passed. Full suite currently encountered existing 5-second inventory-fixture timeout under overlapping validation load; no timeout/check changed. Complete current run, then build staging, run tools/test-admin-workspace-browser.mjs and rerun full suite serially before commit. No production migration for this batch. Do not deploy until these tests pass.


## December 12, 00:21 UTC — audited room-message review verified, ready for release

Full-administrator Rooms inspector now has explicit purpose-gated private message review, cursor-based35-row pages, close/clear behavior, stable author/message IDs, server timestamps and labeled retained removal evidence. Scoped selected-message removal uses the existing atomic room handler, confirms intent/reason and reauthorizes the evidence view. Private reads are independently full-admin authorized, rate limited and audited with purpose/cursor/count; no content copied into access logs, no credential/session/reporter fields returned and no implicit membership/invitation/read-marker effects.

Final serial suite259 tests/46 files passed (/tmp/carter-message-review-tests-serial.log); unchanged inventory fixture passed2.683s. Initial overloaded run258passed/one inventory timeout was resolved by serial scheduling, no check disabled or timeout raised. Lint/types/production build passed. Desktop/mobile actual inspector purpose gating, removal, hidden labels, close/privacy, existing pause/revoke/direct-send enforcement, audit filtering and outsider denial passed (/tmp/carter-message-review-browser.log). Actual staging process restart preserved opaque owner session/private membership/original message IDs/text/timestamps and hidden evidence actor/time (/tmp/carter-message-review-restart.log). Common changed-source credential-pattern scan and diff whitespace review passed. No dependencies/schema/env/service/port changes. See ADMIN-ROOM-MESSAGES.md.

Next: commit/push this verified batch, hosted CI, fresh private backup, pinned updater deployment, exact revision/service/HTTPS/protocol and denied API checks, then live gameplay and owned-private room regression. Production remains healthyaf124aa until activation; keep af124aa as immediate rollback and capability-aware1d25214 as minimum floor. Privileged live root CRUD and physical Safari/Android remain unverified. Next implementation after release: bounded pagination of older case notes/timeline (currently latest50 only), then remaining warning acknowledgment/appeals, report/case collaboration and broader platform role hierarchy. Do not mark the overall overhaul complete.


## December 12, 00:30 UTC — administrator message review production verified

14885c733a302b393d4196a83d100ce502b8be89 active at releases/14885c733a30.b4uoSs; hosted48905212056 passed259/46 plus lint/types/build. Fresh backup backups/message-review-20261212T002414Z verified. Updater integrity/migration succeeded (no new schema in this batch). Exact SHA, active/enabled restart-always service, HTTPS200, capability health, retained permission readiness1/quick_check and unauthorized private evidence403 verified. No production error-level journal entries. Live owned-private desktop/mobile multi-session messaging/access/invites/mute/revoke/moderator/ban/archive/delete, actual bulk selection/removal/member denial, keyboard/landscape bounds and CookieClicker/native+packed2048 input/save/reload passed (/tmp/carter-message-review-live-rooms.log, /tmp/carter-message-review-live-gameplay.log). Privileged private evidence CRUD remains staging-verified only without an existing production key; no credentials rotated or fake public fixtures seeded. GitHub PUBLIC/defaultmaster verified. Disk74%,33GiB available; no persistent data/backups/rollback releases removed by this work.

Next source-only case-history batch has4 backend +1 UI +11 existing case tests passed. Serial validation pipeline session91828 runs lint/types/full tests, source build, staging restart/readiness and tools/test-case-browser.mjs. Logs /tmp/carter-case-history-*.log. Do not start heavy parallel jobs. Finish/inspect actual older/newer/latest notes/timeline and graph-position browser results, then diff/secret review, commit/push, hosted CI, fresh backup/pinned deploy and live verification. Minimum rollback floor1d25214; immediate14885c7. Remaining broader requirements unchanged: warning history/acknowledgment/appeals, report assignment, full platform hierarchy/delegation, multi-assignee/evidence-unlink/case appeal/retention workflows and remaining chat/room refinements.


## December 12, 00:34 UTC — legacy bulk-stream regression fixed on master

4b6ac305f7e1b8f0d75946d7d1ebd047e53242cb committed/pushed independently of unfinished case UI. Root cause: fallback for older clients enqueued each of50 deletion events separately, tripping existing negative-queue protection during a single synchronous action and losing later IDs. Expanded stream test reproduced missing IDs before fix (/tmp/carter-legacy-burst-before.log). Encoder now packs those same legacy SSE event records into one bounded chunk; no new protocol, audience relaxation or raised queue limit. All50 IDs and continued legacy connection plus stream privacy/ban, shutdown and bulk permission/evidence regressions passed8/3files (/tmp/carter-legacy-burst-after.log). Targeted lint and full type check passed. The fixture uses older archived timestamps so historical spam cleanup does not count as50 newly sent messages; production anti-spam unchanged. Hosted CI48906569643 pending. Production remains verified14885c7.

Case-history first pipeline stopped correctly at a test-only TypeScript error (unsupported exact property on Testing Library role queries). Corrected without suppressing checks; full types passed. Resumed serial pipeline session1616: final touched-test lint, full suite, disk check/source build, staging restart/readiness, real desktop/mobile case pagination/graph regression. Logs /tmp/carter-case-history-*.log. No heavy overlap. Prefer deploying the verified combined case+legacy release once all checks pass; if case verification blocks, deploy verified4b6ac30 alone after CI with backup and live checks. No schema changes in either batch. Capture exact SHA and progress before starting another major feature.


## December 12, 00:39 UTC — complete case-history paging verified, ready for release

Older notes/timeline access now works through full-admin case-history API and independent50-row Older/Newer/Latest panels. Accurate next cursors use51-row indexed peeks. Case-specific authorization, kind/positive integer validation, per-actor rate limit and access audit are enforced; page access does not copy sensitive text into general audit logs or modify case metadata. Concurrent appends do not shift old cursor boundaries. Failed authorization clears displayed evidence. No parent-case reload, graph reset, new connection or polling loop.

Final full264 tests/48 files passed (/tmp/carter-case-history-tests.log), lint/types/build passed. Actual staging desktop/mobile tests passed older/newer/latest original notes, original case-create timeline access, bounded pages and unchanged graph viewport; prior two-investigator notes/stale metadata/evidence snapshots/pending relationship links/actual scoped graph/human resolution/XSS-safe text/unauthorized denial/responsive layout also passed (/tmp/carter-case-history-browser.log). Initial test-only role-query exact typing error was corrected without disabling checks; final types and suite passed. No dependencies/schema/env/service/port changes. Changed-source common secret-pattern and diff review passed. See CASE-HISTORY.md.

Legacy-stream4b6ac30 passed hosted48906569643 (259/46). New case-history commit/push/hosted CI next; then fresh backup and pinned deployment containing both fixes, exact SHA/service/HTTPS/protocol and denied API checks, live owned-private room/bulk and representative gameplay verification. Production remains healthy14885c7 until activation. No privileged live root CRUD or physical Safari/Android claims. Next remaining major task: unified immutable scoped warnings/history/acknowledgment/appeals, preserving legacy current warnings and shared authoritative action checks with a safe enforcement-capable rollback floor; report assignment, full platform hierarchy/delegation, multi-assignee/evidence-unlink/case appeals/retention tooling remain unfinished. Do not mark the overall overhaul complete.


## December 12, 01:20 UTC — warning history verified, ready for release

Existing platform warnings now retain original evidence as staff issue another notice or clear the current one. Additive community_warning_history with target/cursor and projection indexes, immutable-original-evidence trigger, transactional history/current-projection/audit writes, actual HTTP-authorized actor context, and warning-participant identity retention. Startup imports only missing known current notices with exact original times/text and unknown actors; it also reconciles known current notices written during an older-release rollback without inventing overwritten history. No import marker or changes to existing metadata are needed. Prior01:02 one-time-marker design was replaced before any production migration.

Lazy own history in chat options and explicit authorized selected-Players review are functional, with bounded50-row paging, current/earlier/cleared labels, plain-text rendering, clear-on-close/identity handling and abort of in-flight reads. Open own histories refresh using the existing warning event, without polling/connections. Own reads exclude private staff IDs and remain available during bans without room/chat/admin access. Staff reads independently require fresh dashboard/users.warn permissions; peer-staff review stays full-admin-only. Clear-warning permissions unchanged. Existing moderator bans were already enforced; only their inconsistent platform-ban HTTP400 denial is normalized to403. No claim of fixing an authorization bypass. Full administrator key remains the explicit existing bypass; forged client actor/role fields ignored.

Full271 tests/49 files passed (/tmp/carter-warning-history-final-tests.log); final newly added UI cancellation plus updated reconciliation/policy/capability regressions passed16/3 files (/tmp/carter-warning-history-final-targeted.log), expected hosted full272/50. Lint/types/build passed. Desktop/mobile actual issue/overwrite preservation/clear, player+admin review, XSS-safe text, banned self-history with denied community access, close/privacy/overflow passed (/tmp/carter-warning-history-browser.log). Actual staging process restart preserved original IDs/text/timestamps/cleared state and import idempotence (/tmp/carter-warning-history-restart.log). Final migration-clone-v2 in backups/warning-preflight-20261212T010006Z retained ALL36 prior table fingerprints and ALL existing metadata unchanged; current warning evidence count preserved, integrityOK. Pointer /tmp/carter-warning-history-backup-path. Common changed-source credential-pattern and complete diff review passed. Production schema is still untouched; service healthyca61421.

Next: commit/push this coherent backend/UI batch to master, hosted CI must pass. Fresh backup and final clone verification, pinned updater migration/integrity/deploy, exact SHA/service/HTTPS/protocol and denied history API checks, live owned-private room/bulk/gameplay regressions. Root privileged issue/read/clear tested staging only; no plaintext production key, do not rotate. Prefer history-aware rollback after verification; keep previous ca61421 emergency release and all ledger data. Older code records no new history; new startup can only recover known current notices, not overwritten/cleared notices lost during old-code operation. This is warning-HISTORY foundation only: full scoped formal warnings/severity/expiration/room actions, acknowledgment/appeals, case links and retention administration remain unfinished. No acknowledgment requirement or extra punitive permission enabled. Future acknowledgment-required issuance needs a verified enforcement floor/activation guard. Read WARNING-HISTORY.md.


## December 15 — domain migration release prepared

New primary URL: https://play.thecarter.xyz. DNS and a separate valid Let's Encrypt certificate are configured through the existing Nginx Proxy Manager. Application canonicals/Open Graph URLs, sitemap and robots now use the new origin. Relative APIs/SSE, strict host-only cookies, approved-browser authentication and existing credentials remain. No production environment file contained an old-domain origin or callback. Logos, game artwork and infrastructure ports are unchanged.

Added a local-only, validated device backup/recovery page to preserve supported browser saves, preferences, statistics, media favorites/progress and saved AI conversations across origins. Conflicts are kept by default; failed writes roll back; credentials and active sessions are excluded. Existing accounts must sign in again. Explicit old-domain recovery/assets/account-API exceptions preserve export and guest-to-account recovery; normal old paths/query strings will permanently redirect after the pinned release is production-verified.

Validation before commit: lint, type checking and production build passed; full suite 277 tests/51 files passed, followed by all six final domain tests including quota rollback. Actual desktop and mobile staging tests passed separate-origin cookie isolation, downloaded export/import, restored 2048 interaction, unchanged original saves, existing-account reauthentication and stable private-room identity. A fresh production database clone retained every existing table's records and integrity after additive migration. Hosted CI and production cutover remain required; operational deployment SHA, backups and live verification are recorded in the production PROGRESS.md. Broader warning acknowledgment/appeals and community overhaul requirements remain separate unfinished work.


## December 15 — domain migration production verified

Application release 044bcf5eb2ce397ec55eb9b42d2620b0726cac9f is active under the existing carter-games-production service at https://play.thecarter.xyz. Hosted validation49572414619 passed278 tests/51 files, registry validation, lint, type checking and production build. Pinned updater migration/integrity succeeded; systemd remains enabled with Restart=always. Canonical metadata verified across eight routes; sitemap contains389 new-origin URLs and robots references the new host.

Actual live desktop/mobile gameplay passed Cookie Clicker input/save/reload and native/imported2048 input/reload, including malformed-save recovery. Separate live sessions exchanged messages in owned private rooms; invitations/access denials, scoped mute/revoke, moderator assignment, ban revocation, archiving/deletion, bulk removal, member denial and mobile keyboard/landscape bounds passed without modifying real users' rooms. Actual administrator sign-in, relationship graph/case reads, ordinary-user administrative denial, approved-browser authentication/spoof protection, AI streaming and soundboard catalog passed.

Both HTTP/HTTPS legacy normal paths return301 to the new host with exact paths/query encoding preserved. Explicit old HTTPS recovery document, Next assets and account/chat API remain for local-data export and old guest registration; HTTP account access is denied. After redirect activation, a real public-browser test downloaded a save on the old recovery page, imported it on the new origin and played a restored2048 merge to score132, while the original save remained128. Next.js normalizes the root canonical without a trailing slash; cutover guard a305c82 now parses exact canonical links and rejects foreign/insecure/path-mismatched URLs. No provider restrictions or security controls were weakened.

Existing database/config/certificate backups and rollback releases are retained outside Git; no database reset/restoration or unrelated service changes. Disk75%,32GiB free, about9GiB RAM available; no error-level service journal entries after activation/cutover. Authentication cookies cannot transfer: existing users sign in again; device-local data uses explicit export/import. External provider/partitioned storage cannot be extracted. Physical iPhone Safari/Android and sign-in using an existing approved-browser user's password were not tested; approved account hashes/access controls were preserved. Broader community warning acknowledgments/appeals and other unfinished overhaul requirements remain unfinished. Infrastructure/verification/documentation-only follow-ups do not alter the deployed application bundle. See production PROGRESS.md for private backup locations and current service revision.


## December 15 — obsolete direct public test relay closed

Final listening-port audit discovered a previously retained carter-games-public.socket/service exposing45.131.65.252:3100 and broad UFW3100 TCP/UDP IPv4/IPv6 allow rules. This bypassed the intended NPM-only ingress. Backed up both unit files and UFW rules privately before changing them. Disabled/stopped only that redundant Carter test relay and removed only the broad3100 allows. The dedicated10.0.27.1 bridge relay allow from NPM10.0.27.2 remains, along with loopback application3100. Unrelated services and NPM host configuration unchanged.

Verified public relay inactive/disabled, no public3100 listener, direct45.131.65.252:3100 connection refused, private ingress and application active, public HTTPS/community health still200. Reboot persistence is preserved through enabled private relay/application and disabled public test socket. This is a migration security correction, not removal of a production feature. Do not re-enable the old public testing relay or restore its broad firewall allowance during rollback.
