import { db } from "./server";
export const nameHistorySchema = `
CREATE TABLE IF NOT EXISTS community_name_history(id INTEGER PRIMARY KEY AUTOINCREMENT,user TEXT NOT NULL,name TEXT NOT NULL,changed INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS community_name_user ON community_name_history(user,id DESC);
CREATE INDEX IF NOT EXISTS community_name_search ON community_name_history(name COLLATE NOCASE,changed DESC);
CREATE INDEX IF NOT EXISTS community_name_expiry ON community_name_history(changed);
CREATE TRIGGER IF NOT EXISTS community_permanent_login BEFORE UPDATE OF username ON player_accounts
WHEN NEW.username COLLATE BINARY <> OLD.username COLLATE BINARY
BEGIN SELECT RAISE(ABORT,'Saved sign-in usernames are permanent'); END;
`;
export const nameHistoryRetention = 90 * 86_400_000;
export function rememberName(user: string, name: string, now = Date.now()) {
  db()
    .prepare(
      "INSERT INTO community_name_history(user,name,changed) VALUES(?,?,?)",
    )
    .run(user, name, now);
  db()
    .prepare(
      "DELETE FROM community_name_history WHERE user=? AND (changed<? OR id NOT IN (SELECT id FROM community_name_history WHERE user=? ORDER BY id DESC LIMIT 20))",
    )
    .run(user, now - nameHistoryRetention, user);
}
export function recentNames(ids: string[]) {
  if (!ids.length) return [];
  return db()
    .prepare(
      `SELECT user,name,changed FROM community_name_history WHERE changed>? AND user IN (${ids.map(() => "?").join(",")}) ORDER BY id DESC LIMIT 400`,
    )
    .all(Date.now() - nameHistoryRetention, ...ids) as {
    user: string;
    name: string;
    changed: number;
  }[];
}
