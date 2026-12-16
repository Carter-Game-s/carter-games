// @vitest-environment node
import { beforeAll, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { db, session } from "@/lib/player-chat/server";
import { createRoom, roomHistory } from "@/lib/player-chat/rooms";
import { purgeChat } from "@/lib/player-chat/purge";
beforeAll(() => {
  vi.stubEnv("PLAYER_CHAT_DB", ":memory:");
  vi.stubEnv("COMMUNITY_PRIVATE_ROOMS", "1");
  db();
});
const reason = "Remove verified spam messages";
it("previews and hides selected room messages while preserving evidence and audit", () => {
  const user = session("");
  const room = createRoom(user, "Purge " + randomUUID().slice(0, 8), {
    visibility: "private",
  });
  const id = Number(
    db()
      .prepare(
        "INSERT INTO player_chat_room_messages(room,user,nonce,name,text,created) VALUES(?,?,?,?,?,?)",
      )
      .run(room.id, user.id, randomUUID(), user.name, "evidence", 100)
      .lastInsertRowid,
  );
  const selection = {
    scope: "room",
    room: room.id,
    user: user.id,
    from: 90,
    to: 110,
  };
  expect(() => purgeChat(selection, "moderator", false, false)).toThrow(
    "Private-room",
  );
  const preview = purgeChat(selection, "admin", true, false);
  expect(preview.count).toBe(1);
  expect(() =>
    purgeChat(
      { ...selection, snapshot: preview.snapshot, reason },
      "admin",
      true,
      true,
    ),
  ).toThrow("Confirm");
  expect(
    purgeChat(
      { ...selection, snapshot: preview.snapshot, reason, confirm: true },
      "admin",
      true,
      true,
    ).count,
  ).toBe(1);
  expect(roomHistory(user, room.id)).toHaveLength(0);
  expect(
    db()
      .prepare("SELECT text FROM player_chat_room_messages WHERE id=?")
      .get(id)?.text,
  ).toBe("evidence");
  const audit = db()
    .prepare(
      "SELECT actor,reason,result FROM community_audit WHERE action='chat-purge' AND target=?",
    )
    .get(room.id)!;
  expect(audit.actor).toBe("admin");
  expect(audit.reason).toBe(reason);
  expect(JSON.parse(String(audit.result)).count).toBe(1);
});
it("rejects stale previews and applies limits to the newest messages", () => {
  const user = session("");
  const insert = () =>
    db()
      .prepare(
        "INSERT INTO messages(user,nonce,name,text,created) VALUES(?,?,?,?,?)",
      )
      .run(user.id, randomUUID(), user.name, "test", Date.now());
  insert();
  const selection = { scope: "main", user: user.id, limit: 1 };
  const preview = purgeChat(selection, "admin", true, false);
  insert();
  expect(() =>
    purgeChat(
      { ...selection, snapshot: preview.snapshot, reason, confirm: true },
      "admin",
      true,
      true,
    ),
  ).toThrow("Preview again");
  const latest = purgeChat(selection, "admin", true, false);
  expect(
    purgeChat(
      { ...selection, snapshot: latest.snapshot, reason, confirm: true },
      "admin",
      true,
      true,
    ).count,
  ).toBe(1);
  expect(purgeChat(selection, "admin", true, false).count).toBe(1);
  expect(() => purgeChat({ scope: "rooms" }, "mod", false, false)).toThrow(
    "administrator",
  );
});

it("enforces HTTP moderator grants and private-room boundaries", async () => {
  const { createHash } = await import("node:crypto");
  const { POST } = await import("@/app/api/player-chat/route");
  const { registerAccount, moderate } =
    await import("@/lib/player-chat/server");
  const { issueSession } = await import("@/lib/player-chat/auth");
  const key = "a".repeat(64),
    origin = "https://example.test";
  vi.stubEnv(
    "PLAYER_CHAT_ADMIN_HASH",
    createHash("sha256").update(key).digest("hex"),
  );
  const mod = session(""),
    ordinary = session("");
  registerAccount(
    mod.id,
    "Mod" + randomUUID().slice(0, 8),
    "fixture password is long",
  );
  moderate("community-role", mod.id, "community_moderator");
  const modToken = issueSession(mod.id),
    playerToken = issueSession(ordinary.id);
  const privateRoom = createRoom(mod, "Private " + randomUUID().slice(0, 8), {
    visibility: "private",
  });
  const publicRoom = createRoom(mod, "Public " + randomUUID().slice(0, 8), {
    visibility: "public",
  });
  const call = (token: string, value: unknown, admin = false) =>
    POST(
      new Request(origin + "/api/player-chat", {
        method: "POST",
        headers: {
          origin,
          "content-type": "application/json",
          cookie: "player-chat-id=" + token,
          ...(admin ? { "X-Player-Moderator-Key": key } : {}),
        },
        body: JSON.stringify({ op: "admin", action: "purge-preview", value }),
      }),
    );
  expect((await call(playerToken, { scope: "main" })).status).toBe(403);
  expect((await call(modToken, { scope: "main" })).status).toBe(200);
  expect(
    (await call(modToken, { scope: "room", room: publicRoom.id })).status,
  ).toBe(200);
  expect(
    (await call(modToken, { scope: "room", room: privateRoom.id })).status,
  ).not.toBe(200);
  expect((await call(modToken, { scope: "rooms" })).status).not.toBe(200);
  expect((await call("", { scope: "rooms" }, true)).status).toBe(200);
  db()
    .prepare(
      "INSERT INTO community_moderator_grants(user,permission,allowed,actor,reason,updated) VALUES(?, 'messages.clear-public',0,'admin','test',?)",
    )
    .run(mod.id, Date.now());
  expect((await call(modToken, { scope: "main" })).status).toBe(403);
});
