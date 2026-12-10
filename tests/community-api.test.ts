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
