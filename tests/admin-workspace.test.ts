// @vitest-environment node
import { beforeAll, expect, it, vi } from "vitest";
import { createHash, randomUUID } from "node:crypto";
import { db, session } from "@/lib/player-chat/server";
import {
  createRoom,
  createInvite,
  acceptInvite,
  postRoomMessage,
} from "@/lib/player-chat/rooms";
import {
  administrativeRooms,
  administrativeAudit,
} from "@/lib/player-chat/admin-workspace";
import { POST } from "@/app/api/player-chat/route";
const key = "c".repeat(64),
  origin = "https://example.test";
const req = (admin = true) =>
  new Request(origin + "/api/player-chat", {
    headers: { "X-Player-Moderator-Key": admin ? key : "" },
  });
beforeAll(() => {
  vi.stubEnv("PLAYER_CHAT_DB", ":memory:");
  vi.stubEnv("COMMUNITY_PRIVATE_ROOMS", "1");
  vi.stubEnv(
    "PLAYER_CHAT_ADMIN_HASH",
    createHash("sha256").update(key).digest("hex"),
  );
});
async function request(
  action: string,
  target?: string,
  value?: unknown,
  admin = true,
) {
  return POST(
    new Request(origin + "/api/player-chat", {
      method: "POST",
      headers: {
        origin,
        "content-type": "application/json",
        "X-Player-Moderator-Key": admin ? key : "",
      },
      body: JSON.stringify({ op: "admin", action, target, value }),
    }),
  );
}
it("rejects unauthorized directory, audit and private inspector/actions on the server", async () => {
  expect(() => administrativeRooms(req(false), {})).toThrow("administrator");
  expect(() => administrativeAudit(req(false), {})).toThrow("administrator");
  for (const action of [
    "admin-rooms",
    "admin-audit",
    "admin-room-inspect",
    "admin-room-action",
  ])
    expect((await request(action, undefined, {}, false)).status).toBe(403);
});
it("paginates room directory with actual membership/report counts and visibility filters", () => {
  for (let i = 0; i < 34; i++)
    createRoom(session(""), "Directory " + randomUUID().slice(0, 8), {
      visibility: i % 2 ? "private" : "public",
    });
  const first = administrativeRooms(req(), {});
  expect(first.rooms).toHaveLength(30);
  expect(first.next).not.toBeNull();
  const second = administrativeRooms(req(), { before: first.next });
  expect(second.rooms).toHaveLength(4);
  expect(second.rooms.some((r) => first.rooms.some((f) => r.id === f.id))).toBe(
    false,
  );
  expect(
    administrativeRooms(req(), { visibility: "private" }).rooms,
  ).toHaveLength(17);
  expect(first.rooms[0].members).toBe(1);
  expect(first.rooms[0].reports).toBe(0);
  expect(() => administrativeRooms(req(), { before: 0 })).toThrow("cursor");
  expect(() => administrativeRooms(req(), { visibility: "invented" })).toThrow(
    "visibility",
  );
});
it("supports audited private inspection and scoped action without joining or exporting legacy overview", async () => {
  const owner = session(""),
    member = session("");
  const room = createRoom(owner, "Private " + randomUUID().slice(0, 8), {
    visibility: "private",
  });
  acceptInvite(
    member,
    createInvite(owner, room.id, { minutes: 15, uses: 1 }).token,
  );
  const response = await request("admin-room-inspect", room.id);
  expect(response.status).toBe(200);
  const body = await response.json();
  expect(body.info.room.id).toBe(room.id);
  expect(body.players).toBeUndefined();
  expect(body.info.members).toHaveLength(2);
  expect(
    db()
      .prepare(
        "SELECT 1 FROM community_room_members WHERE room=? AND user='key-administrator'",
      )
      .get(room.id),
  ).toBeUndefined();
  const action = await request("admin-room-action", room.id, {
    action: "pause",
    settings: {
      reason: "Human review requires pausing this specific room.",
      minutes: 15,
    },
  });
  expect(action.status).toBe(200);
  expect(() =>
    postRoomMessage(
      member,
      room.id,
      "This direct send should be paused",
      randomUUID(),
    ),
  ).toThrow("paused");
  const result = await action.json();
  const restriction = result.info.restrictions.find(
    (r: { kind: string }) => r.kind === "pause",
  );
  expect(restriction).toBeDefined();
  expect(
    (
      await request("admin-room-action", room.id, {
        action: "revoke",
        settings: {
          restriction: restriction.id,
          reason: "Review complete; restore only this room restriction.",
        },
      })
    ).status,
  ).toBe(200);
  postRoomMessage(
    member,
    room.id,
    "This scoped pause has been revoked",
    randomUUID(),
  );
});
it("provides bounded read-only audit pages with actor/action/target/reason/state and records access", () => {
  const first = administrativeAudit(req(), {});
  expect(first.events.length).toBeLessThanOrEqual(40);
  expect(first.events[0]).toHaveProperty("actor");
  expect(first.events[0]).toHaveProperty("result");
  const filtered = administrativeAudit(req(), { query: "room" });
  expect(
    filtered.events.every((e) => String(e.action).startsWith("room")),
  ).toBe(true);
  expect(
    db()
      .prepare("SELECT 1 FROM community_audit WHERE action='admin-audit-view'")
      .get(),
  ).toBeDefined();
});
it("searches literal wildcard and escape characters in audit actions", () => {
  const insert = db().prepare(
    "INSERT INTO community_audit(actor,action,target,reason,created,result) VALUES(?,?,?,?,?,?)",
  );
  insert.run(
    "fixture",
    "literal%action",
    "fixture",
    "fixture",
    Date.now(),
    "{}",
  );
  insert.run(
    "fixture",
    "literalXaction",
    "fixture",
    "fixture",
    Date.now(),
    "{}",
  );
  insert.run(
    "fixture",
    "literal_action",
    "fixture",
    "fixture",
    Date.now(),
    "{}",
  );
  insert.run(
    "fixture",
    "literal!action",
    "fixture",
    "fixture",
    Date.now(),
    "{}",
  );
  for (const suffix of ["%", "_", "!"]) {
    const result = administrativeAudit(req(), { query: "literal" + suffix });
    expect(result.events.map((event) => event.action)).toEqual([
      "literal" + suffix + "action",
    ]);
  }
});
it("searches room names with wildcard characters literally", () => {
  const owner = session("");
  const room = createRoom(owner, "Search fixture " + randomUUID().slice(0, 8), {
    visibility: "public",
  });
  db()
    .prepare("UPDATE player_chat_rooms SET name=? WHERE id=?")
    .run("Literal%Room", room.id);
  expect(
    administrativeRooms(req(), { query: "Literal%" }).rooms.map(
      (item) => item.id,
    ),
  ).toEqual([room.id]);
  expect(administrativeRooms(req(), { query: "Literal_" }).rooms).toHaveLength(
    0,
  );
});
