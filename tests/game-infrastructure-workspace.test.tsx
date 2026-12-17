// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import GameInfrastructureWorkspace from "@/components/player/game-infrastructure-workspace";

afterEach(() => vi.unstubAllGlobals());

it("connects without retaining the password, confirms retries, and dispatches per-game repair", async () => {
  let connected = false;
  const requests: Record<string, unknown>[] = [];
  vi.stubGlobal(
    "confirm",
    vi.fn(() => true),
  );
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      requests.push(body);
      if (body.action === "game-infrastructure-connect") {
        connected = true;
        return Response.json({ connected: true });
      }
      if (body.action === "game-infrastructure-control")
        return Response.json({ accepted: true });
      return Response.json({
        stats: {
          service: "Carter Games Preloader",
          online: true,
          ready: false,
          state: "degraded",
          completed: 0,
          total: 1,
          failed: 1,
          updatedAt: null,
          startedAt: new Date().toISOString(),
          uptimeSeconds: 100,
          activeTransfers: 0,
          memoryBytes: 1024,
          cacheBytes: 0,
          cachedFiles: 0,
          diskFreeBytes: 1024,
          diskTotalBytes: 2048,
          games: [
            {
              slug: "pack-2048",
              title: "2048",
              source: "Imported",
              state: "failed",
            },
          ],
          sync: { enabled: true, state: "paused", lastSuccessAt: null },
        },
        control: connected
          ? {
              connected: true,
              expiresAt: Date.now() + 60_000,
              operation: {
                running: false,
                state: "success",
                label: "Verify / repair pack-2048",
              },
            }
          : null,
      });
    }),
  );

  render(<GameInfrastructureWorkspace moderatorKey="owner-key" />);
  const password = await screen.findByLabelText("Control-room password");
  fireEvent.change(password, { target: { value: "temporary-secret" } });
  fireEvent.click(screen.getByRole("button", { name: "Connect controls" }));
  expect(
    await screen.findByRole("button", { name: "Retry failed / missing games" }),
  ).toBeVisible();
  expect((password as HTMLInputElement).value).toBe("");
  expect(
    requests.find(
      (request) => request.action === "game-infrastructure-connect",
    ),
  ).toMatchObject({
    op: "admin",
    action: "game-infrastructure-connect",
    password: "temporary-secret",
  });
  expect(screen.getByText(/Verify \/ repair pack-2048/)).toBeVisible();

  fireEvent.click(
    screen.getByRole("button", { name: "Retry failed / missing games" }),
  );
  await waitFor(() =>
    expect(requests.at(-1)).toMatchObject({
      action: "game-infrastructure-control",
      control: "retry-all",
    }),
  );

  fireEvent.click(screen.getByRole("button", { name: "Inspect" }));
  fireEvent.click(
    screen.getByRole("button", { name: "Verify / repair this game" }),
  );
  await waitFor(() =>
    expect(requests.at(-1)).toMatchObject({
      action: "game-infrastructure-control",
      control: "repair",
      slug: "pack-2048",
    }),
  );
  expect(vi.mocked(window.confirm)).toHaveBeenCalledTimes(2);
});
