// @vitest-environment node
import { beforeAll, afterEach, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { POST } from "@/app/api/player-chat/route";

const key = "a".repeat(64);
const origin = "https://example.test";
beforeAll(() => {
  vi.stubEnv("PLAYER_CHAT_DB", ":memory:");
  vi.stubEnv(
    "PLAYER_CHAT_ADMIN_HASH",
    createHash("sha256").update(key).digest("hex"),
  );
});
afterEach(() => vi.unstubAllGlobals());

async function request(admin = true) {
  return POST(
    new Request(origin + "/api/player-chat", {
      method: "POST",
      headers: {
        origin,
        "content-type": "application/json",
        "X-Player-Moderator-Key": admin ? key : "",
      },
      body: JSON.stringify({
        op: "admin",
        action: "game-infrastructure-status",
      }),
    }),
  );
}

it("requires a full administrator and only requests loopback loader stats", async () => {
  const fetcher = vi.fn(async () =>
    Response.json({
      service: "Carter Games Preloader",
      games: [
        { slug: "demo", title: "Demo", source: "Published", state: "ready" },
      ],
    }),
  );
  vi.stubGlobal("fetch", fetcher);
  expect((await request(false)).status).toBe(403);
  expect(fetcher).not.toHaveBeenCalled();
  const response = await request();
  expect(response.status).toBe(200);
  expect(fetcher).toHaveBeenCalledWith(
    "http://127.0.0.1:8082/stats",
    expect.objectContaining({
      redirect: "error",
      cache: "no-store",
    }),
  );
  expect((await response.json()).stats.games[0].slug).toBe("demo");
});

it("fails closed for unavailable or malformed loader responses", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ service: "wrong", games: [] })),
  );
  expect((await request()).status).toBe(502);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      throw new Error("offline");
    }),
  );
  expect((await request()).status).toBe(503);
});
