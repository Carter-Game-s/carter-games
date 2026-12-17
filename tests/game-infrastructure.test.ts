// @vitest-environment node
import { beforeAll, afterEach, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { POST } from "@/app/api/player-chat/route";
import {
  connectPreloaderAdmin,
  controlPreloader,
} from "@/lib/player-chat/game-infrastructure";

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

async function request(admin = true, action = "game-infrastructure-status") {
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
        action,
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

it("keeps preloader controls behind full administrator authorization", async () => {
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  expect((await request(false, "game-infrastructure-connect")).status).toBe(
    403,
  );
  expect((await request(false, "game-infrastructure-control")).status).toBe(
    403,
  );
  expect(fetcher).not.toHaveBeenCalled();
});

it("uses the fixed CSRF-protected control room and never returns its credential", async () => {
  const actor = "infrastructure-test-" + crypto.randomUUID();
  const requests: Array<{ input: URL | RequestInfo; init?: RequestInit }> = [];
  const fetcher = vi.fn(
    async (input: URL | RequestInfo, init?: RequestInit) => {
      requests.push({ input, init });
      const url = String(input);
      if (url.endsWith("/admin/login"))
        return Response.json(
          { ok: true },
          {
            headers: {
              "set-cookie": `carter_admin=${"b".repeat(64)}; HttpOnly; SameSite=Strict; Path=/admin; Max-Age=3600`,
            },
          },
        );
      if (url.endsWith("/admin/stats"))
        return Response.json({
          csrf: "csrf-token",
          stats: {},
          admin: { operation: null },
        });
      if (url.endsWith("/admin/repair")) return Response.json({ ok: true });
      throw new Error("Unexpected endpoint");
    },
  );
  vi.stubGlobal("fetch", fetcher);

  const connected = await connectPreloaderAdmin(
    actor,
    "do-not-return-this-password",
  );
  expect(connected.connected).toBe(true);
  expect(JSON.stringify(connected)).not.toContain(
    "do-not-return-this-password",
  );
  expect(await controlPreloader(actor, "repair", "pack-2048")).toEqual({
    accepted: true,
    action: "repair",
    slug: "pack-2048",
  });
  const repairCall = requests.find(({ input }) =>
    String(input).endsWith("/admin/repair"),
  );
  expect(repairCall?.init).toEqual(
    expect.objectContaining({
      method: "POST",
      redirect: "error",
      headers: expect.objectContaining({
        Origin: "http://127.0.0.1:8083",
        Cookie: `carter_admin=${"b".repeat(64)}`,
        "X-CSRF-Token": "csrf-token",
      }),
    }),
  );
  await expect(
    controlPreloader(actor, "arbitrary-shell", "pack-2048"),
  ).rejects.toThrow("Unsupported preloader control action");
});
