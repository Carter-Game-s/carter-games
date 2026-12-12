// Preserve current legacy notices without guessing overwritten history or actors.
export const warningHistorySchema = `
CREATE TABLE IF NOT EXISTS community_warning_history(
 id INTEGER PRIMARY KEY AUTOINCREMENT,target TEXT NOT NULL,actor TEXT,actor_kind TEXT NOT NULL DEFAULT 'unknown',
 reason TEXT NOT NULL,created INTEGER NOT NULL,cleared INTEGER,clear_actor TEXT,clear_kind TEXT,
 imported INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS community_warning_target ON community_warning_history(target,id DESC);
CREATE INDEX IF NOT EXISTS community_warning_projection ON community_warning_history(target,created);
CREATE TRIGGER IF NOT EXISTS community_warning_original BEFORE UPDATE OF target,actor,actor_kind,reason,created,imported ON community_warning_history
 BEGIN SELECT RAISE(ABORT,'Original warning evidence is immutable'); END;
INSERT INTO community_warning_history(target,reason,created,imported)
 SELECT w.user,w.text,w.created,1 FROM player_warnings w
 WHERE NOT EXISTS(SELECT 1 FROM community_warning_history h WHERE h.target=w.user AND h.reason=w.text AND h.created=w.created AND h.cleared IS NULL);
`;
