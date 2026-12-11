export const relationshipSchema = `
CREATE TABLE IF NOT EXISTS community_identity(user TEXT PRIMARY KEY,created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS community_relationships(
 seq INTEGER PRIMARY KEY AUTOINCREMENT,id TEXT NOT NULL UNIQUE,
 first TEXT NOT NULL,second TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('pending','suspected','confirmed','insufficient','dismissed')),
 classification TEXT NOT NULL,confidence TEXT NOT NULL CHECK(confidence IN ('low','medium','high')),
 evidence TEXT NOT NULL,notes TEXT NOT NULL,actor TEXT NOT NULL,reviewer TEXT,
 created INTEGER NOT NULL,updated INTEGER NOT NULL,version INTEGER NOT NULL DEFAULT 1,
 CHECK(first<second),UNIQUE(first,second));
CREATE INDEX IF NOT EXISTS community_relationship_first ON community_relationships(first,seq DESC);
CREATE INDEX IF NOT EXISTS community_relationship_second ON community_relationships(second,seq DESC);
CREATE INDEX IF NOT EXISTS community_relationship_status ON community_relationships(status,seq DESC);
CREATE TABLE IF NOT EXISTS community_relationship_reviews(
 id INTEGER PRIMARY KEY AUTOINCREMENT,relationship TEXT NOT NULL,actor TEXT NOT NULL,
 status TEXT NOT NULL,reason TEXT NOT NULL,evidence TEXT NOT NULL,created INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS community_relationship_history ON community_relationship_reviews(relationship,id DESC);
CREATE INDEX IF NOT EXISTS community_player_name_search ON players(name COLLATE NOCASE);
`;
