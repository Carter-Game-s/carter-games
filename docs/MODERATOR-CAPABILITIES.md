# Existing community-moderator action capabilities

This extends the current administrator-key/community-moderator model with actual per-moderator action overrides. It is not the complete requested owner/admin/senior/trial role hierarchy or private-data delegation model.

## Enforced behavior

Existing saved community moderators keep their previous permissions by default. Full administrators can allow, deny or restore the role default for dashboard access, main-message hiding, main/public-room clearing, report management/priority, existing warnings, internal notes, legacy platform mutes/unmutes and saved labels. Reopening reports now works under report-management authority instead of displaying a control that the limited endpoint rejects.

Every administrative request re-reads current role and overrides. Frontend permissions are advisory only. Forged viewer roles/capability arrays do not grant access. A dashboard denial blocks all administrative requests for that moderator; demotion blocks access regardless of retained overrides. Revoking/restoring one capability leaves unrelated decisions intact. Existing peer-staff protection remains. The grants do not confer site-owner, administrator-key, private-room inspection, case, relationship-review or other unimplemented powers. Existing room-owner/moderator grants remain independent.

The full-administrator Permissions section lists actual saved moderators with bounded search/pagination and shows effective capabilities, overrides and their current actor/reason/time. Every override change is transactionally audited with previous/resulting state and requires a reason. Staff screens refresh capabilities through the existing Refresh action and display unauthorized actions as disabled; server checks apply immediately to subsequent requests without permission caches or new polling/connections.

## Storage and endpoints

Additive community_moderator_grants and community_moderation_meta tables, plus an account-role index. No credentials, account IDs, role assignments or existing records are rewritten by migration.

Same-origin POST /api/player-chat with op=admin and existing full administrator authorization:

- moderator-permission-roster: query/before cursor; at most 30 saved moderators.
- moderator-permission-profile: target stable account ID.
- moderator-permission-set: user, recognized permission, allowed=true/false/null (role default), 12–500 character reason.

Management endpoints independently require full administrator authorization. Ordinary users and limited moderators cannot inspect/grant their own overrides. The public capability-health probe contains only a protocol identifier, no user data, permissions, credentials or private configuration.

## Safe activation and rollback

Enforcement is always active. Editing defaults locked until a verified capability-enforcing release becomes the rollback floor; existing role defaults remain usable during this initial stage. First deploy/build/test the release and verify the exact active revision, public health and normal features. Then, from that active release, run infra/production/enable-moderator-permissions.ts FULL_SHA as the application service user with the existing private chat environment. The helper validates the current release directory/revision and running service protocol before enabling edits and recording an audit event. It is idempotent and needs no plaintext moderator key. Source/unverified execution is rejected before opening a database.

Use the existing systemd-run mechanism with User=carter-games, WorkingDirectory pointing to the verified current release, and EnvironmentFile=/etc/carter-player-chat.env. Never print that file or pass credential values on the command line.

After any denials exist, never run older capability-unaware code with community APIs enabled. Roll back to a verified capability-enforcing floor or newer while retaining additive tables. For a genuine emergency requiring older code, privately back up configuration, disable community API database configuration before activation, keep the database/data intact, and restore community access only on capability-enforcing code. Do not automatically restore an older database.

## Verification and limits

249 tests / 43 files passed, including forged-request denial, self-grant/escalation denial, independent restoration, dashboard revocation, demotion, peer protection, defaults, audit persistence, report reopening, and rejection of activation outside the verified release. Desktop/mobile staging verified the actual editor, denied warning controls/direct APIs, allowed notes, dashboard revocation/restoration and demotion. Migration clone retained all 35 prior tables unchanged and editing remained locked. Final build/CI/production status is recorded in IMPLEMENTATION-CHECKPOINT.md and PROGRESS.md.

Full multi-level platform roles, delegated private-data access, new scoped sanctions/warning acknowledgments/appeals, and complete real-time staff-workspace refresh remain unfinished. No placeholder roles or nonfunctional capability controls are introduced.
