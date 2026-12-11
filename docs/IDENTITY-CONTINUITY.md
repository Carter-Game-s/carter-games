# Saved sign-in names and display-name continuity

## Problem and resulting behavior

Previously /username changed both players.name and player_accounts.username. Changing a public display name (including a moderator reset) therefore changed the saved sign-in credential and could confuse or lock out the account holder. The corrected flow changes only the public display name and the existing moderator display label. Saved sign-in names, account IDs, password hashes/salts, roles, opaque sessions, memberships, messages, warnings, sanctions and case links remain associated with the same account.

The account panel shows the authenticated owner's saved sign-in name separately from the current display name. Login continues using the saved name after a display rename or anonymous reset. Saved names are reserved against other accounts/guests claiming them as public names or registering duplicates, even when the owner uses a different public display name. Anonymous generation checks both active public names and saved names.

Existing saved usernames are frozen as stored at deployment. Earlier names already overwritten by older code are not guessed or reconstructed from backups. Existing account holders with active sessions can see their current saved sign-in name. No password/hashing/session scheme is changed and no legacy names or creation dates are fabricated.

## Persistence and privacy

Registration and renaming commit the public name change and a previous-name entry atomically. History uses stable account IDs and server time. Only actual changes after deployment are recorded. The new community_name_history table retains at most 20 changes per identity, for up to 90 days. Expired entries are excluded from reads and removed on subsequent writes or the existing daily session-maintenance check; there is no new background daemon. This lookup policy does not erase original message/moderation/case records, which retain their original evidence.

History is restricted to full administrators through the existing audited relationship search/profile APIs. Case graph nodes can open a fresh account profile without changing the graph view. Search can match current names, stable IDs or retained aliases. Alias reuse is not proof of common account ownership; no automatic relationships, IP associations, tracking or sanctions are introduced.

The new loginName field is returned only for the authenticated identity in session/login/register responses; existing authorized moderation metadata remains unchanged. Account-registration stream updates are sent only to that identity's authenticated listeners; other players receive the existing public name-change event, not private account-state events. Guests cannot query someone else's login name using a supplied ID. Platform access bans are checked before account registration; registration cannot remove the restriction or change its target ID.

## Migration, testing and rollback

The migration is additive. A database trigger also prevents saved sign-in names from being changed by older code paths; password/role updates and current display-name changes remain supported. Back up the database/configuration privately, verify the backup and clone migration, run the normal validation/build/staging checks, and use the existing pre-activation migration gate. No production account name/hash/permission values are rewritten by schema initialization.

Tests cover credential/session/role preservation, reset/sign-in behavior, saved-name reservations, atomic failure, stable moderation/room associations, history bounds/expiry, authoritative handling of stale caller names, privileged historical search, owner-only responses, registration access bans and private stream delivery. Exact build/browser/deployment results are recorded in IMPLEMENTATION-CHECKPOINT.md and the production PROGRESS.md.

A verified identity-capable release is the preferred rollback floor after activation. Older versions still contain the original sign-in-name mutation bug. If temporarily rolled back, their registered-name changes may be rejected by the database guard rather than altering login credentials. Do not drop that guard for convenience. Do not silently restore an older database or reconstruct historical login names; that can discard new messages or break credentials users currently know. Coordinate any exceptional account-recovery operation with the operator.
