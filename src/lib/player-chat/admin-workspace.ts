import { db, isAdmin } from "./server";
import { authenticatedPlayer } from "./auth";
import { assertRoomAccess } from "./rooms";
function administrator(request: Request) {
  if (!isAdmin(request))
    throw new Error("Full administrator authorization required.");
  return authenticatedPlayer(request)?.id ?? "key-administrator";
}
function parameters(value: unknown) {
  const data =
    value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  const before =
    data.before === undefined ? Number.MAX_SAFE_INTEGER : Number(data.before);
  if (!Number.isSafeInteger(before) || before < 1)
    throw new Error("Invalid workspace cursor.");
  const query =
    typeof data.query === "string" ? data.query.trim().slice(0, 60) : "";
  return {
    data,
    before,
    query,
    prefix: query.replace(/[\\%_]/g, "\\$&") + "%",
  };
}
function audit(actor: string, action: string, count: number) {
  db()
    .prepare(
      "INSERT INTO community_audit(actor,action,target,reason,created,result) VALUES(?,?,'workspace','Authorized administrative review',?,?)",
    )
    .run(actor, action, Date.now(), JSON.stringify({ count }));
}
export function administrativeRooms(request: Request, value: unknown) {
  const actor = administrator(request),
    { data, before, query, prefix } = parameters(value);
  const visibility = String(data.visibility ?? "");
  if (visibility && !["public", "private", "invite"].includes(visibility))
    throw new Error("Invalid room visibility.");
  const rows = db()
    .prepare(
      `SELECT r.rowid AS cursor,r.id,r.name,r.owner,p.name AS ownerName,r.created,
 s.visibility,s.description,s.category,s.member_limit AS memberLimit,s.archived,
 (SELECT count(*) FROM community_room_members m WHERE m.room=r.id) AS members,
 (SELECT count(*) FROM community_room_reports p WHERE p.room=r.id AND p.status='pending') AS reports
 FROM player_chat_rooms r JOIN community_room_settings s ON s.room=r.id LEFT JOIN players p ON p.id=r.owner
 WHERE r.rowid<? AND s.deleted IS NULL ${query ? "AND (r.name LIKE ? ESCAPE '\\' COLLATE NOCASE OR r.id=?)" : ""}
 ${visibility ? "AND s.visibility=?" : ""} ORDER BY r.rowid DESC LIMIT 31`,
    )
    .all(
      before,
      ...(query ? [prefix, query] : []),
      ...(visibility ? [visibility] : []),
    );
  const more = rows.length > 30;
  if (more) rows.pop();
  audit(actor, "admin-rooms-view", rows.length);
  return {
    rooms: rows,
    next: more ? rows.at(-1)!.cursor : null,
    asOf: Date.now(),
  };
}
export function administrativeAudit(request: Request, value: unknown) {
  const actor = administrator(request),
    { before, query, prefix } = parameters(value);
  // New policy, room, relationship and administrative actions all share this audit table.
  const rows = db()
    .prepare(
      `SELECT id,actor,action,target,reason,created,result FROM community_audit
 WHERE id<? ${query ? "AND (action LIKE ? ESCAPE '\\' OR target=? OR actor=? OR reason LIKE ? ESCAPE '\\' COLLATE NOCASE)" : ""}
 ORDER BY id DESC LIMIT 41`,
    )
    .all(before, ...(query ? [prefix, query, query, prefix] : []));
  const more = rows.length > 40;
  if (more) rows.pop();
  audit(actor, "admin-audit-view", rows.length);
  return {
    events: rows,
    next: more ? rows.at(-1)!.id : null,
    asOf: Date.now(),
  };
}

// Private evidence is loaded only for a documented, full-administrator review.
export function administrativeRoomMessages(
  request: Request,
  roomId: unknown,
  value: unknown,
) {
  const actor = administrator(request),
    { data, before } = parameters(value);
  const reason = typeof data.reason === "string" ? data.reason.trim() : "";
  if (reason.length < 12 || reason.length > 500)
    throw new Error("Describe the review purpose in 12–500 characters.");
  const room = assertRoomAccess({ id: actor, platformAdmin: true }, roomId);
  const rows = db()
    .prepare(
      `SELECT m.id,m.user,m.name,m.text,m.created,h.created AS hiddenAt,h.actor AS hiddenBy
    FROM player_chat_room_messages m LEFT JOIN community_room_hidden h ON h.message=m.id
    WHERE m.room=? AND m.id<? ORDER BY m.id DESC LIMIT 36`,
    )
    .all(room.id, before);
  const more = rows.length > 35;
  if (more) rows.pop();
  db()
    .prepare(
      "INSERT INTO community_audit(actor,action,target,reason,created,result) VALUES(?,?,?,?,?,?)",
    )
    .run(
      actor,
      "admin-room-messages-view",
      room.id,
      reason,
      Date.now(),
      JSON.stringify({ count: rows.length, before }),
    );
  return {
    messages: rows,
    next: more ? rows.at(-1)!.id : null,
    asOf: Date.now(),
  };
}
