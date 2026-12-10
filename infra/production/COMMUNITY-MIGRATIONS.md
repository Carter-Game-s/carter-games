# Community deployment gate

Back up the live SQLite database using the SQLite backup API and verify the backup before release migration. Do not copy a live WAL database as a standalone file.

After building a staged release and before switching `current`, the production updater runs `migrate-community.ts` as `carter-games`, using the root-managed `/etc/carter-player-chat.env` environment file. Do not pass credentials on the command line or print environment contents. The helper applies additive schema changes in an IMMEDIATE transaction, runs `PRAGMA quick_check`, then exits. Failure stops deployment while the previous application release remains active.

The initial room release must be deployed with private creation disabled. Once verified, it is the minimum safe rollback release for private data. Enable `COMMUNITY_PRIVATE_ROOMS=1` only after that point. Future rollbacks retain the database and must use this compatible floor or newer. To use older incompatible code in an emergency, first disable community APIs by removing the database setting from the service environment (after privately backing up configuration); keep the database itself intact. Re-enable only with access-enforcing code. Do not restore an older database automatically, as that discards subsequent messages.

Existing opaque sessions and all stored identity/content rows survive the migration. Insecure legacy public-ID guest credentials are deliberately retired. Registered accounts can sign in; older anonymous identities require administrator-reviewed recovery rather than trusting a public identifier.
