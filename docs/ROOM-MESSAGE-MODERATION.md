# Scoped room-message removal

Authorized room owners/moderators use the existing delete-messages capability to select up to 50 loaded messages and remove them with a reason and confirmation. A revoked capability prevents the request on the server even if an old browser still shows controls. Main chat and unrelated rooms are unaffected.

POST /api/player-chat with op=room-manage, room, action=delete-messages and settings={messages:[positive integer IDs],reason}. Existing same-origin/session checks apply. Every ID must exist in the specified room. Duplicates, missing IDs, mixed-room IDs and selections outside 1–50 are rejected before writes. The transaction preserves original message rows, adds hidden records with actor/time, clears a selected pin and appends the full selected ID list/reason to the room audit. This is reversible evidence preservation, not permanent content destruction; no new restore interface is claimed.

The existing private-room SSE audience and restriction checks apply to one room-messages-deleted event. New clients advertise batch=1 alongside protocol=rooms-v2. Older clients receive the existing individual deletion events from the same authorized audience calculation. There is no extra connection or polling loop.

History refresh accepts at most 220 known loaded IDs. visibleKnown returns only IDs currently visible in that authorized room. The client reconciles stale loaded entries after reconnect, keeps arrivals during the request, and lets server rows replace stale rows. Bounded deletion tombstones prevent an in-flight history page from resurrecting a removed message. Paging responses are ignored after a room switch. IDs from other rooms are never returned by reconciliation.

No new dependencies, tables, ports, services or environment variables. Rollback to the verified capability-enforcing floor retains hidden records, original evidence and audit events. Older clients remain compatible, but older clients do not gain the new stale-history reconciliation behavior.

Tests and release status are recorded in IMPLEMENTATION-CHECKPOINT.md and the production PROGRESS.md. Physical iPhone/Android testing is not implied by Chromium touch/viewport emulation.


Legacy burst regression: 50 separate stream enqueues could trip the existing slow-client queue limit within one synchronous moderation action, closing an otherwise healthy older connection after about22 removals. The compatibility encoder now emits the same50 individual SSE event records in one bounded chunk. It retains the existing backpressure guard and audience checks. The expanded real-stream regression reproduced missing IDs before the change and verifies all50 IDs plus a still-connected legacy recipient afterward. See the latest checkpoint for deployment status.
