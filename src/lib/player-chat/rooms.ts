import { communityMessage, enforceMessageBudget } from "./message-policy";
import { assertCommunityAction } from "./policy";
import { db, broadcast } from "./server";

export type PublicRoom = { id: string; name: string; count: number };
export type RoomMessage = {
  id: number;
  name: string;
  text: string;
  created: number;
};

export function listRooms(): PublicRoom[] {
  return db()
    .prepare(
      `SELECT r.id,r.name,
      (SELECT count(*) FROM player_chat_room_messages m WHERE m.room=r.id) AS count
      FROM player_chat_rooms r ORDER BY r.name COLLATE NOCASE LIMIT 100`,
    )
    .all() as PublicRoom[];
}

export function createRoom(user: { id: string }, input: unknown): PublicRoom {
  if (typeof input !== "string") throw new Error("Enter a room name.");
  const name = input.trim().replace(/\s+/g, " ");
  if (name.length < 3 || name.length > 24 || !/^[\p{L}\p{N} _-]+$/u.test(name))
    throw new Error(
      "Room names must be 3–24 letters, numbers, spaces, _ or -.",
    );
  if (/^(global|admin|staff|system)$/i.test(name))
    throw new Error("That room name is reserved.");
  assertCommunityAction(user, "create");
  if (listRooms().length >= 100)
    throw new Error("The room limit has been reached.");
  const id = name.toLowerCase().replace(/\s+/g, "-");
  try {
    db()
      .prepare(
        "INSERT INTO player_chat_rooms(id,name,owner,created) VALUES(?,?,?,?)",
      )
      .run(id, name, user.id, Date.now());
  } catch {
    throw new Error("A room with that name already exists.");
  }
  return { id, name, count: 0 };
}

export function roomHistory(
  roomId: unknown,
  before = Number.MAX_SAFE_INTEGER,
): RoomMessage[] {
  if (
    typeof roomId !== "string" ||
    !db().prepare("SELECT 1 FROM player_chat_rooms WHERE id=?").get(roomId)
  )
    throw new Error("Room not found. Use /rooms to see public rooms.");
  if (!Number.isSafeInteger(before) || before < 1)
    throw new Error("Invalid history cursor.");
  return (
    db()
      .prepare(
        `SELECT id,name,text,created FROM player_chat_room_messages
    WHERE room=? AND id<? ORDER BY id DESC LIMIT 35`,
      )
      .all(roomId, before) as RoomMessage[]
  ).reverse();
}

export function postRoomMessage(
  user: { id: string; name: string; mute: number },
  roomId: unknown,
  input: unknown,
  nonce: unknown,
) {
  assertCommunityAction(user, "send", typeof roomId === "string" ? roomId : "");
  if (
    typeof roomId !== "string" ||
    !db().prepare("SELECT 1 FROM player_chat_rooms WHERE id=?").get(roomId)
  )
    throw new Error("Room not found. Use /rooms to see public rooms.");
  if (typeof nonce !== "string" || !/^[a-f0-9-]{36}$/i.test(nonce))
    throw new Error("Invalid message ID.");
  const text = communityMessage(input);
  if (
    db()
      .prepare(
        "SELECT 1 FROM player_chat_room_messages WHERE user=? AND nonce=?",
      )
      .get(user.id, nonce)
  )
    return;
  const now = Date.now();
  enforceMessageBudget(user.id, now);
  if (
    db()
      .prepare(
        `SELECT 1 FROM player_chat_room_messages WHERE room=? AND user=?
    AND lower(text)=lower(?) AND created>? LIMIT 1`,
      )
      .get(roomId, user.id, text, now - 30000)
  )
    throw new Error("You recently sent that message.");
  db()
    .prepare(
      `INSERT INTO player_chat_room_messages(room,user,nonce,name,text,created)
    VALUES(?,?,?,?,?,?)`,
    )
    .run(roomId, user.id, nonce, user.name, text, now);
  const last = Number(
    db()
      .prepare(
        "SELECT max(id) AS id FROM player_chat_room_messages WHERE room=?",
      )
      .get(roomId)?.id,
  );
  db()
    .prepare("DELETE FROM player_chat_room_messages WHERE room=? AND id<=?")
    .run(roomId, last - 1000);
  broadcast("room-message", {
    room: roomId,
    message: { id: last, name: user.name, text, created: now, announcement: 0 },
  });
}
