# Account relationship review workspace

This feature assists authorized human review. It does not identify people automatically or apply sanctions.

## Access and evidence

The existing full administrator credential is checked inside every graph/search/detail/create/review server function as well as by the API dispatcher. Community moderators and room moderators have no access by default. Delegation through granular platform capabilities remains a separate unfinished task. The credential stays in React state and is not stored in localStorage. Sensitive reads and writes append community audit records. Records use stable player IDs; public display names can change without losing links.

Only documented first-party classifications are accepted: explicit links, account continuity, moderation reports, previous reviews and voluntarily supplied evidence. No IP-based inference, device fingerprinting, cross-site tracking or automatic account associations exist. A shared school network/device is not proof of ownership. Moderators must not enter passwords, IP addresses, unrelated personal information or authentication credentials into evidence.

New records are pending, with low confidence and no reviewer. Confirming requires explicit human acknowledgment, meaningful evidence, a reason and high confidence. Suspected relationships remain visibly unconfirmed. False positives can be dismissed with a retained review timeline. Changes use an IMMEDIATE transaction, uniqueness constraints for unordered account pairs, version checks and an audit record. Stale reviews are rejected, not silently overwritten. No relationship action changes sanctions, permissions, sessions or room memberships.

Evidence and internal notes expire after 365 days. The daily bounded maintenance check runs on authorized workspace access; it clears expired evidence/notes and older evidence copies/reasons in the review timeline, while retaining minimal status/actor/time history and recording retention maintenance. Expired records need current evidence for a new review. This is access-triggered maintenance, not a separate background daemon. There is no automatic sanction transfer or relationship confirmation.

## Database and API

Additive tables: community_identity (creation time only for new identities; legacy dates remain unknown), community_relationships and community_relationship_reviews. Indexed pair/status/account lookups and bounded account search are included. Related identities are excluded from routine inactive-guest pruning. No existing records are reset.

All endpoints are same-origin POSTs to /api/player-chat with op=admin and the existing moderator header. Actions:

- relationship-graph: optional status/account/before cursor; at most 40 edges and their accounts.
- relationship-search: 2–60 character name/ID prefix; at most 20 accounts, no private/session identifiers.
- relationship-detail: target relationship ID; latest 50 review entries.
- relationship-create: two account IDs, classification, evidence, optional notes, acknowledgment.
- relationship-review: relationship ID/current version, status, confidence, evidence, notes, reason, acknowledgment.

The lazy-loaded React/SVG workspace has bounded graph loading (120 edges / 200 accounts in memory), prefix search, account/status filters, expandable account neighborhoods, collapsible neighbors, fit, zoom, pointer/keyboard pan, fullscreen where supported, accessible relationship-list alternatives and account/evidence sidebars. The layout is an undirected relationship network: layers do not imply an original or primary account. Opening details preserves the graph view. Mobile uses stacked panels and touch panning. No new dependency or public port is required.

## Deployment and rollback

Use the existing backup/verification and pre-activation transactional migration gate. Keep SQLite backups/configuration outside Git. Existing rooms and their access controls remain enforced. The prior c31 room release can ignore these additive tables if an immediate application rollback is necessary; keep community APIs on a membership-enforcing release, never earlier code. Prefer the verified relationship-capable release as the ongoing floor so inactive related guest identities remain protected from pruning. Do not restore an older database automatically.

## Current limitations

Relationship search uses current display names/stable IDs, not historic names. Creation dates for legacy identities are unknown. Case association, account-history integration, delegated platform capabilities, full case management and appeals remain unfinished. History returns the latest 50 entries; older entries remain in SQLite. Physical Safari/Android testing is not replaced by Chromium mobile emulation. No graph records should be seeded in production for demonstrations.
