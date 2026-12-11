export const moderationCaseSchema = `
CREATE TABLE IF NOT EXISTS community_cases(
 seq INTEGER PRIMARY KEY AUTOINCREMENT,id TEXT NOT NULL UNIQUE,title TEXT NOT NULL,description TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('open','investigating','awaiting-review','escalated','resolved','dismissed')),
 priority TEXT NOT NULL CHECK(priority IN ('normal','high','urgent')),assignee TEXT,actor TEXT NOT NULL,
 created INTEGER NOT NULL,updated INTEGER NOT NULL,version INTEGER NOT NULL DEFAULT 1,resolution TEXT NOT NULL DEFAULT '');
CREATE INDEX IF NOT EXISTS community_case_title ON community_cases(title COLLATE NOCASE,seq DESC);
CREATE INDEX IF NOT EXISTS community_case_status ON community_cases(status,seq DESC);
CREATE TABLE IF NOT EXISTS community_case_entities(
 id INTEGER PRIMARY KEY AUTOINCREMENT,case_id TEXT NOT NULL,kind TEXT NOT NULL,target TEXT NOT NULL,
 snapshot TEXT NOT NULL,actor TEXT NOT NULL,created INTEGER NOT NULL,UNIQUE(case_id,kind,target));
CREATE INDEX IF NOT EXISTS community_case_entity_target ON community_case_entities(kind,target,case_id);
CREATE TABLE IF NOT EXISTS community_case_notes(
 id INTEGER PRIMARY KEY AUTOINCREMENT,case_id TEXT NOT NULL,actor TEXT NOT NULL,text TEXT NOT NULL,created INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS community_case_note_history ON community_case_notes(case_id,id DESC);
CREATE TABLE IF NOT EXISTS community_case_timeline(
 id INTEGER PRIMARY KEY AUTOINCREMENT,case_id TEXT NOT NULL,actor TEXT NOT NULL,action TEXT NOT NULL,
 reason TEXT NOT NULL,result TEXT NOT NULL,created INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS community_case_history ON community_case_timeline(case_id,id DESC);
`;
