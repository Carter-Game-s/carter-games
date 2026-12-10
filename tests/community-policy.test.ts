// @vitest-environment node
import { beforeAll, expect, it, vi } from "vitest";
import { db, session, post, moderate } from "@/lib/player-chat/server";
import { createRoom, postRoomMessage } from "@/lib/player-chat/rooms";
import {
  assertCommunityAction,
  issueRestriction,
  revokeRestriction,
  communityState,
} from "@/lib/player-chat/policy";
import {
  authenticatedPlayer,
  issueSession,
  revokeSession,
  migrateGuest,
} from "@/lib/player-chat/auth";
import { randomUUID } from "node:crypto";

beforeAll(() => {
  vi.stubEnv("PLAYER_CHAT_DB", ":memory:");
  db();
});
const player = () => session("");
function pause(scope: string, rooms: string[] = [], extra = {}) {
  return issueRestriction("reviewer", {
    kind: "pause",
    scope,
    rooms,
    reason: "Safety review",
    minutes: 15,
    ...extra,
  });
}
function send(user: ReturnType<typeof player>, room = "") {
  return room
    ? postRoomMessage(user, room, "Test " + randomUUID(), randomUUID())
    : post(user, "Test " + randomUUID(), randomUUID());
}
function clear() {
  db().exec(
    "DELETE FROM community_restrictions; UPDATE room_controls SET locked=0; UPDATE players SET mute=0,ban=0;",
  );
}

it("enforces platform pauses in main, existing and newly created rooms with no implicit owner bypass", () => {
  clear();
  const u = player(),
    a = createRoom(u, "Existing " + randomUUID().slice(0, 5));
  pause("platform");
  const b = createRoom(u, "New " + randomUUID().slice(0, 5));
  for (const room of ["", a.id, b.id])
    expect(() => send(u, room)).toThrow("paused");
});
it("scopes main and selected room pauses independently and preserves overlapping pauses", () => {
  clear();
  const u = player(),
    a = createRoom(u, "Scope " + randomUUID().slice(0, 5)),
    b = createRoom(u, "Other " + randomUUID().slice(0, 5));
  const main = pause("main"),
    specific = pause("rooms", [a.id]);
  expect(() => send(u)).toThrow("paused");
  expect(() => send(u, a.id)).toThrow("paused");
  expect(() => send(u, b.id)).not.toThrow();
  const all = pause("platform");
  revokeRestriction("reviewer", all, "Review complete");
  expect(() => send(u)).toThrow("paused");
  expect(() => send(u, a.id)).toThrow("paused");
  revokeRestriction("reviewer", specific, "Room safe");
  expect(() => send(u, a.id)).not.toThrow();
  revokeRestriction("reviewer", main, "Main safe");
  expect(() => send(u)).not.toThrow();
});
it("expires pauses server-side, without requiring the client to reconnect or send a timer event", () => {
  clear();
  const u = player();
  const id = pause("platform");
  db()
    .prepare("UPDATE community_restrictions SET expires=? WHERE id=?")
    .run(Date.now() - 1, id);
  expect(() => send(u)).not.toThrow();
  expect(communityState(u.id).restrictions).toHaveLength(0);
});
it("reads bans and mutes from authoritative storage, including stale callers and room creation", () => {
  clear();
  const u = player(),
    r = createRoom(u, "Restriction " + randomUUID().slice(0, 5));
  moderate("mute", u.id, 15);
  expect(() => send(u, r.id)).toThrow("muted");
  moderate("ban", u.id, 15);
  expect(() => createRoom(u, "Blocked room")).toThrow("banned");
  expect(() => assertCommunityAction(u, "access", r.id)).toThrow("banned");
});
it("keeps independent targeted restrictions, supports creation restrictions, and rejects invalid scope", () => {
  clear();
  const u = player(),
    v = player();
  const id = issueRestriction("reviewer", {
    kind: "mute",
    scope: "platform",
    reason: "Reviewed spam",
    minutes: null,
    target: u.id,
  });
  expect(() => send(u)).toThrow("restricted");
  expect(() => send(v)).not.toThrow();
  issueRestriction("reviewer", {
    kind: "create",
    scope: "platform",
    reason: "Room maintenance",
    minutes: 15,
  });
  expect(() => createRoom(v, "Creation denied")).toThrow("restricted");
  expect(() => pause("rooms", ["missing"])).toThrow("existing rooms");
  revokeRestriction("reviewer", id, "Decision reviewed");
  expect(() => send(u)).not.toThrow();
  expect(
    db()
      .prepare("SELECT count(*) AS n FROM community_audit WHERE target=?")
      .get(id)?.n,
  ).toBe(2);
});
it("makes retried room messages idempotent and uses the sender index", () => {
  clear();
  const u = player(),
    r = createRoom(u, "Retry " + randomUUID().slice(0, 5)),
    id = randomUUID();
  postRoomMessage(u, r.id, "A single message", id);
  postRoomMessage(u, r.id, "A single message", id);
  expect(
    db()
      .prepare(
        "SELECT count(*) AS n FROM player_chat_room_messages WHERE user=?",
      )
      .get(u.id)?.n,
  ).toBe(1);
  const plan = db()
    .prepare(
      "EXPLAIN QUERY PLAN SELECT created FROM player_chat_room_messages WHERE user=? ORDER BY id DESC LIMIT 5",
    )
    .all(u.id);
  expect(JSON.stringify(plan)).toContain("player_chat_room_user");
});
it("never accepts stable account IDs as bearer credentials, isolates logout and hashes session tokens", () => {
  clear();
  const u = player();
  const token = issueSession(u.id);
  const request = (value: string) =>
    new Request("http://localhost/api/player-chat", {
      headers: { cookie: `other=value; player-chat-id=${value}` },
    });
  expect(authenticatedPlayer(request(u.id))).toBeUndefined();
  expect(authenticatedPlayer(request(token))?.id).toBe(u.id);
  expect(
    db()
      .prepare("SELECT 1 FROM community_sessions WHERE token_hash=?")
      .get(token),
  ).toBeUndefined();
  revokeSession(request(token));
  expect(authenticatedPlayer(request(token))).toBeUndefined();
  expect(session("").id).not.toBe(u.id);
  expect(migrateGuest(request(u.id))).toBeUndefined();
  expect(migrateGuest(request(u.id))).toBeUndefined();
});

it("uses one flood budget across main chat and rooms", () => {
  clear();
  const u = player(),
    r = createRoom(u, "Budget " + randomUUID().slice(0, 5));
  for (let i = 0; i < 5; i++) send(u, i % 2 ? r.id : "");
  expect(() => send(u, r.id)).toThrow("too quickly");
});

it("batch broadcast authorization matches the central per-account policy for every scope", async () => {
  clear();
  const { blockedCommunityRecipients } =
    await import("@/lib/player-chat/policy");
  const a = player(),
    b = player(),
    c = player(),
    room = createRoom(a, "Fanout " + randomUUID().slice(0, 5));
  issueRestriction("reviewer", {
    kind: "ban",
    scope: "main",
    target: a.id,
    reason: "Main review",
    minutes: 15,
  });
  issueRestriction("reviewer", {
    kind: "ban",
    scope: "rooms",
    rooms: [room.id],
    target: b.id,
    reason: "Room review",
    minutes: 15,
  });
  moderate("ban", c.id, 15);
  for (const scope of ["", room.id, "unrelated"]) {
    const denied = blockedCommunityRecipients([a.id, b.id, c.id], scope);
    for (const user of [a, b, c]) {
      let allowed = true;
      try {
        assertCommunityAction(user, "access", scope);
      } catch {
        allowed = false;
      }
      expect(denied.has(user.id)).toBe(!allowed);
    }
  }
});
