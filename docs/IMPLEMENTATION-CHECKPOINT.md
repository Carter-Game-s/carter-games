# Carter Games community overhaul — resume checkpoint

Updated December 12, 2026. Preserve current design, all production data/secrets, existing services and rollback releases. Continue implementation; the overall task is not complete.

## Current verified production

- Production: 14885c733a302b393d4196a83d100ce502b8be89; check master for newer source-only milestones.
- Active release: /opt/carter-games-production/releases/14885c733a30.b4uoSs.
- Earlier critical release: e54131b7ed85087e3adab0dfefb57918a6539bbe.
- Current hosted CI48905212056 passed259 tests/46 files plus lint/types/build. Live desktop/mobile gameplay and owned-private room/bulk moderation passed.
- Production idle chat: zero requests/connections before activation. Initial JS 232047→225969 bytes. After activation 233234 bytes. No broad page-speed improvement claim.
- Real Cookie Clicker save/input/reload and native/packed 2048 input/reload passed desktop/mobile after both releases.

Current rollback floor: 1d2521482c829492d89d38801c70d5df597b1c07 or newer, with capability enforcement and private-room access controls. Permission editing is enabled; never roll back to capability-unaware code with community APIs enabled. Retain all additive tables, identity guard and data. Older instructions below are historical and superseded by this floor.

Current SOURCE ONLY: bounded case notes/timeline pagination has passed264 tests/48 files, lint/types/build and actual desktop/mobile older/newer/latest history plus graph-position/security regressions. Commit/hosted CI and deployment next. Legacy50-removal stream fix4b6ac30 is pushed and passed hosted48906569643; deploy with the verified case-history release. Production remains14885c7. Overall overhaul remains incomplete; no physical Safari/Android or privileged production CRUD is claimed. See the latest dated entries/live progress log for exact status.

## Room release deployed and verified

Source commits 99ddbfd and c31dbb2 deployed. Migration/quick_check ran before activation. COMMUNITY_PRIVATE_ROOMS=1 is enabled after establishing c31 as the minimum safe rollback floor. Live private-only desktop/mobile multi-session tests passed discovery/access denial, fragment invite, actual exchange, mute/revoke, moderator assignment, ban revocation, archive/delete, keyboard/landscape bounds. No destructive global tests ran against production. GitHub runs 48672078657 and 48672882114 passed.

Implemented public/private/invite-only access checks, persistent membership, owner/moderator roles, individual room grants, member limits, descriptions/categories/icons/rules, discovery/filtering/favorites/recent/unread preferences, isolated room subscriptions, invitations (hashed; expiry/use/revocation; fragment URLs), transfer/archive/soft deletion, scoped mute/ban/kick/pause/slow actions, independent revocation, reports with preserved evidence and reporter privacy, report review, pin/delete actions and room audit history. Global platform restrictions remain authoritative.

Security details:
- Client-visible policy must redact inaccessible private rooms. Authorization uses the separate unredacted enforcement state. Do not merge these paths.
- Restriction authority is explicitly stored as platform vs room; account role names do not determine whether owners can revoke a platform restriction.
- Legacy UUID guest bearer migration is retired before exposing stable member IDs. Existing opaque sessions, accounts, IDs, names and stored content remain. Unmigrated old guests receive a new session plus a notice; never accept a public player ID as proof of ownership.
- Private creation defaults OFF unless COMMUNITY_PRIVATE_ROOMS=1. Read/access enforcement remains ON even when creation is disabled.
- First deploy and verify this compatible access-enforcing release with private creation off. It becomes the rollback floor. Only then enable private creation and restart/test. Never roll back enabled private data to e54131b/9d3c7ef while community APIs are enabled; those versions lack membership enforcement.
- Additive migration uses one IMMEDIATE transaction. A clone of a private backup passed integrity; all 17 prior content/identity/session tables retained identical data. Only legacy retirement flags intentionally changed.

Validation:
- Full suite: 202 tests, 38 files, passed (/tmp/carter-rooms-tests-release.log).
- Lint/type checks passed; final production build passed (/tmp/carter-rooms-build-release.log).
- /tmp/carter-rooms-browser-release.log: desktop/mobile private discovery/history/send denial, fragment invitation, actual two-user exchange, scoped mute/revoke, moderator assignment, ban access revocation, archive/delete; keyboard-sized and landscape composer bounds passed.
- /tmp/carter-rooms-global-release.log: desktop/mobile global pause propagation/direct-API enforcement, revocation, one stream, no room polling and logout passed. Sample delivery 306/233 ms; no universal latency claim.
- Physical Safari/iPhone/Android not tested; Chromium emulation only.

## Immediate resume commands

1. Read this file plus /opt/carter-games-production/PROGRESS.md. The external progress log records the latest deployed hash after this checkpoint was committed.
2. In /opt/carter-games: `git status -sb`, `git log -5 --oneline`, `git fetch origin master`. Preserve any existing work; never reset/force-push.
3. Check `df -h /`, `readlink -f /opt/carter-games-production/current`, `cat /opt/carter-games-production/current/.release-revision`, and `systemctl is-active carter-games-production`.
4. Check /tmp/carter-rooms-deploy.log and `gh run list --branch master --limit 3`. Do not assume activation from a successful build.
5. If the room release is not deployed, take a fresh SQLite backup using SQLite backup API (not a raw copy of a live WAL database), verify integrity, and invoke `/usr/local/sbin/carter-games-update FULL_VERIFIED_SHA`. Retain the prior release.
6. Verify public HTTPS, API access denials, real browser room messaging and service logs. Confirm exact active revision.
7. Record the safe rollback release before enabling private creation. Add COMMUNITY_PRIVATE_ROOMS=1 only as a documented app environment setting, preserving all other values/file permissions; back up config first. Restart and verify. Do not alter unrelated Pageflare services.

## Reproducing isolated browser checks

- Source production build: `bun run lint`, `bun run typecheck`, `bun run test`, `bun run build`.
- Stop ONLY carter-community-staging before rebuilding source .next. Production uses isolated release directories and must not be stopped for a source build.
- Staging fixture: /tmp/carter-community-stage.env; isolated DB /tmp/carter-community-stage.sqlite; private test key /tmp/carter-community-stage-key. Never substitute the production DB or credentials. These are root-private and may need regeneration after reboot.
- If the transient unit was collected, recreate it:
  `systemd-run --unit=carter-community-staging --property=WorkingDirectory=/opt/carter-games --property=EnvironmentFile=/tmp/carter-community-stage.env /opt/carter-games-production/bun --bun run next start --hostname 127.0.0.1 --port 3190`
- Ensure HTTP readiness before testing. A stopped transient unit can disappear after reset-failed; do not assume `systemctl start` can recreate it.
- Set COMMUNITY_PRIVATE_ROOMS=1 in the isolated fixture env to test private creation. The file also needs PLAYER_CHAT_DB and PLAYER_CHAT_ADMIN_HASH. Generate a random 32-byte hex test key, write it privately to the key file, store only its SHA-256 hash in the env; never print it.
- Run with COMMUNITY_TEST_URL=http://127.0.0.1:3190 and PW_BROWSER_PATH=/root/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome:
  `node tools/test-room-browser.mjs`
  `COMMUNITY_TEST_ADMIN_KEY_FILE=/tmp/carter-community-stage-key node tools/test-community-browser.mjs`
- Both tools reject non-loopback targets. The latter pauses ALL chat; never run it against production conversations.

## Next priorities — explicit latest user steering

1. Finish/verify current room rollout and commit all verified work.
2. Interactive account relationship graph and expanded moderation dashboard, ahead of minor polish.
3. Use evidence-based manual reviews only. No fingerprinting, cross-site identifiers, IP-derived account associations or automatic sanctions.
4. Graph must use stable IDs, bounded/paginated data, actual records, restricted server-side access and audited reads/reviews. Suspected relationships must remain visibly unconfirmed.
5. Reuse existing moderation-key and account auth; limited community moderators must not receive relationship data by default. Implement granular capability checks before delegation.
6. Dashboard should expose actual room/sanction/report/relationship data with search/pagination and functioning actions. No placeholder tabs/statistics.
7. Cases, append-only notes/reviews, warning history/acknowledgment/appeals, expanded global RBAC/hierarchy and complete reporting remain unfinished. Preserve IDs/history when adding them.
8. Fix permanent login-name vs display-name separation with regression tests when working on identities; existing rename updates the account username. Do not fabricate legacy creation dates/name history.
9. Keep source/progress/changelog updated, commit/push tested batches to master, deploy stable builds and verify before starting another large batch.

## Explicit limitations

Relationship backend b6493c5 and UI 345e27d are deployed; desktop/mobile privileged workflows passed staging and live access-denial/schema/health checks passed. Privileged production CRUD remains unverified because no plaintext moderator key is available in this session. The case foundation and scoped case graph are implemented/staging-verified, with UI deployment pending. Expanded global roles/delegation, full unified warnings/appeals and remaining report/dashboard workflows are NOT implemented yet. Room foundation is substantial but does not include every requested feature (room warnings, bulk actions, full message reply/mention semantics, all notification workflows, etc.). Do not report the entire overhaul complete.

## Relationship release staging checkpoint — December 11

- Backend committed/pushed b6493c5; hosted run 48783577659 passed. UI commit follows this checkpoint.
- Full suite 212 tests / 39 files passed, including nine relationship regressions. Final lint/types/build passed.
- /tmp/carter-graph-browser-final.log: real desktop/mobile creation, pending→suspected→confirmed→dismissed, persistent four-entry history, stale-edit rejection, outsider denial, actual SVG rendering, zoom/keyboard pan/fullscreen and unsupported-fullscreen feedback, no horizontal overflow passed. Test selector issues were fixed; no genuine application errors suppressed.
- /tmp/carter-graph-backup-path identifies a private verified backup and migrated clone; all 27 prior tables remained unchanged. Do not print or commit private backup/config contents.
- Production is still c31 until this release is deployed. Run hosted validation before updater; verify exact active SHA and public routing/denials afterward. Do not seed relationship demo records in production.
- Next feature: expand the actual administrator room workspace and audited paginated moderation activity; then cases, report workflows, appeals and platform capability delegation. The graph remains full-administrator-only until delegation is explicitly implemented/tested.
- Fix permanent account login-name/display-name separation and retain bounded actual name history. Existing rename currently changes login username; do not invent old names/dates.

## Graph production verification — December 11, 12:49 UTC

- 345e27d deployed after hosted CI 48784956805 passed. Migration/quick_check ran before activation. Exact active SHA, service active/enabled, public HTTPS and unauthorized graph API 403 verified.
- /tmp/carter-graph-live-gameplay.log: live Cookie Clicker click/save/reload, invalid-save native 2048 recovery and packed 2048 directional input/reload passed desktop/mobile.
- /tmp/carter-graph-live-rooms.log: live private-only multi-session discovery/history/send denial, fragment invites, actual exchange, mute/revoke, moderator assign, ban revocation, archive/delete and mobile keyboard/landscape bounds passed. No global disruptive tests or graph demonstration records in production.
- Actual privileged graph CRUD was verified on the staging production build. No plaintext production moderator key is available in this session; it was not rotated or bypassed merely for testing. Public denial/schema/health and exact release verified live; privileged production graph UI remains an explicit verification limitation. Physical Safari remains unverified.
- Next source batch: root administrator Rooms directory/private inspector and Audit Logs; four targeted tests, lint/types passed. Full run had 215 pass / one timeout in the existing all-game inventory test (5.33s vs 5s limit) while other build/browser work overlapped. Re-run serially after build; do not suppress validation. Browser checks/build/commit still pending. No new schema migration in this batch.

## Administrator room/audit batch ready — December 11

- Backend 0b399b7 committed/pushed; UI commit follows. No new schema migration/environment/service.
- 216 full tests / 40 files passed serially; six targeted tests passed after adding one readiness regression (new total 217). Final lint/types/build passed.
- /tmp/carter-workspace-browser-final.log: real desktop/mobile private inspection without membership, scoped pause/revoke and direct-send enforcement, audit filtering, outsider denial and responsive layout passed.
- /tmp/carter-workspace-player-regression.log: regular owner/member private invite, messaging/moderation/revoke/archive/delete and keyboard/landscape workflows passed after reusing RoomTools for admin inspections.
- /tmp/carter-admin-inspection-benchmark.json: five warm serial loopback HTTP samples, median 50.978→29.564 ms and 19,347→1,925 B for legacy vs compact inspection. Endpoint-specific, not overall site performance.
- A pre-hydration mobile key-input loss was fixed by disabling credential controls until React handlers are ready; SSR regression passed. The old inventory timeout was resource contention: serial rerun passed unchanged (3.14 s).
- Next: push UI, wait for hosted CI, take fresh verified private backup, deploy the exact tested SHA, verify active revision/public denials/gameplay/private messaging and update PROGRESS.md. Keep 345 as rollback until verified.
- Then implement actual moderation case management and graph/case associations; keep it root-only until granular platform capabilities are fully implemented/tested. Also fix permanent login-name vs display-name separation with bounded real name history. Preserve all existing identities/password hashes.

## Dashboard production checkpoint — December 11, 13:20 UTC

- Backend 0b399b754a59625cdca945a813b83926346c5b3e and UI 5469bdfb2a1338f22d3bd437b4cd9a1fce017260 deployed. Hosted run 48789540597 passed all 217 tests, lint/types/build.
- Current service active/enabled, exact SHA, public HTTPS and all four new workspace API unauthorized 403s verified. /tmp/carter-workspace-live-gameplay.log and /tmp/carter-workspace-live-rooms.log passed desktop/mobile gameplay and private-only multi-session access/invites/messaging/moderation/keyboard/landscape tests. No new runtime errors observed.
- Same privileged-live limitation: no plaintext production key available; root CRUD verified in isolated staging, not falsely claimed live.
- New source-only case management is in development: schema/API/root workspace/case-linked graphs, persistent notes/history and optimistic edits. Nine case and nine graph targeted tests passed; clone migration retained all 30 prior tables unchanged. Lint caught one JSX apostrophe (fixed). Full validation/build/staging/commit remain required. No case schema has been applied to production.
- Backup/clone location pointer: /tmp/carter-cases-backup-path (private). Do not disclose configuration contents.


Case backend source milestone 98fb26449902e9b2f6faf7606bafb5438688f85b committed/pushed; protected case APIs, schema and scoped relationship data have passed the full 226-test run plus targeted cases/graph tests. No case deployment yet. Browser case workflow reached linking/graph display and exposed zero-width vertical SVG connector hit boxes; source fixed with curved card-border connectors. Added connector/layout/cap/HTTP regressions: final targeted 22 passed. Final rebuild /tmp/carter-cases-build-connectors.log and browser retest are pending. Keep production 5469 healthy. Do not mark the case UI complete until actual desktop/mobile graph selection, note/conflict/XSS/resolve tests pass. Next: finish rebuild, staging browser, process-restart check, source/secret review, UI commit/push/hosted CI and pinned deployment.


## Case UI ready for release — December 11

- Backend 98fb264 passed hosted 48794234652: 228 tests / 41 files, lint/types/build. UI commit follows. Local full 226 tests passed before four additional regressions; final targeted 22 passed (11 cases + 11 graph), giving a new complete suite of 230 tests once CI runs.
- Final production build and lint passed (/tmp/carter-cases-build-connectors.log, /tmp/carter-cases-lint-final-ui.log).
- /tmp/carter-cases-browser-release.log and /tmp/carter-cases-navigation-regression.log: real desktop/mobile case creation, two independent browser contexts appending notes, stale metadata rejection, immutable evidence links/snapshots, unconfirmed relationship/participant association, actual scoped graph edge selection, resolution, XSS-safe rendering, unauthorized denial, no horizontal overflow and global relationship→case navigation passed.
- Actual staging process restart preserved full case metadata/versions, notes, linked evidence and timeline. Global graph regression passed desktop/mobile (/tmp/carter-cases-global-regression.log), including human review states, zoom/pan/fullscreen/fallback and stale-edit denial.
- Fixed zero-width vertical SVG connector interaction boxes using curved paths between card borders. Small clusters use actual canvas width; explicit cluster filtering refits, while node/detail selection preserves the view. Case graph refreshes after relevant metadata/entity changes.
- Backup/clone migration preserved all 30 earlier tables unchanged. Four new tables; indexes for case list/search, entity targets and note/timeline history. No new dependency/service/port/environment.
- Production is still 5469 until UI hosted CI passes and pinned updater succeeds. Take a fresh backup immediately before updating, keep 5469 as immediate rollback and retain additive case tables. Do not seed demonstration cases in production. Privileged live CRUD remains unverified without an existing production key; do not rotate credentials solely for tests.
- Cases remain full-administrator-only, single-assignee and bounded to 100 related records/latest 50 notes/timeline. Multiple assignees/delegated grants, unlink workflow, history paging, case appeals/report assignment and case retention administration remain unfinished. See MODERATION-CASES.md.
- Next after verifying release: fix permanent account login-name/display-name separation and bounded real name history; then granular platform capabilities, unified warning acknowledgment/appeals and remaining moderation/report workflows. Preserve identities, hashes, memberships and all records.


December 11, 13:58 UTC — case foundation deployed: 85beef07c284311c7956c4ebcd2e41b9952ff60b at /opt/carter-games-production/releases/79e1a1669c88.1hhPLS. Hosted 48795875460 passed 230 tests/41 files, lint/types/build. Fresh backup verified; transactional additive four-table migration and quick_check passed before activation. Exact active SHA, service active/enabled, public HTTPS and all six unauthorized case API 403s verified. /tmp/carter-cases-live-gameplay.log and /tmp/carter-cases-live-rooms.log passed desktop/mobile gameplay plus private-only multi-session messaging/access/invites/moderation/keyboard/landscape checks. No demonstration cases/relationships seeded in production. Privileged live case CRUD remains unverified without an existing production key; staging workflows and actual process restart persistence passed. Immediate rollback 5469 retains the additive tables; never restore an old DB automatically. Prefer a case-capable ongoing floor for protecting case-only inactive guest participants.

Source-only next batch: freeze saved login usernames across display changes/reset; maintain atomic bounded previous-name history (20 changes/90 days); reserve saved names against impersonation; owner-only login-name responses/private account stream event; root-only retained-name search/profile; platform access check before account registration. Initial eight identity tests passed; private SSE-event regression added and being checked. Type check passed, lint and full test/build/browser/clone validation pending. Existing account usernames/hashes/roles/IDs/sessions are not rewritten/backfilled. No identity schema applied to production.


## Identity UI ready for release — December 11

- Backend f229cf6 passed hosted 48800624985: 241 tests / 42 files, lint/types/build. Full local run 239 passed before the final two guard/promotion regressions; targeted identity suite 11 passed.
- Final production build/lint/types passed. /tmp/carter-identity-browser-release.log passed desktop/mobile display rename/reset, stable saved-name login through a separate browser session, owner login-name display, saved-name reservation, administrator retained-name search/profile, moderator public-label correctness and outsider denial.
- /tmp/carter-identity-community-regression.log passed desktop/mobile live two-session room exchange, pause propagation/direct-API enforcement, revocation, one SSE/no polling and logout. Sample deliveries 645/637 ms on staging; no general latency claim.
- Actual staging process restart retained canonical login name, public alias and history. One diagnostic script initially encountered null usernames in guest rows before restarting; corrected without production changes. An initial browser locator omitted opening Chat options; corrected, then both layouts passed.
- Clone migration preserved all 34 original tables unchanged; new community_name_history plus indexes and a permanent-login UPDATE guard. /tmp/carter-identity-backup-path points to the private backup/clone. No account names/hashes/roles/sessions were rewritten or historical aliases guessed.
- UI commit/hosted CI and pinned deployment next. Take a fresh backup first; production remains verified 85beef0. Prefer the verified identity-capable release as ongoing rollback floor. Older versions can reject registered-name changes under the guard; do not drop it or restore old credentials for convenience.
- Next: granular existing moderator action permissions with server checks/audited changes, then unified warning acknowledgment/appeals and outstanding report/case workflows. No placeholder roles or controls.


December 11, 14:33 UTC — identity release 79e1a1669c88d3c68adbefd0692814be2e589ab7 deployed at /opt/carter-games-production/releases/79e1a1669c88.1hhPLS. Hosted 48802450819 passed 241 tests/42 files, lint/types/build. Fresh backup and clone verification retained all 34 previous tables unchanged; permanent-login guard/name-history migration and quick_check passed before activation. Exact active SHA, service active/enabled, public history API unauthorized 403 and deployed schema/guard verified. Live desktop/mobile gameplay plus private-only multi-session messaging/access/invites/moderation/keyboard/landscape tests passed (/tmp/carter-identity-live-gameplay.log, /tmp/carter-identity-live-rooms.log). Registered-account/root-history workflows passed staging, including separate sessions and restart; no existing production password or moderator key is available, so registered/root live CRUD is not claimed. No demo registered accounts were created in production. Preferred rollback floor is now identity-capable code; keep its database guard rather than restoring/mutating saved login names.

Next source-only batch IN DEVELOPMENT: granular existing community-moderator action capabilities (dashboard, main message hide/clear, report management/priority, warnings, notes, platform legacy mutes/unmutes and labels), root-only audited override workspace, fresh server checks, demotion/peer safeguards and a rollout readiness gate. These are existing-role capabilities, NOT a completed owner/admin/senior/trial hierarchy or private-data delegation. Eight targeted permission tests plus existing API regressions passed, type/lint checks passed before final helper adjustments. Need final lint/types/full tests, cloned migration and browser verification, commits/CI/deployment. No capability schema or grants applied to production.

Rollout design: management defaults locked in community_moderation_meta while enforcement remains active. After verifying the first capability-enforcing production revision, run infra/production/enable-moderator-permissions.ts from that active release with its full SHA and private environment as the app user. It verifies current release/protocol before enabling edits/auditing. This establishes a safe rollback floor before any staff denials exist. Never roll back later staff restrictions to older code with community APIs enabled; if genuinely necessary, back up configuration and disable community API DB configuration first while retaining all data.


## Interrupted permissions release resumed — December 11, 23:37 UTC

Pulled master (already current); preserved uncommitted permissions UI. Production verified healthy at 79e1a16, service active/enabled, HTTPS healthy, disk 78% / 28 GiB free. Backend 552d9b1 passed hosted 48805983416 and 249 tests/43 files. Interrupted build completed successfully; staging had only been intentionally stopped for that build (exit 143), not a production failure. Restarted isolated staging and actual desktop/mobile permission editor/restricted staff tests passed (/tmp/carter-permissions-browser.log). Final exact-source rebuild is /tmp/carter-permissions-build-release.log; UI label/pagination review completed.

Next: final build readiness/restart check, commit/push UI/docs/test harness, wait for hosted CI, take fresh backup, deploy the pinned UI revision, verify release/protocol and normal features, then run the verified-release activation helper to unlock editing. Keep editing locked until the capability-enforcing floor is verified. Next application feature: safe bulk room-message moderation using existing delete-messages grants, with transactional scope validation, audit and private-session propagation. Then remaining warnings/appeals/roles/case workflows.


## Permissions UI verified — December 11, 23:43 UTC

Final exact-source production build, lint/types passed. Desktop/mobile staging editor, denied warning controls/direct APIs, allowed notes, dashboard revocation, independent restoration, self-grant denial, demotion and no horizontal overflow passed (/tmp/carter-permissions-browser-release.log). Actual process restart retained denied permissions, reasons/actors and readiness; fixture restored independently. Backend 552d9b1 hosted 48805983416 passed. Local complete suite 249/43 files passed; clone retained all 35 prior tables unchanged and production editing remains locked until activation. UI commit/push/hosted CI and deployment next.

Production remains 79e1a16. After pinned deployment succeeds and active SHA/protocol/live checks pass, run enable-moderator-permissions.ts from that active release with its full SHA as carter-games, using the existing private chat EnvironmentFile. Verify readiness becomes 1 without modifying any staff grants. This release or newer becomes the permission-enforcing rollback floor; keep all new tables/data. Root credentials are not available for privileged public CRUD tests; staging checks are real and production denial/health tests remain required.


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

Resume migration: verify this release CI; take a fresh private SQLite backup; deploy the exact master SHA with carter-games-update; run tools/verify-domain-live.mjs and live owned-private-room/gameplay checks against the new origin; only then run migrate-domain.py redirect-old --expected-revision FULL_SHA. Verify old path/query redirects and recovery exceptions. Update production PROGRESS.md and CURRENT-CHECKPOINT.md. Do not restore/reset the live database.


## December 15 — domain migration production verified

Application release 044bcf5eb2ce397ec55eb9b42d2620b0726cac9f is active under the existing carter-games-production service at https://play.thecarter.xyz. Hosted validation49572414619 passed278 tests/51 files, registry validation, lint, type checking and production build. Pinned updater migration/integrity succeeded; systemd remains enabled with Restart=always. Canonical metadata verified across eight routes; sitemap contains389 new-origin URLs and robots references the new host.

Actual live desktop/mobile gameplay passed Cookie Clicker input/save/reload and native/imported2048 input/reload, including malformed-save recovery. Separate live sessions exchanged messages in owned private rooms; invitations/access denials, scoped mute/revoke, moderator assignment, ban revocation, archiving/deletion, bulk removal, member denial and mobile keyboard/landscape bounds passed without modifying real users' rooms. Actual administrator sign-in, relationship graph/case reads, ordinary-user administrative denial, approved-browser authentication/spoof protection, AI streaming and soundboard catalog passed.

Both HTTP/HTTPS legacy normal paths return301 to the new host with exact paths/query encoding preserved. Explicit old HTTPS recovery document, Next assets and account/chat API remain for local-data export and old guest registration; HTTP account access is denied. After redirect activation, a real public-browser test downloaded a save on the old recovery page, imported it on the new origin and played a restored2048 merge to score132, while the original save remained128. Next.js normalizes the root canonical without a trailing slash; cutover guard a305c82 now parses exact canonical links and rejects foreign/insecure/path-mismatched URLs. No provider restrictions or security controls were weakened.

Existing database/config/certificate backups and rollback releases are retained outside Git; no database reset/restoration or unrelated service changes. Disk75%,32GiB free, about9GiB RAM available; no error-level service journal entries after activation/cutover. Authentication cookies cannot transfer: existing users sign in again; device-local data uses explicit export/import. External provider/partitioned storage cannot be extracted. Physical iPhone Safari/Android and sign-in using an existing approved-browser user's password were not tested; approved account hashes/access controls were preserved. Broader community warning acknowledgments/appeals and other unfinished overhaul requirements remain unfinished. Infrastructure/verification/documentation-only follow-ups do not alter the deployed application bundle. See production PROGRESS.md for private backup locations and current service revision.


## December 15 — obsolete direct public test relay closed

Final listening-port audit discovered a previously retained carter-games-public.socket/service exposing45.131.65.252:3100 and broad UFW3100 TCP/UDP IPv4/IPv6 allow rules. This bypassed the intended NPM-only ingress. Backed up both unit files and UFW rules privately before changing them. Disabled/stopped only that redundant Carter test relay and removed only the broad3100 allows. The dedicated10.0.27.1 bridge relay allow from NPM10.0.27.2 remains, along with loopback application3100. Unrelated services and NPM host configuration unchanged.

Verified public relay inactive/disabled, no public3100 listener, direct45.131.65.252:3100 connection refused, private ingress and application active, public HTTPS/community health still200. Reboot persistence is preserved through enabled private relay/application and disabled public test socket. This is a migration security correction, not removal of a production feature. Do not re-enable the old public testing relay or restore its broad firewall allowance during rollback.
