import { createHash, randomBytes, randomUUID } from "node:crypto";
import { communityMessage, enforceMessageBudget } from "./message-policy";
import {
  assertCommunityAction,
  issueRestriction,
  revokeRestriction,
} from "./policy";
import {
  db,
  broadcast,
  broadcastCommunityPolicy,
  connectedPlayerIds,
} from "./server";
import {
  roomPermissions,
  type PublicRoom,
  type RoomInfo,
  type RoomPermission,
  type RoomMessage,
} from "./room-types";
export type { PublicRoom, RoomMessage } from "./room-types";
type Actor = { id: string; platformAdmin?: boolean };
type StoredRoom = {
  id: string;
  name: string;
  owner: string;
  visibility: string;
  description: string;
  category: string;
  icon: string;
  rules: string;
  member_limit: number;
  archived: number;
  deleted: number | null;
};
export const privateRoomsEnabled = () =>
  process.env.COMMUNITY_PRIVATE_ROOMS === "1";
const moderatorPermissions: RoomPermission[] = [
  "send",
  "links",
  "mentions",
  "invite",
  "pin",
  "delete-messages",
  "mute",
  "kick",
  "ban",
  "pause",
  "slow",
  "history",
  "reports",
];
const categories = ["general", "games", "movies", "music", "study"];
const icons = ["chat", "games", "movies", "music", "study"];
const hash = (token: string) =>
  createHash("sha256").update(token).digest("hex");
function transaction<T>(work: () => T): T {
  db().exec("BEGIN IMMEDIATE");
  try {
    const result = work();
    db().exec("COMMIT");
    return result;
  } catch (error) {
    db().exec("ROLLBACK");
    throw error;
  }
}
function text(input: unknown, max: number, minimum = 0) {
  if (typeof input !== "string") throw new Error("Enter text.");
  const value = input
    .replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, " ")
    .trim();
  if (value.length < minimum || value.length > max)
    throw new Error(`Use ${minimum}–${max} characters.`);
  return value;
}
function roomName(input: unknown) {
  const value = text(input, 24, 3).replace(/\s+/g, " ");
  if (!/^[\p{L}\p{N} _-]+$/u.test(value))
    throw new Error(
      "Room names must be 3–24 letters, numbers, spaces, _ or -.",
    );
  if (/^(global|admin|staff|system)$/i.test(value))
    throw new Error("That room name is reserved.");
  communityMessage(value);
  return value;
}
function findRoom(id: unknown) {
  if (typeof id !== "string") throw new Error("Room unavailable.");
  const r = db()
    .prepare(
      `SELECT r.*,s.* FROM player_chat_rooms r JOIN community_room_settings s ON s.room=r.id WHERE r.id=? AND s.deleted IS NULL`,
    )
    .get(id) as StoredRoom | undefined;
  if (!r) throw new Error("Room unavailable.");
  return r;
}
function member(room: string, user: string) {
  return db()
    .prepare("SELECT role FROM community_room_members WHERE room=? AND user=?")
    .get(room, user);
}
function audit(
  actor: Actor,
  action: string,
  room: string,
  reason: string,
  result: Record<string, unknown> = {},
) {
  db()
    .prepare(
      "INSERT INTO community_audit(actor,action,target,reason,created,result) VALUES(?,?,?,?,?,?)",
    )
    .run(
      actor.id,
      action,
      room,
      reason,
      Date.now(),
      JSON.stringify({ room, ...result }),
    );
}
export function assertRoomAccess(actor: Actor, id: unknown) {
  const r = findRoom(id);
  if (actor.platformAdmin) return r;
  assertCommunityAction(actor, "access", r.id);
  if ((r.visibility !== "public" || r.archived) && !member(r.id, actor.id))
    throw new Error(
      "Room unavailable. Membership or an invitation is required.",
    );
  return r;
}
export function roomCapabilities(actor: Actor, id: unknown): RoomPermission[] {
  const r = assertRoomAccess(actor, id);
  if (actor.platformAdmin || r.owner === actor.id) return [...roomPermissions];
  const m = member(r.id, actor.id);
  const permissions = new Set<RoomPermission>(
    m?.role === "moderator"
      ? moderatorPermissions
      : ["send", "links", "mentions"],
  );
  for (const row of db()
    .prepare(
      "SELECT permission,allowed FROM community_room_grants WHERE room=? AND user=?",
    )
    .all(r.id, actor.id)) {
    if (row.allowed) permissions.add(row.permission as RoomPermission);
    else permissions.delete(row.permission as RoomPermission);
  }
  return [...permissions];
}
function requireRoom(actor: Actor, id: unknown, permission: RoomPermission) {
  const r = assertRoomAccess(actor, id);
  if (!roomCapabilities(actor, r.id).includes(permission))
    throw new Error("You do not have permission for that room action.");
  return r;
}
const summary = `SELECT r.id,r.name,r.owner,s.visibility,s.description,s.category,s.icon,s.rules,s.member_limit AS memberLimit,s.archived,
 m.role AS memberRole,coalesce(m.favorite,0) AS favorite,coalesce(m.notify,1) AS notify,
 (SELECT count(*) FROM player_chat_room_messages x WHERE x.room=r.id AND NOT EXISTS(SELECT 1 FROM community_room_hidden h WHERE h.message=x.id)) AS count,
 CASE WHEN m.user IS NULL THEN 0 ELSE (SELECT count(*) FROM player_chat_room_messages x WHERE x.room=r.id AND x.id>m.last_read AND NOT EXISTS(SELECT 1 FROM community_room_hidden h WHERE h.message=x.id)) END AS unread
 FROM player_chat_rooms r JOIN community_room_settings s ON s.room=r.id
 LEFT JOIN community_room_members m ON m.room=r.id AND m.user=?`;
export function listRooms(user: Actor): PublicRoom[] {
  assertCommunityAction(user, "access", "*");
  return db()
    .prepare(
      summary +
        ` WHERE s.deleted IS NULL AND (s.visibility='public' OR m.user IS NOT NULL) AND (s.archived=0 OR m.user IS NOT NULL) ORDER BY m.favorite DESC,r.name COLLATE NOCASE LIMIT 100`,
    )
    .all(user.id) as PublicRoom[];
}
function roomSummary(user: Actor, id: string) {
  return db()
    .prepare(summary + " WHERE r.id=?")
    .get(user.id, id) as PublicRoom;
}
export function createRoom(
  user: { id: string },
  input: unknown,
  options: unknown = {},
): PublicRoom {
  const name = roomName(input);
  assertCommunityAction(user, "create", "*");
  const settings = (
    options && typeof options === "object" ? options : {}
  ) as Record<string, unknown>;
  const visibility = settings.visibility ?? "public";
  if (visibility !== "public" && !privateRoomsEnabled())
    throw new Error("Private room creation is not enabled in this release.");
  if (!["public", "private", "invite"].includes(String(visibility)))
    throw new Error("Choose a room visibility.");
  const count = Number(
    db()
      .prepare(
        "SELECT count(*) AS n FROM community_room_settings WHERE deleted IS NULL",
      )
      .get()?.n,
  );
  if (count >= 100) throw new Error("The room limit has been reached.");
  if (
    Number(
      db()
        .prepare(
          "SELECT count(*) AS n FROM player_chat_rooms r JOIN community_room_settings s ON s.room=r.id WHERE r.owner=? AND s.deleted IS NULL",
        )
        .get(user.id)?.n,
    ) >= 5
  )
    throw new Error("You can own up to five active rooms.");
  const id = name.toLowerCase().replace(/\s+/g, "-");
  const now = Date.now();
  if (
    db()
      .prepare(
        "SELECT 1 FROM player_chat_rooms WHERE name=? COLLATE NOCASE OR id=?",
      )
      .get(name, id)
  )
    throw new Error("That room name is unavailable.");
  transaction(() => {
    db()
      .prepare(
        "INSERT INTO player_chat_rooms(id,name,owner,created) VALUES(?,?,?,?)",
      )
      .run(id, name, user.id, now);
    db()
      .prepare(
        "INSERT INTO community_room_settings(room,visibility,updated) VALUES(?,?,?)",
      )
      .run(id, String(visibility), now);
    db()
      .prepare(
        "INSERT INTO community_room_members(room,user,role,joined) VALUES(?,?,'owner',?)",
      )
      .run(id, user.id, now);
    audit(user, "room-created", id, "Room created", { visibility });
  });
  return roomSummary(user, id);
}
function addMember(user: Actor, r: StoredRoom) {
  if (member(r.id, user.id)) return;
  if (r.archived) throw new Error("This room is archived.");
  const count = Number(
    db()
      .prepare("SELECT count(*) AS n FROM community_room_members WHERE room=?")
      .get(r.id)?.n,
  );
  if (count >= r.member_limit) throw new Error("This room is full.");
  db()
    .prepare(
      "INSERT INTO community_room_members(room,user,joined) VALUES(?,?,?)",
    )
    .run(r.id, user.id, Date.now());
}
export function joinRoom(user: Actor, id: unknown) {
  const r = assertRoomAccess(user, id);
  transaction(() => addMember(user, r));
  broadcastCommunityPolicy(user.id);
  broadcast("room-updated", r.id);
  return roomSummary(user, r.id);
}
export function leaveRoom(user: Actor, id: unknown) {
  const r = assertRoomAccess(user, id);
  if (r.owner === user.id)
    throw new Error("Transfer ownership or archive your room before leaving.");
  transaction(() => {
    db()
      .prepare("DELETE FROM community_room_members WHERE room=? AND user=?")
      .run(r.id, user.id);
    db()
      .prepare("DELETE FROM community_room_grants WHERE room=? AND user=?")
      .run(r.id, user.id);
  });
  broadcast("room-access-changed", { room: r.id, user: user.id });
  broadcastCommunityPolicy(user.id);
  broadcast("room-updated", r.id);
}
export function roomInfo(user: Actor, id: unknown): RoomInfo {
  const r = assertRoomAccess(user, id),
    permissions = roomCapabilities(user, r.id);
  const online = connectedPlayerIds();
  if (user.platformAdmin)
    audit(
      user,
      "room-inspected",
      r.id,
      "Authorized platform moderation review",
    );
  return {
    asOf: Date.now(),
    privateRoomsEnabled: privateRoomsEnabled(),
    room: roomSummary(user, r.id),
    permissions,
    pinned:
      (db()
        .prepare(
          "SELECT m.id,m.user,m.name,m.text,m.created FROM player_chat_room_messages m JOIN community_room_settings s ON s.pinned=m.id WHERE s.room=? AND m.room=s.room AND NOT EXISTS(SELECT 1 FROM community_room_hidden h WHERE h.message=m.id)",
        )
        .get(r.id) as RoomMessage | undefined) ?? null,
    reports: permissions.includes("reports")
      ? (db()
          .prepare(
            `SELECT rr.id,rr.message,rr.target,p.name AS targetName,rr.text,rr.reason,rr.created,rr.status,rr.resolution
             FROM community_room_reports rr LEFT JOIN players p ON p.id=rr.target
             WHERE rr.room=? ORDER BY CASE rr.status WHEN 'pending' THEN 0 ELSE 1 END,rr.id DESC LIMIT 50`,
          )
          .all(r.id) as RoomInfo["reports"])
      : [],
    members: db()
      .prepare(
        "SELECT p.id,p.name,m.role FROM community_room_members m JOIN players p ON p.id=m.user WHERE m.room=? ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'moderator' THEN 1 ELSE 2 END,p.name LIMIT 200",
      )
      .all(r.id)
      .map((row) => ({
        id: String(row.id),
        name: String(row.name),
        role: String(row.role),
        online: online.has(String(row.id)),
      })),
    restrictions: permissions.includes("history")
      ? db()
          .prepare(
            `SELECT r.*,p.name AS targetName,coalesce(auth.level,'platform') AS authority FROM community_restriction_rooms rr
      JOIN community_restrictions r ON r.id=rr.restriction LEFT JOIN players p ON p.id=r.target LEFT JOIN community_restriction_authority auth ON auth.restriction=r.id
      WHERE rr.room=? AND r.revoked IS NULL AND (r.expires IS NULL OR r.expires>?) ORDER BY r.created DESC LIMIT 50`,
          )
          .all(r.id, Date.now())
          .map((row) => {
            const permission =
              row.kind === "mute"
                ? "mute"
                : row.kind === "ban"
                  ? "ban"
                  : row.kind === "pause" || row.kind === "slow"
                    ? "pause"
                    : null;
            return {
              id: String(row.id),
              kind: String(row.kind),
              reason: String(row.reason),
              created: Number(row.created),
              expires: row.expires === null ? null : Number(row.expires),
              target: row.target === null ? null : String(row.target),
              targetName:
                row.targetName === null ? null : String(row.targetName),
              revocable:
                JSON.stringify([r.id]) === row.rooms &&
                permission !== null &&
                permissions.includes(permission) &&
                Boolean(
                  user.platformAdmin ||
                  (row.authority === "room" &&
                    (row.actor === user.id || user.id === r.owner)),
                ),
            };
          })
      : [],
    audit: permissions.includes("history")
      ? (db()
          .prepare(
            `SELECT id,actor,action,reason,created FROM community_audit WHERE target=? OR target IN (SELECT restriction FROM community_restriction_rooms WHERE room=?) ORDER BY id DESC LIMIT 35`,
          )
          .all(r.id, r.id) as RoomInfo["audit"])
      : [],
    invites: permissions.includes("manage-invites")
      ? (db()
          .prepare(
            "SELECT id,creator,created,expires,max_uses,uses,revoked FROM community_room_invites WHERE room=? ORDER BY created DESC LIMIT 50",
          )
          .all(r.id) as RoomInfo["invites"])
      : [],
  };
}
export function roomHistory(
  user: Actor,
  roomId: unknown,
  before = Number.MAX_SAFE_INTEGER,
): RoomMessage[] {
  const r = assertRoomAccess(user, roomId);
  if (!Number.isSafeInteger(before) || before < 1)
    throw new Error("Invalid history cursor.");
  return (
    db()
      .prepare(
        `SELECT id,user,name,text,created FROM player_chat_room_messages m WHERE room=? AND id<? AND NOT EXISTS(SELECT 1 FROM community_room_hidden h WHERE h.message=m.id) ORDER BY id DESC LIMIT 35`,
      )
      .all(r.id, before) as RoomMessage[]
  ).reverse();
}
// Reconcile only IDs already held by this viewer; never disclose another room's IDs.
export function visibleRoomMessages(
  user: Actor,
  roomId: unknown,
  input: string,
) {
  const r = assertRoomAccess(user, roomId);
  if (input.length > 3740 || (input && !/^\d+(,\d+)*$/.test(input)))
    throw new Error("Invalid known message IDs.");
  const ids = input ? input.split(",").map(Number) : [];
  if (ids.length > 220 || ids.some((id) => !Number.isSafeInteger(id) || id < 1))
    throw new Error("Invalid known message IDs.");
  if (!ids.length) return [];
  return db()
    .prepare(
      `SELECT id FROM player_chat_room_messages m WHERE room=? AND id IN (${ids.map(() => "?").join(",")}) AND NOT EXISTS(SELECT 1 FROM community_room_hidden h WHERE h.message=m.id)`,
    )
    .all(r.id, ...ids)
    .map((row) => Number(row.id));
}
export function postRoomMessage(
  user: { id: string; name: string; mute: number },
  roomId: unknown,
  input: unknown,
  nonce: unknown,
) {
  const r = requireRoom(user, roomId, "send");
  assertCommunityAction(user, "send", r.id);
  if (r.archived) throw new Error("This room is archived.");
  if (typeof nonce !== "string" || !/^[a-f0-9-]{36}$/i.test(nonce))
    throw new Error("Invalid message ID.");
  const content = communityMessage(input),
    permissions = roomCapabilities(user, r.id);
  if (/(?:https?:\/\/|www\.)/i.test(content) && !permissions.includes("links"))
    throw new Error("Links are disabled for your room role.");
  if (
    /(?:^|\s)@[a-z0-9_-]+/i.test(content) &&
    !permissions.includes("mentions")
  )
    throw new Error("Mentions are disabled for your room role.");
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
        "SELECT 1 FROM player_chat_room_messages WHERE room=? AND user=? AND lower(text)=lower(?) AND created>? LIMIT 1",
      )
      .get(r.id, user.id, content, now - 30000)
  )
    throw new Error("You recently sent that message.");
  const id = transaction(() => {
    addMember(user, r);
    const result = db()
      .prepare(
        "INSERT INTO player_chat_room_messages(room,user,nonce,name,text,created) VALUES(?,?,?,?,?,?)",
      )
      .run(r.id, user.id, nonce, user.name, content, now);
    return Number(result.lastInsertRowid);
  });
  broadcast("room-message", {
    room: r.id,
    message: {
      id,
      user: user.id,
      name: user.name,
      text: content,
      created: now,
      announcement: 0,
    },
  });
}
export function createInvite(user: Actor, id: unknown, input: unknown) {
  const r = requireRoom(user, id, "invite");
  assertCommunityAction(user, "invite", r.id);
  if (r.archived) throw new Error("This room is archived.");
  const data = (input && typeof input === "object" ? input : {}) as Record<
    string,
    unknown
  >;
  const minutes = Number(data.minutes ?? 1440),
    uses = Number(data.uses ?? 10);
  if (
    !Number.isInteger(minutes) ||
    minutes < 1 ||
    minutes > 43200 ||
    !Number.isInteger(uses) ||
    uses < 1 ||
    uses > 200
  )
    throw new Error("Use 1–43200 minutes and 1–200 uses.");
  const token = randomBytes(32).toString("hex"),
    invite = randomUUID(),
    now = Date.now();
  transaction(() => {
    db()
      .prepare(
        "INSERT INTO community_room_invites(id,room,token_hash,creator,created,expires,max_uses) VALUES(?,?,?,?,?,?,?)",
      )
      .run(
        invite,
        r.id,
        hash(token),
        user.id,
        now,
        now + minutes * 60000,
        uses,
      );
    audit(user, "room-invite-created", r.id, "Invitation created", {
      invite,
      expires: now + minutes * 60000,
      maxUses: uses,
    });
  });
  return { id: invite, token, expires: now + minutes * 60000 };
}
export function acceptInvite(user: Actor, input: unknown) {
  if (typeof input !== "string" || !/^[a-f0-9]{64}$/.test(input))
    throw new Error("Invalid invitation.");
  const result = transaction(() => {
    const row = db()
      .prepare(
        "SELECT * FROM community_room_invites WHERE token_hash=? AND revoked IS NULL AND expires>? AND uses<max_uses",
      )
      .get(hash(input), Date.now());
    if (!row) throw new Error("Invitation expired, revoked or used up.");
    const r = findRoom(row.room);
    assertCommunityAction(user, "access", r.id);
    if (!member(r.id, user.id)) {
      addMember(user, r);
      db()
        .prepare("UPDATE community_room_invites SET uses=uses+1 WHERE id=?")
        .run(String(row.id));
      audit(user, "room-invite-accepted", r.id, "Invitation accepted", {
        invite: row.id,
      });
    }
    return roomSummary(user, r.id);
  });
  broadcastCommunityPolicy(user.id);
  broadcast("room-updated", result.id);
  return result;
}
export function roomPreference(user: Actor, id: unknown, input: unknown) {
  const r = assertRoomAccess(user, id);
  const data = (input && typeof input === "object" ? input : {}) as Record<
    string,
    unknown
  >;
  transaction(() => {
    addMember(user, r);
    if (typeof data.favorite === "boolean")
      db()
        .prepare(
          "UPDATE community_room_members SET favorite=? WHERE room=? AND user=?",
        )
        .run(Number(data.favorite), r.id, user.id);
    if (typeof data.notify === "boolean")
      db()
        .prepare(
          "UPDATE community_room_members SET notify=? WHERE room=? AND user=?",
        )
        .run(Number(data.notify), r.id, user.id);
    if (data.read === true) {
      const cursor =
        data.cursor === undefined
          ? Number.MAX_SAFE_INTEGER
          : Number(data.cursor);
      if (!Number.isSafeInteger(cursor) || cursor < 0)
        throw new Error("Invalid read cursor.");
      const last = Number(
        db()
          .prepare(
            "SELECT coalesce(max(id),0) AS n FROM player_chat_room_messages WHERE room=? AND id<=?",
          )
          .get(r.id, cursor)?.n,
      );
      db()
        .prepare(
          "UPDATE community_room_members SET last_read=max(last_read,?) WHERE room=? AND user=?",
        )
        .run(last, r.id, user.id);
    }
  });
}
function targetMember(actor: Actor, r: StoredRoom, target: unknown) {
  if (typeof target !== "string" || !member(r.id, target))
    throw new Error("Choose a room member.");
  if (target === r.owner)
    throw new Error("Room owners are protected. Transfer ownership first.");
  if (
    !actor.platformAdmin &&
    target !== actor.id &&
    ((member(r.id, target)?.role === "moderator" && actor.id !== r.owner) ||
      db()
        .prepare(
          "SELECT 1 FROM player_accounts WHERE user=? AND role<>'player'",
        )
        .get(target))
  )
    throw new Error("A higher-ranking moderator must review this target.");
  return target;
}
export function manageRoom(
  actor: Actor,
  id: unknown,
  action: unknown,
  input: unknown,
) {
  const r = assertRoomAccess(actor, id),
    data = (input && typeof input === "object" ? input : {}) as Record<
      string,
      unknown
    >;
  const reason = text(data.reason, 500, 3);
  if (action === "settings") {
    requireRoom(actor, r.id, "settings");
    const name = roomName(data.name ?? r.name),
      description = text(data.description ?? r.description, 300),
      rules = text(data.rules ?? r.rules, 1500),
      category = String(data.category ?? r.category),
      icon = String(data.icon ?? r.icon),
      visibility = String(data.visibility ?? r.visibility),
      limit = Number(data.memberLimit ?? r.member_limit);
    if (
      visibility !== "public" &&
      r.visibility === "public" &&
      !privateRoomsEnabled()
    )
      throw new Error("Private room creation is not enabled in this release.");
    if (
      !categories.includes(category) ||
      !icons.includes(icon) ||
      !["public", "private", "invite"].includes(visibility) ||
      !Number.isInteger(limit) ||
      limit < 2 ||
      limit > 200
    )
      throw new Error("Invalid room settings.");
    if (
      Number(
        db()
          .prepare(
            "SELECT count(*) AS n FROM community_room_members WHERE room=?",
          )
          .get(r.id)?.n,
      ) > limit
    )
      throw new Error("Member limit cannot be below current membership.");
    transaction(() => {
      db()
        .prepare("UPDATE player_chat_rooms SET name=? WHERE id=?")
        .run(name, r.id);
      db()
        .prepare(
          "UPDATE community_room_settings SET description=?,rules=?,category=?,icon=?,visibility=?,member_limit=?,updated=? WHERE room=?",
        )
        .run(
          description,
          rules,
          category,
          icon,
          visibility,
          limit,
          Date.now(),
          r.id,
        );
      audit(actor, "room-settings", r.id, reason, {
        previousVisibility: r.visibility,
        visibility,
        memberLimit: limit,
      });
    });
  } else if (
    action === "archive" ||
    action === "unarchive" ||
    action === "delete"
  ) {
    requireRoom(actor, r.id, "settings");
    if (!actor.platformAdmin && actor.id !== r.owner)
      throw new Error("Only the owner can archive or delete this room.");
    transaction(() => {
      if (action === "delete")
        db()
          .prepare("UPDATE community_room_settings SET deleted=? WHERE room=?")
          .run(Date.now(), r.id);
      else
        db()
          .prepare("UPDATE community_room_settings SET archived=? WHERE room=?")
          .run(Number(action === "archive"), r.id);
      audit(actor, "room-" + action, r.id, reason);
    });
    if (action === "delete") broadcast("room-deleted", r.id);
  } else if (action === "transfer") {
    if (!actor.platformAdmin && actor.id !== r.owner)
      throw new Error("Only the owner can transfer ownership.");
    const target = targetMember(actor, r, data.target);
    transaction(() => {
      db()
        .prepare("UPDATE player_chat_rooms SET owner=? WHERE id=?")
        .run(target, r.id);
      db()
        .prepare(
          "UPDATE community_room_members SET role=CASE WHEN user=? THEN 'owner' ELSE 'member' END WHERE room=? AND user IN (?,?)",
        )
        .run(target, r.id, r.owner, target);
      audit(actor, "room-owner-transfer", r.id, reason, {
        from: r.owner,
        to: target,
      });
    });
  } else if (action === "moderator" || action === "member") {
    requireRoom(actor, r.id, "moderators");
    const target = targetMember(actor, r, data.target);
    if (
      action === "moderator" &&
      moderatorPermissions.some(
        (permission) => !roomCapabilities(actor, r.id).includes(permission),
      )
    )
      throw new Error("You cannot grant permissions you do not possess.");
    transaction(() => {
      db()
        .prepare(
          "UPDATE community_room_members SET role=? WHERE room=? AND user=?",
        )
        .run(action, r.id, target);
      audit(actor, "room-role", r.id, reason, { target, role: action });
    });
  } else if (action === "permission") {
    requireRoom(actor, r.id, "moderators");
    const target = targetMember(actor, r, data.target),
      permission = data.permission as RoomPermission;
    if (
      !roomPermissions.includes(permission) ||
      typeof data.allowed !== "boolean" ||
      !roomCapabilities(actor, r.id).includes(permission)
    )
      throw new Error("You cannot grant that permission.");
    transaction(() => {
      db()
        .prepare(
          "INSERT INTO community_room_grants(room,user,permission,allowed) VALUES(?,?,?,?) ON CONFLICT(room,user,permission) DO UPDATE SET allowed=excluded.allowed",
        )
        .run(r.id, target, permission, Number(data.allowed));
      audit(actor, "room-permission", r.id, reason, {
        target,
        permission,
        allowed: data.allowed,
      });
    });
  } else if (action === "mute" || action === "ban" || action === "kick") {
    requireRoom(actor, r.id, action);
    const target = targetMember(actor, r, data.target);
    const minutes = data.minutes === undefined ? 15 : data.minutes;
    if (
      action !== "kick" &&
      minutes !== null &&
      ![5, 15, 60, 360, 1440, 10080].includes(Number(minutes))
    )
      throw new Error("Choose a supported room restriction duration.");
    if (
      action !== "kick" &&
      minutes === null &&
      !actor.platformAdmin &&
      r.owner !== actor.id
    )
      throw new Error(
        "Only the room owner or platform administrator can make a permanent restriction.",
      );
    issueRestriction(
      actor.id,
      {
        kind: action === "mute" ? "mute" : "ban",
        scope: "rooms",
        rooms: [r.id],
        target,
        reason,
        minutes:
          action === "kick" ? 5 : minutes === null ? null : Number(minutes),
      },
      actor.platformAdmin ? "platform" : "room",
    );
    if (action !== "mute") {
      db()
        .prepare("DELETE FROM community_room_members WHERE room=? AND user=?")
        .run(r.id, target);
      db()
        .prepare("DELETE FROM community_room_grants WHERE room=? AND user=?")
        .run(r.id, target);
      broadcast("room-access-changed", { room: r.id, user: target });
    }
  } else if (action === "pause" || action === "slow") {
    requireRoom(actor, r.id, action);
    const minutes = data.minutes ?? 15;
    if (![5, 15, 60, 360, 1440, 10080].includes(Number(minutes)))
      throw new Error("Choose a supported room control duration.");
    const seconds = data.seconds ?? 10;
    if (action === "slow" && ![5, 10, 30, 60].includes(Number(seconds)))
      throw new Error("Choose a supported room slow mode interval.");
    issueRestriction(
      actor.id,
      {
        kind: action,
        scope: "rooms",
        rooms: [r.id],
        reason,
        minutes: Number(minutes),
        seconds: Number(seconds),
      },
      actor.platformAdmin ? "platform" : "room",
    );
  } else if (action === "revoke") {
    const restriction = db()
      .prepare(
        "SELECT r.*,coalesce(a.level,'platform') AS authority FROM community_restrictions r LEFT JOIN community_restriction_authority a ON a.restriction=r.id WHERE r.id=? AND r.scope='rooms'",
      )
      .get(String(data.restriction ?? ""));
    if (!restriction || JSON.stringify([r.id]) !== restriction.rooms)
      throw new Error("Choose a restriction belonging only to this room.");
    const permission =
      restriction.kind === "mute"
        ? "mute"
        : restriction.kind === "ban"
          ? "ban"
          : restriction.kind === "pause" || restriction.kind === "slow"
            ? "pause"
            : null;
    if (!permission)
      throw new Error("This restriction cannot be revoked from room controls.");
    requireRoom(actor, r.id, permission);
    if (!actor.platformAdmin && restriction.authority !== "room")
      throw new Error("Platform-issued restrictions require platform review.");
    if (
      !actor.platformAdmin &&
      actor.id !== r.owner &&
      restriction.actor !== actor.id
    )
      throw new Error(
        "Only the owner can review another room moderator's restriction.",
      );
    revokeRestriction(actor.id, String(restriction.id), reason);
  } else if (action === "revoke-invite") {
    requireRoom(actor, r.id, "manage-invites");
    transaction(() => {
      if (
        !db()
          .prepare(
            "UPDATE community_room_invites SET revoked=? WHERE id=? AND room=? AND revoked IS NULL",
          )
          .run(Date.now(), String(data.invite ?? ""), r.id).changes
      )
        throw new Error("Invitation not found.");
      audit(actor, "room-invite-revoked", r.id, reason, {
        invite: data.invite,
      });
    });
  } else if (action === "resolve-report") {
    requireRoom(actor, r.id, "reports");
    const report = Number(data.report),
      status = data.status;
    if (
      !Number.isSafeInteger(report) ||
      !["resolved", "dismissed"].includes(String(status))
    )
      throw new Error("Choose a report and status.");
    transaction(() => {
      if (
        !db()
          .prepare(
            "UPDATE community_room_reports SET status=?,resolution=? WHERE room=? AND id=?",
          )
          .run(String(status), reason, r.id, report).changes
      )
        throw new Error("Report not found.");
      audit(actor, "room-report-reviewed", r.id, reason, { report, status });
    });
  } else if (action === "delete-messages") {
    requireRoom(actor, r.id, "delete-messages");
    const ids = data.messages;
    if (
      !Array.isArray(ids) ||
      !ids.length ||
      ids.length > 50 ||
      ids.some((id) => !Number.isSafeInteger(id) || id < 1) ||
      new Set(ids).size !== ids.length
    )
      throw new Error("Select 1–50 distinct room messages.");
    transaction(() => {
      const count = db()
        .prepare(
          `SELECT count(*) AS n FROM player_chat_room_messages WHERE room=? AND id IN (${ids.map(() => "?").join(",")})`,
        )
        .get(r.id, ...ids);
      if (Number(count?.n) !== ids.length)
        throw new Error("A selected message does not belong to this room.");
      const hide = db().prepare(
        "INSERT OR IGNORE INTO community_room_hidden(message,room,actor,created) VALUES(?,?,?,?)",
      );
      const now = Date.now();
      for (const id of ids) hide.run(id, r.id, actor.id, now);
      db()
        .prepare(
          `UPDATE community_room_settings SET pinned=NULL WHERE room=? AND pinned IN (${ids.map(() => "?").join(",")})`,
        )
        .run(r.id, ...ids);
      audit(actor, "room-delete-messages", r.id, reason, { messages: ids });
    });
    broadcast("room-messages-deleted", { room: r.id, messages: ids });
  } else if (action === "delete-message" || action === "pin") {
    requireRoom(actor, r.id, action === "pin" ? "pin" : "delete-messages");
    const message = Number(data.message);
    if (
      !Number.isSafeInteger(message) ||
      !db()
        .prepare(
          "SELECT 1 FROM player_chat_room_messages WHERE room=? AND id=?",
        )
        .get(r.id, message)
    )
      throw new Error("Message not found.");
    transaction(() => {
      if (action === "pin")
        db()
          .prepare("UPDATE community_room_settings SET pinned=? WHERE room=?")
          .run(message, r.id);
      else
        db()
          .prepare(
            "INSERT OR IGNORE INTO community_room_hidden(message,room,actor,created) VALUES(?,?,?,?)",
          )
          .run(message, r.id, actor.id, Date.now());
      audit(actor, "room-" + action, r.id, reason, { message });
    });
    if (action === "delete-message")
      broadcast("room-message-deleted", { room: r.id, message });
  } else throw new Error("Unknown room action.");
  broadcast("room-updated", r.id);
  return action === "delete" ? null : roomInfo(actor, r.id);
}
export function reportRoomMessage(
  user: Actor,
  id: unknown,
  message: unknown,
  reason: unknown,
) {
  const r = assertRoomAccess(user, id),
    value = text(reason, 250, 3),
    row = db()
      .prepare(
        "SELECT id,user,text FROM player_chat_room_messages WHERE room=? AND id=?",
      )
      .get(r.id, Number(message));
  if (!row) throw new Error("Message not found.");
  if (row.user === user.id)
    throw new Error("Choose a message from another room member.");
  const created = transaction(() => {
    if (
      db()
        .prepare(
          "SELECT 1 FROM community_room_reports WHERE reporter=? AND message=?",
        )
        .get(user.id, Number(row.id))
    )
      return false;
    if (
      Number(
        db()
          .prepare(
            "SELECT count(*) AS count FROM community_room_reports WHERE status='pending'",
          )
          .get()?.count,
      ) >= 3000
    )
      throw new Error("Room report queue is full. Try again later.");
    return (
      db()
        .prepare(
          "INSERT OR IGNORE INTO community_room_reports(room,message,reporter,target,text,reason,created) VALUES(?,?,?,?,?,?,?)",
        )
        .run(
          r.id,
          Number(row.id),
          user.id,
          String(row.user),
          String(row.text),
          value,
          Date.now(),
        ).changes > 0
    );
  });
  broadcast("room-updated", r.id);
  return created;
}

export function pinnedRoomMessage(user: Actor, id: unknown) {
  const r = assertRoomAccess(user, id);
  return (
    (db()
      .prepare(
        "SELECT m.id,m.user,m.name,m.text,m.created FROM player_chat_room_messages m JOIN community_room_settings s ON s.pinned=m.id WHERE s.room=? AND m.room=s.room AND NOT EXISTS(SELECT 1 FROM community_room_hidden h WHERE h.message=m.id)",
      )
      .get(r.id) as RoomMessage | undefined) ?? null
  );
}
