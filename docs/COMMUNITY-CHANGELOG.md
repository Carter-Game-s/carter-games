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

## Performance batch in staging — not yet deployed

- Loads the heavier chat module and creates the chat session/stream only when requested.
- Opens the panel on the first click and keeps it mounted across shared-shell navigation afterward.
- Added retryable module-loading error feedback.
- Defers history reads until the session identity is ready.
- Batches broadcast recipient authorization instead of running a policy-query pair per connection; individual HTTP actions remain authoritative.
- Added equivalence tests comparing batch authorization with individual policy evaluation.
- Added a lazy-launcher regression and reproducible fan-out benchmark.
- Added tools/test-community-browser.mjs for repeatable isolated two-user tests. It refuses non-loopback targets to prevent accidental production-wide pause tests.
- Targeted 13-test run, lint, type checking and production build passed. Full suite passed 184 tests in 36 files. Final isolated two-user browser checks passed on desktop and mobile, including messaging, pause enforcement, revocation and logout.
- Staging confirmed zero chat requests/streams before activation and one stream after activation. Initial staging JS transfer 224281 B; after chat activation 231534 B. A comparable public before/after result is not yet available.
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
