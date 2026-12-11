# Moderation case foundation

This adds working case management to the existing full-administrator workspace. It does not mark the entire community overhaul complete.

## Access and workflow

The existing full administrator credential is checked inside every case helper and by the HTTP dispatcher. Guests, ordinary users, room moderators and limited community moderators do not receive case access by assignment. Assignment is metadata, not a permission grant. Actor attribution uses the authenticated player ID when present and the existing key-administrator identity otherwise. Sign into a saved account before using the administrator key when individual attribution is needed.

Cases have stable UUIDs, real server timestamps, title, description, priority, one optional assigned moderator, status, resolution, version and an append-only event timeline. Supported states: open, investigating, awaiting review, escalated, resolved and dismissed. Resolution/dismissal requires a meaningful summary and every metadata update requires a reason. Conflicting metadata versions are rejected. Notes append independently, so concurrent investigators do not overwrite each other's notes. Case actions do not automatically issue/revoke sanctions or confirm relationships.

Related record types: account, room, main message, room message, main report, room report, relationship, sanction and current legacy warning. IDs are verified against actual records. Bounded relevant snapshots are preserved; account/session credential columns are explicitly excluded and reporter identifiers are not copied into report snapshots. Linking a documented relationship also associates its two known participants with the case without inferring common ownership, changing review status or transferring sanctions. Entity association is transactional: exceeding the case limit or referencing missing evidence rolls back the entire operation.

The lazy case interface supports search/status filters, pagination, metadata edits, assignment, append-only notes, evidence links and review timelines. Case graphs use the same interactive relationship component, restricted on the server to relationships explicitly associated with that case. Global graph nodes show actual active case counts; relationship details link to related cases. Small graph clusters fit the available width. Curved connectors between card borders have usable interaction boxes, including vertical pairs; keyboard and accessible-list navigation remain available.

## API and storage

Same-origin POST /api/player-chat with op=admin and the existing full moderator header:

- case-list: value query/status/before; at most 20 records.
- case-detail: target case ID.
- case-create: value title/description/priority/assignee and optional related entities.
- case-update: value ID/current version, metadata, status, resolution and change reason.
- case-note: value ID/text; append only.
- case-link: value ID/kind/target; validates/copies evidence.

New additive SQLite tables: community_cases, community_case_entities, community_case_notes and community_case_timeline. Indexed case status/title, entity targets and note/timeline history. Each case is bounded to 100 related records; detail returns the latest 50 notes and 50 timeline entries. Older notes/history remain in SQLite. Related case account identities are protected from routine guest pruning. There are no new dependencies, services, ports or production credentials.

## Validation and deployment

Private backup/clone migration passed integrity checks and retained all 30 earlier tables unchanged. Full local suite passed 226 tests / 41 files before the final additional regressions. Targeted coverage includes authorization, actual HTTP dispatch, independent notes, optimistic conflicts, snapshots excluding credentials, status/resolution/assignment validation, transaction rollback, evidence caps, pagination, case graph scoping, participant links and no sanction transfer. Further build/browser/hosted results are recorded in IMPLEMENTATION-CHECKPOINT.md and the production PROGRESS.md.

Use the existing backup and pre-activation transactional migration gate. Keep backups/configuration private. A failure before activation leaves the current release running. An immediate application rollback to 5469bdf preserves the additive case tables and existing community features; do not restore an older database automatically. Prefer a verified case-capable release as the ongoing floor so case-only inactive guest participants remain protected from pruning. Never roll back private rooms to pre-membership code with community APIs enabled.

## Explicit remaining requirements

This is a full-administrator case foundation, not the complete requested case/permissions/report/appeal system. Multiple assignees, delegated case capabilities, case-specific appeals, an integrated report-assignment workflow, audit-retention administration, unlink/review workflows for mistaken evidence associations, and paging older detail notes/timeline remain unfinished. Current legacy warnings have only their current stored record; do not claim a complete warning history. There is no automatic case-data deletion. Granular platform RBAC and unified warning acknowledgment/appeals still need implementation. Relationship evidence retains its existing 365-day policy; case relationship snapshots currently copy bounded review metadata, not a second copy of the full relationship evidence body. Physical Safari/Android and privileged public CRUD without an available production key remain unverified.
