import { createHash } from "node:crypto";
import { db, broadcast } from "./server";

type Selection = {
  scope: "main" | "room" | "rooms";
  room?: string;
  user?: string;
  from?: number;
  to?: number;
  limit?: number;
  reason?: string;
  confirm?: boolean;
  snapshot?: string;
};
type Row = { id: number; room?: string; created: number };

export function purgeChat(
  value: unknown,
  actor: string,
  fullAdmin: boolean,
  apply: boolean,
) {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw Error("Invalid purge selection.");
  const data = value as Selection;
  if (!["main", "room", "rooms"].includes(data.scope))
    throw Error("Choose a chat scope.");
  if (data.scope === "rooms" && !fullAdmin)
    throw Error("All-room purges require a full administrator.");
  if (data.scope === "room") {
    if (typeof data.room !== "string" || !data.room)
      throw Error("Choose a room.");
    const room = db()
      .prepare(
        "SELECT visibility FROM community_room_settings WHERE room=? AND deleted IS NULL",
      )
      .get(data.room);
    if (!room) throw Error("Room not found.");
    if (!fullAdmin && room.visibility !== "public")
      throw Error("Private-room purges require a full administrator.");
  }
  if (
    data.user !== undefined &&
    (typeof data.user !== "string" || !data.user || data.user.length > 100)
  )
    throw Error("Invalid player ID.");
  for (const n of [data.from, data.to])
    if (n !== undefined && (!Number.isSafeInteger(n) || n < 0))
      throw Error("Invalid date range.");
  if (data.from !== undefined && data.to !== undefined && data.from > data.to)
    throw Error("Start date must precede end date.");
  if (
    data.limit !== undefined &&
    (!Number.isSafeInteger(data.limit) || data.limit < 1 || data.limit > 5000)
  )
    throw Error("Limit must be between 1 and 5000.");
  if (
    apply &&
    (data.confirm !== true ||
      typeof data.reason !== "string" ||
      data.reason.trim().length < 12 ||
      data.reason.length > 500)
  )
    throw Error("Confirm the purge and provide a 12–500 character reason.");
  const room = data.scope !== "main",
    table = room ? "player_chat_room_messages" : "messages";
  const clauses = [
    room
      ? "NOT EXISTS (SELECT 1 FROM community_room_hidden h WHERE h.message=m.id)"
      : "NOT EXISTS (SELECT 1 FROM hidden_messages h WHERE h.id=m.id)",
  ];
  const args: (string | number)[] = [];
  if (data.scope === "room") {
    clauses.push("m.room=?");
    args.push(data.room!);
  }
  if (data.user) {
    clauses.push("m.user=?");
    args.push(data.user);
  }
  if (data.from !== undefined) {
    clauses.push("m.created>=?");
    args.push(data.from);
  }
  if (data.to !== undefined) {
    clauses.push("m.created<=?");
    args.push(data.to);
  }
  const select = `SELECT m.id,m.created${room ? ",m.room" : ""} FROM ${table} m WHERE ${clauses.join(" AND ")} ORDER BY m.created DESC,m.id DESC LIMIT ?`;
  const selectRows = () =>
    db()
      .prepare(select)
      .all(...args, data.limit ?? 5001) as Row[];
  const fingerprint = (rows: Row[]) =>
    createHash("sha256")
      .update(
        JSON.stringify([
          data.scope,
          data.room ?? null,
          data.user ?? null,
          data.from ?? null,
          data.to ?? null,
          data.limit ?? null,
          rows,
        ]),
      )
      .digest("hex");
  if (!apply) {
    const rows = selectRows();
    if (rows.length > 5000)
      throw Error(
        "More than 5000 messages match. Narrow the selection or specify a limit.",
      );
    return { count: rows.length, snapshot: fingerprint(rows) };
  }
  let rows: Row[] = [];
  db().exec("BEGIN IMMEDIATE");
  try {
    rows = selectRows();
    if (
      typeof data.snapshot !== "string" ||
      data.snapshot !== fingerprint(rows)
    )
      throw Error(
        "Matching messages changed. Preview again before confirming.",
      );
    if (rows.length > 5000)
      throw Error(
        "More than 5000 messages match. Narrow the selection or specify a limit.",
      );
    const now = Date.now();
    const hide = db().prepare(
      room
        ? "INSERT OR IGNORE INTO community_room_hidden(message,room,actor,created) VALUES(?,?,?,?)"
        : "INSERT OR IGNORE INTO hidden_messages(id) VALUES(?)",
    );
    for (const row of rows) {
      if (room) hide.run(row.id, row.room!, actor, now);
      else hide.run(row.id);
    }
    if (room)
      db().exec(
        "UPDATE community_room_settings SET pinned=NULL WHERE pinned IN (SELECT message FROM community_room_hidden)",
      );
    else
      db().exec(
        "UPDATE room_controls SET pinned=NULL WHERE pinned IN (SELECT id FROM hidden_messages)",
      );
    db()
      .prepare(
        "INSERT INTO community_audit(actor,action,target,reason,created,result) VALUES(?,?,?,?,?,?)",
      )
      .run(
        actor,
        "chat-purge",
        data.scope === "room" ? data.room! : data.scope,
        data.reason!.trim(),
        now,
        JSON.stringify({
          scope: data.scope,
          user: data.user ?? null,
          from: data.from ?? null,
          to: data.to ?? null,
          limit: data.limit ?? null,
          count: rows.length,
        }),
      );
    db().exec("COMMIT");
  } catch (error) {
    db().exec("ROLLBACK");
    throw error;
  }
  if (room) {
    const rooms = new Map<string, number[]>();
    for (const row of rows) {
      const ids = rooms.get(row.room!) ?? [];
      ids.push(row.id);
      rooms.set(row.room!, ids);
    }
    for (const [id, ids] of rooms)
      for (let i = 0; i < ids.length; i += 400)
        broadcast("room-messages-deleted", {
          room: id,
          messages: ids.slice(i, i + 400),
        });
  } else if (rows.length)
    broadcast(
      "purged",
      rows.map((r) => r.id),
    );
  return { count: rows.length };
}
