import { randomUUID } from "node:crypto";
// @vitest-environment node
import { beforeAll, expect, it, vi } from "vitest";
import { db, session } from "@/lib/player-chat/server";
import {
  createRoom,
  manageRoom,
  roomHistory,
  visibleRoomMessages,
  acceptInvite,
  createInvite,
  pinnedRoomMessage,
} from "@/lib/player-chat/rooms";
import { reconcileRoomMessages } from "@/lib/player-chat/message-reconciliation";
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
