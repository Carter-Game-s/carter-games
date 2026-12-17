import { db, isAdmin } from "./server";
import { authenticatedPlayer } from "./auth";
import { assertRoomAccess } from "./rooms";
import { nameHistoryRetention } from "./name-history";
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
  const escaped = query.replace(/[\\%_]/g, "\\$&");
  return {
    data,
    before,
    query,
    prefix: escaped + "%",
    contains: `%${escaped}%`,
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
    { before, query, contains } = parameters(value);
  // New policy, room, relationship and administrative actions all share this audit table.
  const rows = db()
    .prepare(
      `SELECT id,actor,action,target,reason,created,result FROM community_audit
 WHERE id<? ${query ? "AND (action LIKE ? ESCAPE '\\' COLLATE NOCASE OR target LIKE ? ESCAPE '\\' COLLATE NOCASE OR actor LIKE ? ESCAPE '\\' COLLATE NOCASE OR reason LIKE ? ESCAPE '\\' COLLATE NOCASE)" : ""}
 ORDER BY id DESC LIMIT 41`,
    )
    .all(before, ...(query ? [contains, contains, contains, contains] : []));
  const more = rows.length > 40;
  if (more) rows.pop();
  audit(actor, "admin-audit-view", rows.length);
  return {
    events: rows,
    next: more ? rows.at(-1)!.id : null,
    asOf: Date.now(),
  };
}

export function administrativePlayerSearch(request: Request, value: unknown) {
  const actor = administrator(request);
  const data =
    value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  const query = typeof data.query === "string" ? data.query.trim() : "";
  if (query.length < 2 || query.length > 60)
    throw new Error("Search needs 2–60 characters.");
  const prefix = query.replace(/[\\%_]/g, "\\$&") + "%";
  let before: { seen: number; id: string } | null = null;
  if (data.before !== undefined) {
    if (
      !data.before ||
      typeof data.before !== "object" ||
      !Number.isSafeInteger((data.before as { seen?: unknown }).seen) ||
      Number((data.before as { seen: number }).seen) < 0 ||
      typeof (data.before as { id?: unknown }).id !== "string" ||
      (data.before as { id: string }).id.length > 128
    )
      throw new Error("Invalid player search cursor.");
    before = data.before as { seen: number; id: string };
  }
  const rows = db()
    .prepare(
      `SELECT p.seen AS cursorSeen,p.id,p.name,l.label,a.username,
        coalesce(a.role,'guest') AS role,p.mute,p.ban,
        (SELECT count(*) FROM messages m WHERE m.user=p.id) AS messages,
        (SELECT count(*) FROM messages m WHERE m.user=p.id AND m.created>?) AS recentMessages,
        (SELECT count(*) FROM reports r WHERE r.user=p.id) AS reports,
        (SELECT count(*) FROM player_chat_room_messages rm WHERE rm.user=p.id) AS roomMessages
       FROM players p LEFT JOIN player_labels l ON l.user=p.id
       LEFT JOIN player_accounts a ON a.user=p.id
       WHERE (? IS NULL OR p.seen<? OR (p.seen=? AND p.id<?))
         AND (p.id=? OR p.id LIKE ? ESCAPE '\\'
           OR p.name LIKE ? ESCAPE '\\' COLLATE NOCASE
           OR a.username LIKE ? ESCAPE '\\' COLLATE NOCASE
           OR l.label LIKE ? ESCAPE '\\' COLLATE NOCASE
           OR p.id IN (SELECT nh.user FROM community_name_history nh
             WHERE nh.name LIKE ? ESCAPE '\\' COLLATE NOCASE AND nh.changed>?))
       ORDER BY p.seen DESC,p.id DESC LIMIT 31`,
    )
    .all(
      Date.now() - 7 * 86_400_000,
      before?.seen ?? null,
      before?.seen ?? 0,
      before?.seen ?? 0,
      before?.id ?? "",
      query,
      prefix,
      prefix,
      prefix,
      prefix,
      prefix,
      Date.now() - nameHistoryRetention,
    ) as Array<Record<string, unknown>>;
  const more = rows.length > 30;
  if (more) rows.pop();
  const last = rows.at(-1);
  audit(actor, "admin-player-search", rows.length);
  const next =
    more && last
      ? { seen: Number(last.cursorSeen), id: String(last.id) }
      : null;
  for (const row of rows) delete row.cursorSeen;
  return {
    players: rows,
    next,
    asOf: Date.now(),
  };
}

export function administrativePlayerRestrictions(
  request: Request,
  target: unknown,
  value: unknown,
) {
  const actor = administrator(request);
  if (
    typeof target !== "string" ||
    !db().prepare("SELECT 1 FROM players WHERE id=?").get(target)
  )
    throw new Error("Player not found.");
  const data =
    value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  let before: { created: number; id: string } | null = null;
  if (data.before !== undefined) {
    const cursor = data.before as { created?: unknown; id?: unknown } | null;
    if (
      !cursor ||
      !Number.isSafeInteger(cursor.created) ||
      Number(cursor.created) < 0 ||
      typeof cursor.id !== "string" ||
      cursor.id.length > 128
    )
      throw new Error("Invalid restriction history cursor.");
    before = cursor as { created: number; id: string };
  }
  const rows = db()
    .prepare(
      `SELECT r.id,r.kind,r.scope,r.rooms,r.reason,r.actor,r.created,r.expires,
        r.revoked,r.revoker,r.revocation_reason AS revocationReason,r.seconds,
        coalesce(a.level,'platform') AS authority
       FROM community_restrictions r
       LEFT JOIN community_restriction_authority a ON a.restriction=r.id
       WHERE r.target=? AND (? IS NULL OR r.created<? OR (r.created=? AND r.id<?))
       ORDER BY r.created DESC,r.id DESC LIMIT 31`,
    )
    .all(
      target,
      before?.created ?? null,
      before?.created ?? 0,
      before?.created ?? 0,
      before?.id ?? "",
    ) as Array<Record<string, unknown>>;
  const more = rows.length > 30;
  if (more) rows.pop();
  const last = rows.at(-1);
  db()
    .prepare(
      "INSERT INTO community_audit(actor,action,target,reason,created,result) VALUES(?,?,?,?,?,?)",
    )
    .run(
      actor,
      "admin-player-restrictions-view",
      target,
      "Authorized player restriction history review",
      Date.now(),
      JSON.stringify({ count: rows.length, before }),
    );
  return {
    restrictions: rows,
    next:
      more && last
        ? { created: Number(last.created), id: String(last.id) }
        : null,
    asOf: Date.now(),
  };
}

export function administrativePlayerNameHistory(
  request: Request,
  target: unknown,
) {
  const actor = administrator(request);
  if (
    typeof target !== "string" ||
    !db().prepare("SELECT 1 FROM players WHERE id=?").get(target)
  )
    throw new Error("Player not found.");
  const history = db()
    .prepare(
      "SELECT name,changed FROM community_name_history WHERE user=? AND changed>? ORDER BY id DESC LIMIT 20",
    )
    .all(target, Date.now() - nameHistoryRetention);
  db()
    .prepare(
      "INSERT INTO community_audit(actor,action,target,reason,created,result) VALUES(?,?,?,?,?,?)",
    )
    .run(
      actor,
      "admin-player-name-history-view",
      target,
      "Authorized retained name history review",
      Date.now(),
      JSON.stringify({ count: history.length }),
    );
  return { history, asOf: Date.now() };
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
