export const communityRoomSchema = `
CREATE TABLE IF NOT EXISTS community_migrations(name TEXT PRIMARY KEY,applied INTEGER NOT NULL);
INSERT OR IGNORE INTO community_legacy_sessions(user) SELECT id FROM players;
INSERT OR IGNORE INTO community_migrations(name,applied) VALUES('legacy-bearer-retired',CAST(strftime('%s','now') AS INTEGER)*1000);
CREATE TABLE IF NOT EXISTS community_restriction_authority(
 restriction TEXT PRIMARY KEY,level TEXT NOT NULL CHECK(level IN ('platform','room')));
INSERT OR IGNORE INTO community_restriction_authority(restriction,level) SELECT id,'platform' FROM community_restrictions;
CREATE TABLE IF NOT EXISTS community_restriction_rooms(
 restriction TEXT NOT NULL,room TEXT NOT NULL,PRIMARY KEY(room,restriction));
INSERT OR IGNORE INTO community_restriction_rooms(restriction,room)
 SELECT r.id,j.value FROM community_restrictions r,json_each(r.rooms) j WHERE r.scope='rooms';
CREATE TABLE IF NOT EXISTS community_room_settings(
 room TEXT PRIMARY KEY,visibility TEXT NOT NULL DEFAULT 'public' CHECK(visibility IN ('public','private','invite')),
 description TEXT NOT NULL DEFAULT '',category TEXT NOT NULL DEFAULT 'general',icon TEXT NOT NULL DEFAULT 'chat',
 rules TEXT NOT NULL DEFAULT '',member_limit INTEGER NOT NULL DEFAULT 50 CHECK(member_limit BETWEEN 2 AND 200),
 archived INTEGER NOT NULL DEFAULT 0,deleted INTEGER,updated INTEGER NOT NULL,pinned INTEGER);
CREATE TABLE IF NOT EXISTS community_room_members(
 room TEXT NOT NULL,user TEXT NOT NULL,role TEXT NOT NULL DEFAULT 'member' CHECK(role IN ('owner','moderator','member')),
 joined INTEGER NOT NULL,last_read INTEGER NOT NULL DEFAULT 0,favorite INTEGER NOT NULL DEFAULT 0,
 notify INTEGER NOT NULL DEFAULT 1,PRIMARY KEY(room,user));
CREATE INDEX IF NOT EXISTS community_member_user ON community_room_members(user,room);
CREATE TABLE IF NOT EXISTS community_room_grants(
 room TEXT NOT NULL,user TEXT NOT NULL,permission TEXT NOT NULL,allowed INTEGER NOT NULL CHECK(allowed IN (0,1)),
 PRIMARY KEY(room,user,permission));
CREATE TABLE IF NOT EXISTS community_room_invites(
 id TEXT PRIMARY KEY,room TEXT NOT NULL,token_hash TEXT NOT NULL UNIQUE,creator TEXT NOT NULL,
 created INTEGER NOT NULL,expires INTEGER NOT NULL,max_uses INTEGER NOT NULL,uses INTEGER NOT NULL DEFAULT 0,
 revoked INTEGER);
CREATE INDEX IF NOT EXISTS community_invites_room ON community_room_invites(room,created DESC);
CREATE TABLE IF NOT EXISTS community_room_hidden(message INTEGER PRIMARY KEY,room TEXT NOT NULL,actor TEXT NOT NULL,created INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS community_hidden_room ON community_room_hidden(room,message);
CREATE TABLE IF NOT EXISTS community_room_reports(
 id INTEGER PRIMARY KEY AUTOINCREMENT,room TEXT NOT NULL,message INTEGER NOT NULL,reporter TEXT NOT NULL,
 target TEXT NOT NULL,text TEXT NOT NULL,reason TEXT NOT NULL,created INTEGER NOT NULL,
 status TEXT NOT NULL DEFAULT 'pending',resolution TEXT,UNIQUE(reporter,message));
CREATE INDEX IF NOT EXISTS community_room_report_queue ON community_room_reports(room,status,id DESC);
INSERT OR IGNORE INTO community_room_members(room,user,joined)
 SELECT m.room,m.user,min(m.created) FROM player_chat_room_messages m JOIN players p ON p.id=m.user
 WHERE NOT EXISTS(SELECT 1 FROM community_migrations WHERE name='room-members-v1') GROUP BY m.room,m.user;
INSERT OR IGNORE INTO community_migrations(name,applied) VALUES('room-members-v1',CAST(strftime('%s','now') AS INTEGER)*1000);
INSERT OR IGNORE INTO community_room_settings(room,updated) SELECT id,created FROM player_chat_rooms;
INSERT OR IGNORE INTO community_room_members(room,user,role,joined)
 SELECT id,owner,'owner',created FROM player_chat_rooms;
UPDATE community_room_members SET role='owner' WHERE EXISTS(SELECT 1 FROM player_chat_rooms r WHERE r.id=room AND r.owner=user);
`;
