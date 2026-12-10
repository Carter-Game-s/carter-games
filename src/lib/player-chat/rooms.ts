import { db } from "./server";

export type PublicRoom = { id: string; name: string; count: number };
export type RoomMessage = {
  id: number;
  name: string;
  text: string;
  created: number;
};

function ensureRooms() {
  db().exec(`
    CREATE TABLE IF NOT EXISTS player_chat_rooms(
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE COLLATE NOCASE,
      owner TEXT NOT NULL,
      created INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS player_chat_room_messages(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      room TEXT NOT NULL,
      user TEXT NOT NULL,
      nonce TEXT NOT NULL,
      name TEXT NOT NULL,
      text TEXT NOT NULL,
      created INTEGER NOT NULL,
      UNIQUE(user, nonce)
    );
    CREATE INDEX IF NOT EXISTS player_chat_room_history
      ON player_chat_room_messages(room, id DESC);
  `);
}

export function listRooms(): PublicRoom[] {
  ensureRooms();
  return db()
    .prepare(`SELECT r.id,r.name,
      (SELECT count(*) FROM player_chat_room_messages m WHERE m.room=r.id) AS count
      FROM player_chat_rooms r ORDER BY r.name COLLATE NOCASE LIMIT 100`)
    .all() as PublicRoom[];
}

export function createRoom(user: { id: string }, input: unknown): PublicRoom {
  ensureRooms();
  if (typeof input !== "string") throw new Error("Enter a room name.");
  const name = input.trim().replace(/\s+/g, " ");
  if (name.length < 3 || name.length > 24 || !/^[\p{L}\p{N} _-]+$/u.test(name))
    throw new Error("Room names must be 3–24 letters, numbers, spaces, _ or -.");
  if (/^(global|admin|staff|system)$/i.test(name))
    throw new Error("That room name is reserved.");
  if (listRooms().length >= 100) throw new Error("The room limit has been reached.");
  const id = name.toLowerCase().replace(/\s+/g, "-");
  try {
    db().prepare("INSERT INTO player_chat_rooms(id,name,owner,created) VALUES(?,?,?,?)")
      .run(id, name, user.id, Date.now());
  } catch {
    throw new Error("A room with that name already exists.");
  }
  return { id, name, count: 0 };
}

export function roomHistory(roomId: unknown, before = Number.MAX_SAFE_INTEGER): RoomMessage[] {
  ensureRooms();
  if (typeof roomId !== "string" || !db().prepare("SELECT 1 FROM player_chat_rooms WHERE id=?").get(roomId))
    throw new Error("Room not found. Use /rooms to see public rooms.");
  if (!Number.isSafeInteger(before) || before < 1)
    throw new Error("Invalid history cursor.");
  return (db().prepare(`SELECT id,name,text,created FROM player_chat_room_messages
    WHERE room=? AND id<? ORDER BY id DESC LIMIT 35`).all(roomId, before) as RoomMessage[]).reverse();
}

export function postRoomMessage(
  user: { id: string; name: string; mute: number },
  roomId: unknown,
  input: unknown,
  nonce: unknown,
) {
  ensureRooms();
  if (user.mute > Date.now()) throw new Error("You are muted.");
  if (typeof roomId !== "string" || !db().prepare("SELECT 1 FROM player_chat_rooms WHERE id=?").get(roomId))
    throw new Error("Room not found. Use /rooms to see public rooms.");
  if (typeof nonce !== "string" || !/^[a-f0-9-]{36}$/i.test(nonce))
    throw new Error("Invalid message ID.");
  if (typeof input !== "string") throw new Error("Enter a message.");
  const text = input.replace(/[\x00-\x08\x0b-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, "").trim();
  if (!text || text.length > 500) throw new Error("Enter 1 to 500 characters.");
  if (/\b(?:fuck(?:er|ing)?|shit(?:ty)?|bitch(?:es)?|cunt|nigg(?:er|a)s?)\b/i.test(text))
    throw new Error("Please use appropriate language.");
  if (/(?:javascript:|data:|\b(?:discord\.gg|bit\.ly|tinyurl\.com)\/)/i.test(text))
    throw new Error("That link is blocked.");
  const now = Date.now();
  if (Number(db().prepare(`SELECT count(*) AS count FROM
    (SELECT created FROM player_chat_room_messages WHERE user=? ORDER BY id DESC LIMIT 5)
    WHERE created>?`).get(user.id, now - 8000)?.count) >= 5)
    throw new Error("You are sending messages too quickly.");
  if (db().prepare(`SELECT 1 FROM player_chat_room_messages WHERE room=? AND user=?
    AND lower(text)=lower(?) AND created>? LIMIT 1`).get(roomId, user.id, text, now - 30000))
    throw new Error("You recently sent that message.");
  db().prepare(`INSERT INTO player_chat_room_messages(room,user,nonce,name,text,created)
    VALUES(?,?,?,?,?,?)`).run(roomId, user.id, nonce, user.name, text, now);
  const last = Number(db().prepare("SELECT max(id) AS id FROM player_chat_room_messages WHERE room=?").get(roomId)?.id);
  db().prepare("DELETE FROM player_chat_room_messages WHERE room=? AND id<=?").run(roomId, last - 1000);
}
