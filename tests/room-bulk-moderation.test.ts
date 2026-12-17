import { randomUUID } from "node:crypto";
// @vitest-environment node
import { beforeAll, expect, it, vi } from "vitest";
import { db, session } from "@/lib/player-chat/server";
import {
  createRoom,
  manageRoom,
  roomInfo,
  roomHistory,
  visibleRoomMessages,
  acceptInvite,
  createInvite,
  pinnedRoomMessage,
} from "@/lib/player-chat/rooms";
import { reconcileRoomMessages } from "@/lib/player-chat/message-reconciliation";
import { issueRestriction } from "@/lib/player-chat/policy";
import type { PlayerMessage } from "@/lib/player-chat/rules";
beforeAll(() => {
  vi.stubEnv("PLAYER_CHAT_DB", ":memory:");
  vi.stubEnv("COMMUNITY_PRIVATE_ROOMS", "1");
  db();
});
function fixture() {
  const owner = session(""),
    member = session(""),
    room = createRoom(owner, "Bulk " + owner.id.slice(0, 8), {
      visibility: "private",
    });
  const ids = Array.from({ length: 3 }, (_, i) =>
    Number(
      db()
        .prepare(
          "INSERT INTO player_chat_room_messages(room,user,name,text,created,nonce) VALUES(?,?,?,?,?,?)",
        )
        .run(
          room.id,
          owner.id,
          owner.name,
          "Actual fixture " + i,
          Date.now(),
          randomUUID(),
        ).lastInsertRowid,
    ),
  );
  return { owner, member, room, ids };
}
const reason = "Reviewed spam in this room";
it("atomically soft hides scoped messages, clears pins and preserves evidence/audit", () => {
  const { owner, room, ids } = fixture();
  manageRoom(owner, room.id, "pin", { message: ids[0], reason });
  manageRoom(owner, room.id, "delete-messages", {
    messages: ids.slice(0, 2),
    reason,
  });
  expect(roomHistory(owner, room.id).map((m) => m.id)).toEqual([ids[2]]);
  expect(pinnedRoomMessage(owner, room.id)).toBeNull();
  expect(
    db()
      .prepare("SELECT count(*) n FROM player_chat_room_messages WHERE room=?")
      .get(room.id)?.n,
  ).toBe(3);
  const audit = db()
    .prepare(
      "SELECT actor,reason,result FROM community_audit WHERE action='room-delete-messages' AND target=?",
    )
    .get(room.id)!;
  expect(audit.actor).toBe(owner.id);
  expect(audit.reason).toBe(reason);
  expect(JSON.parse(String(audit.result)).messages).toEqual(ids.slice(0, 2));
  expect(visibleRoomMessages(owner, room.id, ids.join(","))).toEqual([ids[2]]);
});
it("rejects mixed-room, missing, duplicate and oversized selections without partial writes", () => {
  const a = fixture(),
    b = fixture();
  for (const messages of [
    [a.ids[0], b.ids[0]],
    [a.ids[0], 999999],
    [a.ids[0], a.ids[0]],
    [],
    Array.from({ length: 51 }, (_, i) => i + 1),
    ["1"],
    [0],
  ]) {
    expect(() =>
      manageRoom(a.owner, a.room.id, "delete-messages", { messages, reason }),
    ).toThrow();
    expect(roomHistory(a.owner, a.room.id)).toHaveLength(3);
  }
});
it("enforces membership and delete grants for bulk requests and visibility reconciliation", () => {
  const { owner, member, room, ids } = fixture();
  expect(() => visibleRoomMessages(member, room.id, ids.join(","))).toThrow(
    "Membership",
  );
  acceptInvite(member, createInvite(owner, room.id, {}).token);
  expect(() =>
    manageRoom(member, room.id, "delete-messages", { messages: ids, reason }),
  ).toThrow("permission");
  expect(roomHistory(owner, room.id)).toHaveLength(3);
});
it("limits room moderator restriction durations and reserves permanent bans for owners/admins", () => {
  const { owner, member, room } = fixture();
  const target = session("");
  acceptInvite(member, createInvite(owner, room.id, {}).token);
  acceptInvite(target, createInvite(owner, room.id, {}).token);
  manageRoom(owner, room.id, "moderator", {
    target: member.id,
    reason,
  });
  expect(() =>
    manageRoom(member, room.id, "ban", {
      target: target.id,
      reason,
      minutes: 30,
    }),
  ).toThrow("supported room restriction duration");
  expect(() =>
    manageRoom(member, room.id, "ban", {
      target: target.id,
      reason,
      minutes: null,
    }),
  ).toThrow("Only the room owner");
  const before = Date.now();
  manageRoom(member, room.id, "mute", {
    target: target.id,
    reason,
    minutes: 60,
  });
  const restriction = db()
    .prepare(
      "SELECT expires FROM community_restrictions WHERE target=? AND kind='mute' ORDER BY created DESC LIMIT 1",
    )
    .get(target.id) as { expires: number };
  expect(restriction.expires).toBeGreaterThanOrEqual(before + 60 * 60_000);
  expect(restriction.expires).toBeLessThanOrEqual(Date.now() + 60 * 60_000);
  manageRoom(owner, room.id, "ban", {
    target: target.id,
    reason,
    minutes: null,
  });
  const permanent = db()
    .prepare(
      "SELECT expires FROM community_restrictions WHERE target=? AND kind='ban' ORDER BY created DESC LIMIT 1",
    )
    .get(target.id) as { expires: number | null };
  expect(permanent.expires).toBeNull();
});
it("lets a room moderator revoke their own mute without pause permission", () => {
  const { owner, member, room } = fixture();
  const target = session("");
  acceptInvite(member, createInvite(owner, room.id, {}).token);
  acceptInvite(target, createInvite(owner, room.id, {}).token);
  manageRoom(owner, room.id, "permission", {
    target: member.id,
    permission: "mute",
    allowed: true,
    reason,
  });
  manageRoom(owner, room.id, "permission", {
    target: member.id,
    permission: "history",
    allowed: true,
    reason,
  });
  manageRoom(member, room.id, "mute", {
    target: target.id,
    reason,
    minutes: 15,
  });
  const info = roomInfo(member, room.id);
  expect(info.permissions).toContain("mute");
  expect(info.permissions).not.toContain("pause");
  const mute = info.restrictions.find(
    (restriction) => restriction.kind === "mute",
  );
  if (!mute) throw new Error("Expected the room mute to be visible.");
  expect(mute.revocable).toBe(true);
  manageRoom(member, room.id, "revoke", {
    restriction: mute.id,
    reason: "Reviewed the room restriction",
  });
  expect(
    db()
      .prepare("SELECT revoked FROM community_restrictions WHERE id=?")
      .get(mute.id)?.revoked,
  ).toBeTypeOf("number");
});
it("does not offer room revocation for restriction kinds unsupported by room controls", () => {
  const { owner, room } = fixture();
  issueRestriction(owner.id, {
    kind: "guest",
    scope: "rooms",
    rooms: [room.id],
    reason,
    minutes: 15,
  });
  const guestRestriction = roomInfo(owner, room.id).restrictions.find(
    (restriction) => restriction.kind === "guest",
  );
  expect(guestRestriction?.revocable).toBe(false);
  expect(() =>
    manageRoom(owner, room.id, "revoke", {
      restriction: guestRestriction?.id,
      reason,
    }),
  ).toThrow("cannot be revoked from room controls");
});
it("restricts room pause durations and slow mode intervals to advertised choices", () => {
  const { owner, room } = fixture();
  expect(() =>
    manageRoom(owner, room.id, "pause", { reason, minutes: 30 }),
  ).toThrow("supported room control duration");
  expect(() =>
    manageRoom(owner, room.id, "slow", {
      reason,
      minutes: 15,
      seconds: 7,
    }),
  ).toThrow("supported room slow mode interval");
  manageRoom(owner, room.id, "slow", {
    reason,
    minutes: 60,
    seconds: 30,
  });
  const restriction = db()
    .prepare(
      "SELECT expires,seconds FROM community_restrictions WHERE kind='slow' AND rooms=? ORDER BY created DESC LIMIT 1",
    )
    .get(JSON.stringify([room.id])) as { expires: number; seconds: number };
  expect(restriction.seconds).toBe(30);
  expect(restriction.expires).toBeGreaterThan(Date.now());
});
it("bounds reconciliation input and does not expose IDs from other rooms", () => {
  const a = fixture(),
    b = fixture();
  expect(visibleRoomMessages(a.owner, a.room.id, b.ids.join(","))).toEqual([]);
  for (const input of [
    "-1",
    "1,,2",
    "x",
    "9007199254740992",
    Array(221).fill("1").join(","),
  ])
    expect(() => visibleRoomMessages(a.owner, a.room.id, input)).toThrow(
      "Invalid",
    );
});
it("reconciles missed deletion events while preserving new arrivals and ignoring stale HTTP resurrection", () => {
  const m = (id: number, text = "old") =>
    ({
      id,
      text,
      name: "Player",
      created: 1,
      announcement: 0,
    }) as PlayerMessage;
  const actual = reconcileRoomMessages(
    [m(1), m(2), m(4)],
    [m(2, "server"), m(3)],
    [1, 2],
    [2],
    new Set([3]),
  );
  expect(actual.map((m) => m.id)).toEqual([2, 4]);
  expect(actual[0].text).toBe("server");
});
