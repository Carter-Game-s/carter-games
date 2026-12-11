# Administrator room and audit workspace

The existing moderation page now separates Emergency controls, Rooms, Audit Logs and Relationships. The design system and existing player/moderator workflows remain. These new workspaces are dynamically imported only when selected.

## Rooms

A full administrator can search by name prefix/exact room ID, filter visibility and page through 30 rooms at a time. Counts come from actual memberships and pending reports. Deleted rooms are excluded; archived rooms remain reviewable. The bounded inspector shows membership/roles, room settings/rules, existing invitations, restrictions, reports, pins and recent room audit history. It reuses the same room management service and controls as players, with explicit administrator authorization at the API boundary.

Viewing private/invite-only information is audited and does not join the room, create a guest identity, alter notifications or issue invitations. Administrator-only inspection hides personal membership/preferences/invitation creation controls. Existing invitations can be reviewed and revoked. Room actions still need reasons, appropriate confirmation and server validation. Platform-issued restrictions retain platform authority; owners cannot revoke them. Archive/delete preserve stored data. Ordinary and limited community moderators cannot access these endpoints.

## Community audit

The read-only audit workspace pages through 40 real community events, with action-prefix or exact actor/target filters. It shows actor, scope/resource target, reason, server timestamp and recorded state. Sensitive workspace access is itself audited. Original legacy moderation history remains in Activity. There is no edit/delete log endpoint. This is not a claim that every legacy administrative operation has already been migrated to the new audit format.

## API

Same-origin POST /api/player-chat, op=admin, existing full moderator header:

- admin-rooms: value contains optional query, visibility, before cursor.
- admin-audit: value contains optional query, before cursor.
- admin-room-inspect: target room ID; returns only info.
- admin-room-action: target room ID; value contains action and settings; returns updated info (null after soft deletion).

The legacy room-inspect/room-action contracts remain compatible. The new inspector avoids attaching the entire global moderation overview to every request. Database connections, authentication, rate limiting, room permissions and persistent services are reused. No new dependency, service, public port, environment setting or database schema is introduced in this batch.

## Verification and performance

216 tests / 40 files passed serially; an additional readiness regression passed with the existing moderator-draft and four new administrator-workspace tests. Lint/types/build passed. Desktop/mobile staging verified private inspection without joining, authoritative pause/revoke/direct-send checks, audit filtering and outsider denial. Existing player-facing room flows passed again, including keyboard-sized/landscape composer checks. Moderator credentials are disabled in server markup until handlers are attached, preventing early input loss observed in mobile testing.

A previous concurrent build/test/browser run timed out the existing inventory fixture at 5.33 seconds (5-second limit). Serial validation completed the same unchanged check in 3.14 seconds. No assertions, timeout or validation steps were removed or suppressed.

Reproduce the read-only loopback comparison with benchmarks/admin-inspection.mjs and the isolated test key file. Five warm serial samples per endpoint measured legacy overview-attached inspection vs compact inspection: median 50.978→29.564 ms and 19,347→1,925 response bytes. About 42% lower sample latency and 90.1% fewer bytes for this staging endpoint. This does not establish a general public page/game-speed improvement. Results: /tmp/carter-admin-inspection-benchmark.json.

## Deployment and limitations

Use the existing backup, build, staging and deployment gate. Rollback to the verified graph release 345e27d retains this batch's data because it introduces no schema changes. Never roll back private-room access to pre-membership code with community APIs enabled. Do not automatically restore old databases.

Full platform capability delegation, cases, appeals, unified warning history/acknowledgment, bulk moderation and the complete originally requested dashboard remain unfinished. These new sections require the existing full administrator credential. Physical Safari/Android devices remain unverified. Privileged live production testing requires an existing production credential; do not rotate credentials solely for tests.
