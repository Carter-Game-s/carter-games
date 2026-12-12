// @vitest-environment node
import { beforeAll, expect, it, vi } from "vitest";
import { createHash, randomUUID } from "node:crypto";
import {
  db,
  session,
  registerAccount,
  moderate,
} from "@/lib/player-chat/server";
import { createRoom, manageRoom } from "@/lib/player-chat/rooms";
import { administrativeRoomMessages } from "@/lib/player-chat/admin-workspace";
import { issueSession } from "@/lib/player-chat/auth";
import { POST } from "@/app/api/player-chat/route";
const key = createHash("sha256").update(randomUUID()).digest("hex"),
  origin = "https://example.test";
const request = (authorized = true) =>
  new Request(origin + "/api/player-chat", {
    headers: { "X-Player-Moderator-Key": authorized ? key : "" },
  });
const reason = "Review documented room spam report";
beforeAll(() => {
  vi.stubEnv("PLAYER_CHAT_DB", ":memory:");
  vi.stubEnv("COMMUNITY_PRIVATE_ROOMS", "1");
  vi.stubEnv(
    "PLAYER_CHAT_ADMIN_HASH",
    createHash("sha256").update(key).digest("hex"),
  );
});
function fixture(count = 40) {
  const owner = session(""),
    room = createRoom(owner, "Review " + randomUUID().slice(0, 8), {
      visibility: "private",
    });
  const ids = Array.from({ length: count }, (_, i) =>
    Number(
      db()
        .prepare(
          "INSERT INTO player_chat_room_messages(room,user,name,text,created,nonce) VALUES(?,?,?,?,?,?)",
        )
        .run(
          room.id,
          owner.id,
          owner.name,
          "Retained original " + i,
          Date.now(),
          randomUUID(),
        ).lastInsertRowid,
    ),
  );
  return { owner, room, ids };
}
it("requires independent full-administrator authorization and a documented purpose", async () => {
  const { room } = fixture(1);
  expect(() =>
    administrativeRoomMessages(request(false), room.id, { reason }),
  ).toThrow("administrator");
  for (const value of [
    {},
    { reason: "short" },
    { reason: "x".repeat(501) },
    { reason, before: 0 },
  ])
    expect(() =>
      administrativeRoomMessages(request(), room.id, value),
    ).toThrow();
  const response = await POST(
    new Request(origin + "/api/player-chat", {
      method: "POST",
      headers: { origin, "content-type": "application/json" },
      body: JSON.stringify({
        op: "admin",
        action: "admin-room-messages",
        target: room.id,
        value: { reason },
        fullAdmin: true,
      }),
    }),
  );
  expect(response.status).toBe(403);
});
it("paginates private evidence including labeled soft-hidden rows without joining or exposing credentials", () => {
  const { owner, room, ids } = fixture();
  manageRoom(owner, room.id, "delete-messages", {
    messages: [ids.at(-1)!],
    reason,
  });
  const first = administrativeRoomMessages(request(), room.id, { reason });
  expect(first.messages).toHaveLength(35);
  expect(first.next).not.toBeNull();
  expect(first.messages[0].hiddenAt).toBeTypeOf("number");
  expect(first.messages[0].hiddenBy).toBe(owner.id);
  expect(first.messages[0].text).toBe("Retained original 39");
  const second = administrativeRoomMessages(request(), room.id, {
    reason,
    before: first.next,
  });
  expect(second.messages).toHaveLength(5);
  expect(second.next).toBeNull();
  expect(
    second.messages.some((m) => first.messages.some((n) => n.id === m.id)),
  ).toBe(false);
  expect(
    db()
      .prepare(
        "SELECT count(*) n FROM community_room_members WHERE room=? AND user='key-administrator'",
      )
      .get(room.id)?.n,
  ).toBe(0);
  expect(Object.keys(first.messages[0]).sort()).toEqual([
    "created",
    "hiddenAt",
    "hiddenBy",
    "id",
    "name",
    "text",
    "user",
  ]);
  const audit = db()
    .prepare(
      "SELECT actor,reason,result FROM community_audit WHERE action='admin-room-messages-view' AND target=? ORDER BY id DESC LIMIT 1",
    )
    .get(room.id)!;
  expect(audit.actor).toBe("key-administrator");
  expect(audit.reason).toBe(reason);
  expect(String(audit.result)).not.toContain("Retained original");
  expect(JSON.parse(String(audit.result)).count).toBe(5);
});
it("never crosses room boundaries and rejects deleted room inspection", () => {
  const a = fixture(2),
    b = fixture(2);
  const page = administrativeRoomMessages(request(), a.room.id, { reason });
  expect(page.messages.map((m) => m.id)).toEqual([...a.ids].reverse());
  expect(page.messages.some((m) => b.ids.includes(Number(m.id)))).toBe(false);
  manageRoom(a.owner, a.room.id, "delete", { reason });
  expect(() =>
    administrativeRoomMessages(request(), a.room.id, { reason }),
  ).toThrow("unavailable");
});

it("does not delegate private evidence to a saved community moderator or forged permission array", async () => {
  const { room } = fixture(1),
    moderator = session("");
  registerAccount(
    moderator.id,
    "Reviewer" + randomUUID().slice(0, 8),
    "Isolated fixture password 123",
  );
  moderate("community-role", moderator.id, "community_moderator");
  const response = await POST(
    new Request(origin + "/api/player-chat", {
      method: "POST",
      headers: {
        origin,
        "content-type": "application/json",
        cookie: "player-chat-id=" + issueSession(moderator.id),
      },
      body: JSON.stringify({
        op: "admin",
        action: "admin-room-messages",
        target: room.id,
        value: { reason },
        viewerRole: "admin",
        viewerPermissions: ["*"],
      }),
    }),
  );
  expect(response.status).toBe(403);
  expect(await response.text()).not.toContain("Retained original");
});
