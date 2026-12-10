import { createHash, randomBytes } from "node:crypto";
import { db, getUser } from "./server";

const duration = 180 * 86400000;
export function sessionToken(request: Request) {
  return (
    request.headers
      .get("cookie")
      ?.match(/(?:^|;\s*)player-chat-id=([a-f0-9]{64})(?:;|$)/)?.[1] ?? ""
  );
}
const digest = (token: string) =>
  createHash("sha256").update(token).digest("hex");
export function authenticatedPlayer(request: Request) {
  const token = sessionToken(request);
  if (!token) return undefined;
  const row = db()
    .prepare(
      "SELECT user FROM community_sessions WHERE token_hash=? AND expires>?",
    )
    .get(digest(token), Date.now());
  return row ? getUser(String(row.user)) : undefined;
}
export function issueSession(user: string) {
  const token = randomBytes(32).toString("hex");
  const now = Date.now();
  db().prepare("DELETE FROM community_sessions WHERE expires<=?").run(now);
  db()
    .prepare(
      "DELETE FROM community_sessions WHERE user=? AND token_hash NOT IN (SELECT token_hash FROM community_sessions WHERE user=? ORDER BY created DESC LIMIT 19)",
    )
    .run(user, user);
  db()
    .prepare(
      "INSERT INTO community_sessions(token_hash,user,created,expires) VALUES(?,?,?,?)",
    )
    .run(digest(token), user, now, now + duration);
  return token;
}
export function revokeSession(request: Request) {
  const token = sessionToken(request);
  if (token)
    db()
      .prepare("DELETE FROM community_sessions WHERE token_hash=?")
      .run(digest(token));
}
// One-time migration preserves pre-account anonymous identities without treating account IDs as credentials.
export function migrateGuest(request: Request) {
  const legacy = request.headers
    .get("cookie")
    ?.match(/(?:^|;\s*)player-chat-id=([a-f0-9-]{36})(?:;|$)/)?.[1];
  if (!legacy) return undefined;
  const row = db()
    .prepare(
      `SELECT p.id FROM players p WHERE p.id=?
    AND NOT EXISTS(SELECT 1 FROM player_accounts a WHERE a.user=p.id)
    AND NOT EXISTS(SELECT 1 FROM community_legacy_sessions l WHERE l.user=p.id)`,
    )
    .get(legacy);
  if (!row) return undefined;
  db()
    .prepare("INSERT INTO community_legacy_sessions(user) VALUES(?)")
    .run(legacy);
  return getUser(legacy);
}
