// @vitest-environment node
import { beforeAll, expect, it, vi } from "vitest";
import { createHash, randomUUID } from "node:crypto";
import { POST, GET } from "@/app/api/player-chat/route";
import { db, session } from "@/lib/player-chat/server";
import { createRoom } from "@/lib/player-chat/rooms";
import { issueSession } from "@/lib/player-chat/auth";
const origin = "https://example.test";
const admin = "a".repeat(64);
function request(body: unknown, cookie = "", key = "") {
  return new Request(origin + "/api/player-chat", {
    method: "POST",
    headers: {
      origin,
      "content-type": "application/json",
      cookie: cookie ? `player-chat-id=${cookie}` : "",
      "x-player-moderator-key": key,
    },
    body: JSON.stringify(body),
  });
}
beforeAll(() => {
  vi.stubEnv("PLAYER_CHAT_DB", ":memory:");
  vi.stubEnv(
    "PLAYER_CHAT_ADMIN_HASH",
    createHash("sha256").update(admin).digest("hex"),
  );
});
it("denies spoofed stable IDs and unauthorized moderation; enforces pauses through actual send endpoints", async () => {
  const user = session(""),
    token = issueSession(user.id),
    room = createRoom(user, "API Testing");
  expect(
    (
      await POST(
        request({ op: "send", text: "spoof", nonce: randomUUID() }, user.id),
      )
    ).status,
  ).toBe(403);
  expect(
    (
      await POST(
        request({ op: "admin", action: "restriction-issue", value: {} }, token),
      )
    ).status,
  ).toBe(403);
  const response = await POST(
    request(
      {
        op: "admin",
        action: "restriction-issue",
        value: {
          kind: "pause",
          scope: "platform",
          reason: "Testing API enforcement",
          minutes: 15,
        },
      },
      "",
      admin,
    ),
  );
  expect(response.status).toBe(200);
  for (const body of [{ op: "send" }, { op: "room-send", room: room.id }]) {
    const denied = await POST(
      request(
        { ...body, text: "A direct API request", nonce: randomUUID() },
        token,
      ),
    );
    expect(denied.status).toBe(400);
    expect((await denied.json()).error).toContain("paused");
  }
  const second = createRoom(user, "New API Room");
  expect(
    (
      await (
        await POST(
          request(
            {
              op: "room-send",
              room: second.id,
              text: "new room bypass",
              nonce: randomUUID(),
            },
            token,
          ),
        )
      ).json()
    ).error,
  ).toContain("paused");
  const active = db()
    .prepare("SELECT id FROM community_restrictions WHERE revoked IS NULL")
    .all();
  for (const r of active)
    await POST(
      request(
        {
          op: "admin",
          action: "restriction-revoke",
          target: r.id,
          value: "Testing completed",
        },
        "",
        admin,
      ),
    );
  const sent = await POST(
    request(
      {
        op: "room-send",
        room: room.id,
        text: "Allowed after review",
        nonce: randomUUID(),
      },
      token,
    ),
  );
  expect(sent.status).toBe(200);
});
it("rejects cross-origin changes and clears only the authenticated session on logout", async () => {
  const user = session(""),
    token = issueSession(user.id);
  const forged = new Request(origin + "/api/player-chat", {
    method: "POST",
    headers: { origin: "https://attacker.test" },
    body: JSON.stringify({ op: "logout" }),
  });
  expect((await POST(forged)).status).toBe(403);
  const loggedOut = await POST(request({ op: "logout" }, token));
  expect(loggedOut.status).toBe(200);
  expect(
    (
      await GET(
        new Request(origin + "/api/player-chat?rooms=1", {
          headers: { cookie: `player-chat-id=${token}` },
        }),
      )
    ).status,
  ).toBe(403);
});

it("keeps main-only access restrictions from blocking unrelated rooms", async () => {
  const user = session(""),
    token = issueSession(user.id),
    room = createRoom(user, "Scope API " + randomUUID().slice(0, 5));
  const issued = await POST(
    request(
      {
        op: "admin",
        action: "restriction-issue",
        value: {
          kind: "ban",
          scope: "main",
          target: user.id,
          reason: "Main chat review",
          minutes: 15,
        },
      },
      "",
      admin,
    ),
  );
  expect(issued.status).toBe(200);
  expect(
    (
      await GET(
        new Request(origin + "/api/player-chat?before=100", {
          headers: { cookie: `player-chat-id=${token}` },
        }),
      )
    ).status,
  ).toBe(403);
  expect(
    (
      await GET(
        new Request(origin + "/api/player-chat?room=" + room.id, {
          headers: { cookie: `player-chat-id=${token}` },
        }),
      )
    ).status,
  ).toBe(200);
  expect(
    (
      await POST(
        request(
          {
            op: "room-send",
            room: room.id,
            text: "Unrelated room access",
            nonce: randomUUID(),
          },
          token,
        ),
      )
    ).status,
  ).toBe(200);
});

it("protects private room HTTP and administrative inspection from ordinary and limited moderators", async () => {
  vi.stubEnv("COMMUNITY_PRIVATE_ROOMS", "1");
  const owner = session(""),
    outsider = session(""),
    ownerToken = issueSession(owner.id),
    token = issueSession(outsider.id);
  const privateName = "Private " + randomUUID().slice(0, 7),
    room = createRoom(owner, privateName, { visibility: "private" });
  const history = await GET(
    new Request(origin + "/api/player-chat?room=" + room.id, {
      headers: { cookie: `player-chat-id=${token}` },
    }),
  );
  expect(history.status).not.toBe(200);
  expect(
    (
      await POST(
        request(
          {
            op: "room-manage",
            room: room.id,
            action: "settings",
            settings: { reason: "unauthorized", description: "changed" },
          },
          token,
        ),
      )
    ).status,
  ).not.toBe(200);
  const registration = await POST(
    request(
      {
        op: "register",
        username: "Reviewer" + randomUUID().slice(0, 6),
        password: "Unit test only password",
      },
      token,
    ),
  );
  expect(registration.status).toBe(200);
  expect(
    (
      await POST(
        request(
          {
            op: "admin",
            action: "community-role",
            target: outsider.id,
            value: "community_moderator",
          },
          "",
          admin,
        ),
      )
    ).status,
  ).toBe(200);
  expect(
    (
      await POST(
        request(
          { op: "admin", action: "room-inspect", target: room.id },
          token,
        ),
      )
    ).status,
  ).toBe(403);
  const sent = await POST(
    request(
      {
        op: "room-send",
        room: room.id,
        text: "Preserved private evidence",
        nonce: randomUUID(),
      },
      ownerToken,
    ),
  );
  expect(sent.status).toBe(200);
  expect(
    (
      await POST(
        request(
          { op: "admin", action: "room-inspect", target: room.id },
          "",
          admin,
        ),
      )
    ).status,
  ).toBe(200);
  await POST(
    request(
      {
        op: "admin",
        action: "restriction-issue",
        value: {
          kind: "pause",
          scope: "rooms",
          rooms: [room.id],
          reason: privateName,
          minutes: 15,
        },
      },
      "",
      admin,
    ),
  );
  expect(
    (
      await POST(
        request(
          { op: "admin", action: "clear-room", target: room.id },
          "",
          admin,
        ),
      )
    ).status,
  ).toBe(200);
  const limited = await POST(request({ op: "admin" }, token));
  expect(limited.status).toBe(200);
  expect(JSON.stringify(await limited.json())).not.toContain(privateName);
  expect(
    db()
      .prepare(
        "SELECT count(*) AS n FROM player_chat_room_messages WHERE room=?",
      )
      .get(room.id)?.n,
  ).toBe(1);
  expect(
    db()
      .prepare(
        "SELECT count(*) AS n FROM community_audit WHERE action='room-inspected' AND target=?",
      )
      .get(room.id)?.n,
  ).toBeGreaterThan(0);
});

it("accepts bounded multibyte room rules and still rejects oversized request bodies", async () => {
  const owner = session(""),
    token = issueSession(owner.id),
    r = createRoom(owner, "Unicode " + randomUUID().slice(0, 6));
  const update = await POST(
    request(
      {
        op: "room-manage",
        room: r.id,
        action: "settings",
        settings: {
          rules: "规".repeat(1500),
          description: "Unicode rules",
          reason: "Verified UTF-8 payload",
        },
      },
      token,
    ),
  );
  expect(update.status).toBe(200);
  const oversized = new Request(origin + "/api/player-chat", {
    method: "POST",
    headers: { origin, "content-type": "application/json" },
    body: "x".repeat(8193),
  });
  expect((await POST(oversized)).status).toBe(413);
});

it("does not exchange a visible guest player ID for the victim's permissions", async () => {
  const victim = session(""),
    validToken = issueSession(victim.id),
    room = createRoom(victim, "Identity " + randomUUID().slice(0, 6));
  const forged = await POST(
    request({ op: "session", version: "1" }, victim.id),
  );
  expect(forged.status).toBe(200);
  const newCookie = forged.headers.get("set-cookie")?.split(";")[0] ?? "";
  const result = await GET(
    new Request(origin + "/api/player-chat?info=" + room.id, {
      headers: { cookie: newCookie },
    }),
  );
  expect(result.status).toBe(200);
  const body = await result.json();
  expect(body.info.permissions).not.toContain("settings");
  expect(body.info.room.memberRole).toBeNull();
  const original = await GET(
    new Request(origin + "/api/player-chat?info=" + room.id, {
      headers: { cookie: `player-chat-id=${validToken}` },
    }),
  );
  expect((await original.json()).info.permissions).toContain("settings");
});
