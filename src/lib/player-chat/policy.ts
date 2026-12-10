import { randomUUID } from "node:crypto";
import { db, broadcastCommunityPolicy } from "./server";
import {
  applicableRestrictions,
  type CommunityKind,
  type CommunityRestriction,
  type CommunityScope,
  type CommunityState,
} from "./policy-types";

type Action = "send" | "access" | "create" | "invite";
function enforcementState(user?: string): CommunityState {
  const now = Date.now();
  const rows = db()
    .prepare(
      `SELECT * FROM community_restrictions WHERE revoked IS NULL
    AND (expires IS NULL OR expires>?) AND (target IS NULL OR target=?) ORDER BY created DESC`,
    )
    .all(now, user ?? "");
  return {
    asOf: now,
    restrictions: rows.map((r) => ({
      ...r,
      rooms: JSON.parse(String(r.rooms)),
    })) as CommunityRestriction[],
  };
}
function disclosedRestrictions(
  state: CommunityState,
  user?: string,
): CommunityState {
  const visible = new Set(
    db()
      .prepare(
        `SELECT r.id FROM player_chat_rooms r JOIN community_room_settings s ON s.room=r.id
    WHERE s.deleted IS NULL AND (s.visibility='public' OR EXISTS(SELECT 1 FROM community_room_members m WHERE m.room=r.id AND m.user=?))`,
      )
      .all(user ?? "")
      .map((row) => String(row.id)),
  );
  return {
    ...state,
    restrictions: state.restrictions.flatMap((restriction) => {
      if (
        restriction.scope !== "rooms" ||
        (user && restriction.target === user)
      )
        return [restriction];
      const rooms = restriction.rooms.filter((room) => visible.has(room));
      return rooms.length ? [{ ...restriction, rooms }] : [];
    }),
  };
}
export function communityState(user?: string): CommunityState {
  return disclosedRestrictions(enforcementState(user), user);
}
export function communityOverview(includePrivate = true): CommunityState {
  const now = Date.now();
  const state = {
    asOf: now,
    restrictions: db()
      .prepare(
        `SELECT * FROM community_restrictions
    WHERE revoked IS NULL AND (expires IS NULL OR expires>?) ORDER BY created DESC`,
      )
      .all(now)
      .map((r) => ({
        ...r,
        rooms: JSON.parse(String(r.rooms)),
      })) as CommunityRestriction[],
  };
  return includePrivate ? state : disclosedRestrictions(state);
}
export function assertCommunityAction(
  user: { id: string },
  action: Action,
  room = "",
) {
  const now = Date.now();
  // Read authoritative state for every action; callers cannot bypass restrictions with stale user objects.
  const player = db()
    .prepare(
      `SELECT p.mute,p.ban,EXISTS(SELECT 1 FROM player_accounts a WHERE a.user=p.id) AS registered
    FROM players p WHERE p.id=?`,
    )
    .get(user.id);
  if (!player) throw new Error("Reconnect to community chat.");
  if (Number(player.ban) > now)
    throw new Error("Your community access is banned.");
  if (action === "send" && Number(player.mute) > now)
    throw new Error("You are muted across community chat.");
  const restrictions = applicableRestrictions(
    enforcementState(user.id),
    room,
    now,
  );
  for (const r of restrictions) {
    const blocked =
      r.kind === "ban" ||
      (action === "send" &&
        (r.kind === "pause" ||
          r.kind === "mute" ||
          (r.kind === "guest" && !player.registered))) ||
      (action === "create" && r.kind === "create") ||
      (action === "invite" && r.kind === "invite");
    if (blocked)
      throw new Error(
        `${r.kind === "pause" ? "Chat is paused" : "Community action restricted"}: ${r.reason}${r.expires ? ` (until ${new Date(r.expires).toISOString()})` : ""}`,
      );
    if (action === "send" && r.kind === "slow") {
      const since = now - r.seconds * 1000;
      const mainRecent =
        r.scope !== "rooms" &&
        db()
          .prepare("SELECT 1 FROM messages WHERE user=? AND created>? LIMIT 1")
          .get(user.id, since);
      const roomRecent =
        r.scope === "platform"
          ? db()
              .prepare(
                "SELECT 1 FROM player_chat_room_messages WHERE user=? AND created>? LIMIT 1",
              )
              .get(user.id, since)
          : r.scope === "rooms"
            ? db()
                .prepare(
                  "SELECT 1 FROM player_chat_room_messages WHERE user=? AND room=? AND created>? LIMIT 1",
                )
                .get(user.id, room, since)
            : false;
      if (mainRecent || roomRecent)
        throw new Error(
          `Slow mode: wait ${r.seconds} seconds between messages.`,
        );
    }
  }
  if (
    action === "send" &&
    !room &&
    db().prepare("SELECT locked FROM room_controls WHERE singleton=1").get()
      ?.locked
  )
    throw new Error("Main chat is temporarily paused.");
}

export function issueRestriction(
  actor: string,
  input: unknown,
  authority: "platform" | "room" = "platform",
) {
  if (!actor || !input || typeof input !== "object")
    throw new Error("Invalid restriction.");
  const data = input as Record<string, unknown>;
  const kind = data.kind as CommunityKind,
    scope = data.scope as CommunityScope;
  if (
    !["pause", "mute", "ban", "create", "invite", "guest", "slow"].includes(
      kind,
    ) ||
    !["platform", "main", "rooms"].includes(scope)
  )
    throw new Error("Select a restriction and scope.");
  if (
    typeof data.reason !== "string" ||
    data.reason.trim().length < 3 ||
    data.reason.length > 500
  )
    throw new Error("Provide a reason (3–500 characters).");
  const minutes = data.minutes === null ? null : Number(data.minutes);
  if (
    minutes !== null &&
    (!Number.isInteger(minutes) || minutes < 1 || minutes > 525600)
  )
    throw new Error("Use 1–525600 minutes or no expiration.");
  if (kind === "create" && scope !== "platform")
    throw new Error("Room creation restrictions require platform scope.");
  const rooms = Array.isArray(data.rooms) ? [...new Set(data.rooms)] : [];
  if (
    scope === "rooms" &&
    (!rooms.length ||
      rooms.length > 100 ||
      rooms.some(
        (id) =>
          typeof id !== "string" ||
          !db().prepare("SELECT 1 FROM player_chat_rooms WHERE id=?").get(id),
      ))
  )
    throw new Error("Select existing rooms.");
  if (scope !== "rooms" && rooms.length)
    throw new Error("Rooms only apply to a room scope.");
  const target = typeof data.target === "string" ? data.target : null;
  if ((kind === "mute" || kind === "ban") && !target)
    throw new Error("Select a target account.");
  if (target && !db().prepare("SELECT 1 FROM players WHERE id=?").get(target))
    throw new Error("Player not found.");
  const seconds = kind === "slow" ? Number(data.seconds) : 0;
  if (
    kind === "slow" &&
    (!Number.isInteger(seconds) || seconds < 1 || seconds > 3600)
  )
    throw new Error("Use a slow mode interval of 1–3600 seconds.");
  const now = Date.now(),
    id = randomUUID();
  db().exec("BEGIN IMMEDIATE");
  try {
    db()
      .prepare(
        `INSERT INTO community_restrictions(id,kind,scope,rooms,target,reason,actor,created,expires,seconds)
      VALUES(?,?,?,?,?,?,?,?,?,?)`,
      )
      .run(
        id,
        kind,
        scope,
        JSON.stringify(rooms),
        target,
        data.reason.trim(),
        actor,
        now,
        minutes === null ? null : now + minutes * 60000,
        seconds,
      );
    db()
      .prepare(
        "INSERT INTO community_restriction_authority(restriction,level) VALUES(?,?)",
      )
      .run(id, authority);
    for (const room of rooms)
      db()
        .prepare(
          "INSERT INTO community_restriction_rooms(restriction,room) VALUES(?,?)",
        )
        .run(id, String(room));
    db()
      .prepare(
        "INSERT INTO community_audit(actor,action,target,reason,created,result) VALUES(?,?,?,?,?,?)",
      )
      .run(
        actor,
        "restriction-issued",
        id,
        data.reason.trim(),
        now,
        JSON.stringify({ kind, scope, rooms, target, authority }),
      );
    db().exec("COMMIT");
  } catch (error) {
    db().exec("ROLLBACK");
    throw error;
  }
  broadcastCommunityPolicy();
  return id;
}
export function revokeRestriction(actor: string, id: unknown, reason: unknown) {
  if (
    typeof id !== "string" ||
    typeof reason !== "string" ||
    reason.trim().length < 3 ||
    reason.length > 500
  )
    throw new Error("Select a restriction and provide a reason.");
  const now = Date.now();
  db().exec("BEGIN IMMEDIATE");
  try {
    if (
      !db()
        .prepare(
          "UPDATE community_restrictions SET revoked=?,revoker=?,revocation_reason=? WHERE id=? AND revoked IS NULL",
        )
        .run(now, actor, reason.trim(), id).changes
    )
      throw new Error("Active restriction not found.");
    db()
      .prepare(
        "INSERT INTO community_audit(actor,action,target,reason,created,result) VALUES(?,?,?,?,?,?)",
      )
      .run(actor, "restriction-revoked", id, reason.trim(), now, "{}");
    db().exec("COMMIT");
  } catch (error) {
    db().exec("ROLLBACK");
    throw error;
  }
  broadcastCommunityPolicy();
}

// One authorization query batch per fan-out, rather than one query pair per connection.
// This is an event-local decision, never a cache that can survive a moderation change.
export function blockedCommunityRecipients(
  users: readonly string[],
  room: string,
) {
  const ids = [...new Set(users)];
  const blocked = new Set<string>();
  if (!ids.length) return blocked;
  const placeholders = ids.map(() => "?").join(",");
  const now = Date.now();
  for (const row of db()
    .prepare(`SELECT id FROM players WHERE ban>? AND id IN (${placeholders})`)
    .all(now, ...ids))
    blocked.add(String(row.id));
  const restrictions = db()
    .prepare(
      `SELECT * FROM community_restrictions WHERE kind='ban' AND revoked IS NULL
    AND (expires IS NULL OR expires>?) AND (target IS NULL OR target IN (${placeholders}))`,
    )
    .all(now, ...ids)
    .map((r) => ({
      ...r,
      rooms: JSON.parse(String(r.rooms)),
    })) as CommunityRestriction[];
  for (const restriction of applicableRestrictions(
    { asOf: now, restrictions },
    room,
    now,
  )) {
    if (restriction.target) blocked.add(restriction.target);
    else for (const id of ids) blocked.add(id);
  }
  return blocked;
}
