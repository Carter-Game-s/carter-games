# Administrator room-message review

The existing Rooms inspector provides an explicit, purpose-gated message review. Opening room settings alone does not fetch message history. A full administrator must enter a 12–500 character reason and request a page. Every page access records actor, target room, purpose, timestamp and bounded count/cursor in the existing audit log. Private message text is not copied into access logs. The endpoint independently verifies the full administrator key; ordinary users and existing community moderator capabilities cannot delegate this access.

POST /api/player-chat with op=admin, action=admin-room-messages, target=room ID and value={reason,before?}. The existing same-origin and administrative rate limits apply. Returns at most 35 messages and a cursor for older pages. Reads use the existing room/history index and hidden-message primary key. Only the requested room is queried. No membership, presence, read marker or invitation is created by inspection.

Authorized review includes preserved soft-hidden message evidence. Each row has its message ID, stable author ID, name at sending, server timestamp, text, and nullable hiding time/actor. It excludes credentials, sessions and reporter identities. Removed messages are visibly labeled and cannot be selected for another removal. Full administrators can select visible rows and use the same atomic scoped bulk-removal handler as room moderators; reason and confirmation are required. The evidence view reauthorizes after writes. Closing review clears the loaded private content. Pages replace prior pages rather than accumulating unbounded history.

No new dependencies, migration, environment, service or public port. Retain the capability-enforcing rollback floor and all existing database records. UI review is administrator-only, not a way for room owners to override platform restrictions. Restoring hidden content, live polling of evidence, delegated private-data access, and export of whole conversations are not implemented.

Validation and deployment status are recorded in IMPLEMENTATION-CHECKPOINT.md and the production PROGRESS.md.
