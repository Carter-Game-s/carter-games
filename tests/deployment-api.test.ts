// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";
import { POST } from "@/app/api/admin/deployments/route";

const { admin, origin, connect, audit } = vi.hoisted(() => ({
  admin: vi.fn(),
  origin: vi.fn(),
  connect: vi.fn(),
  audit: vi.fn(),
}));

vi.mock("@/lib/player-chat/server", () => ({
  isAdmin: admin,
  db: vi.fn(() => ({ prepare: vi.fn(() => ({ run: audit })) })),
}));
vi.mock("@/lib/player-chat/auth", () => ({ authenticatedPlayer: vi.fn() }));
vi.mock("@/lib/proxy/security", () => ({
  allowRequest: vi.fn(() => true),
  sameOrigin: origin,
}));
vi.mock("node:net", () => ({ createConnection: connect }));

function request(body: unknown) {
  return new Request("https://play.thecarter.xyz/api/admin/deployments", {
    method: "POST",
    headers: {
      Origin: "https://play.thecarter.xyz",
      "Content-Type": "application/json",
      "X-Player-Moderator-Key": "test-key",
    },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  origin.mockReturnValue(true);
  admin.mockReturnValue(false);
});

it("rejects unauthenticated deployment status and control requests", async () => {
  const response = await POST(request({ action: "status" }));
  expect(response.status).toBe(403);
  expect(connect).not.toHaveBeenCalled();
});

it("rejects cross-origin deploy requests before invoking the worker", async () => {
  admin.mockReturnValue(true);
  origin.mockReturnValue(false);
  const response = await POST(request({ action: "deploy" }));
  expect(response.status).toBe(403);
  expect(connect).not.toHaveBeenCalled();
});

it("accepts only fixed worker operations and rejects arbitrary command input", async () => {
  admin.mockReturnValue(true);
  const response = await POST(
    request({ action: "execute", command: "rm -rf /" }),
  );
  expect(response.status).toBe(400);
  expect(connect).not.toHaveBeenCalled();
  expect(audit).not.toHaveBeenCalled();
});
