# Carter Games community overhaul — resume checkpoint

Updated December 11, 2026. Preserve current design, all production data/secrets, existing services and rollback releases. Continue implementation; the overall task is not complete.

## Current verified production

- master and production: 345e27d0c60b88f9c7ab0345717d49d0cb218b05.
- Active release: /opt/carter-games-production/releases/345e27d0c60b.645ILm.
- Earlier critical release: e54131b7ed85087e3adab0dfefb57918a6539bbe.
- GitHub runs 48654003930 and 48656735744 passed.
- Production idle chat: zero requests/connections before activation. Initial JS 232047→225969 bytes. After activation 233234 bytes. No broad page-speed improvement claim.
- Real Cookie Clicker save/input/reload and native/packed 2048 input/reload passed desktop/mobile after both releases.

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

Relationship backend b6493c5 and UI 345e27d are deployed; desktop/mobile privileged workflows passed staging and live access-denial/schema/health checks passed. Privileged production CRUD remains unverified because no plaintext moderator key is available in this session. Case workspace, expanded global role system, full unified warnings/appeals and broader dashboard sections are NOT implemented yet. Room foundation is substantial but does not include every requested feature (room warnings, bulk actions, full message reply/mention semantics, all notification workflows, etc.). Do not report the entire overhaul complete.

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
