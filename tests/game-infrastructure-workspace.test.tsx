// @vitest-environment jsdom
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import GameInfrastructureWorkspace from "@/components/player/game-infrastructure-workspace";

const testGlobal = globalThis as typeof globalThis & {
  IS_REACT_ACT_ENVIRONMENT?: boolean;
};
const previousActEnvironment = testGlobal.IS_REACT_ACT_ENVIRONMENT;
beforeAll(() => {
  testGlobal.IS_REACT_ACT_ENVIRONMENT = true;
});
afterAll(() => {
  if (previousActEnvironment === undefined)
    delete testGlobal.IS_REACT_ACT_ENVIRONMENT;
  else testGlobal.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
});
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
          sync: {
            enabled: true,
            paused: true,
            state: "current",
            lastSuccessAt: null,
          },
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
    await screen.findByRole("button", { name: "Verify / retry all games" }),
  ).toBeVisible();
  expect(
    screen.getByRole("button", { name: "Resume catalog sync" }),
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
    screen.getByRole("button", { name: "Verify / retry all games" }),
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

it("pauses live status polling in hidden tabs and refreshes when visible again", async () => {
  const calls: Array<{ action: string }> = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { action: string };
      calls.push(body);
      return Response.json({
        stats: {
          service: "Carter Games Preloader",
          online: true,
          ready: false,
          state: "running",
          completed: 0,
          total: 0,
          failed: 0,
          updatedAt: null,
          startedAt: new Date().toISOString(),
          uptimeSeconds: 100,
          activeTransfers: 0,
          memoryBytes: 1024,
          cacheBytes: 0,
          cachedFiles: 0,
          diskFreeBytes: 1024,
          diskTotalBytes: 2048,
          games: [],
        },
        control: {
          connected: true,
          expiresAt: Date.now() + 60_000,
          operation: { running: true, state: "running", label: "Catalog sync" },
        },
      });
    }),
  );
  const interval = vi
    .spyOn(window, "setInterval")
    .mockReturnValue(123 as unknown as ReturnType<typeof window.setInterval>);
  const clearInterval = vi.spyOn(window, "clearInterval");
  const visibility = Object.getOwnPropertyDescriptor(
    document,
    "visibilityState",
  );
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    value: "hidden",
  });
  const view = render(<GameInfrastructureWorkspace moderatorKey="owner-key" />);
  try {
    await screen.findByText(/In progress.*Catalog sync/);
    expect(
      screen.getByText(
        "Catalog synchronization is not configured in the loader.",
      ),
    ).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "Sync published catalog" }),
    ).not.toBeInTheDocument();
    expect(interval).toHaveBeenCalledWith(expect.any(Function), 5000);
    await act(async () => interval.mock.calls[0][0]());
    expect(calls).toHaveLength(1);

    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      value: "visible",
    });
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
      await waitFor(() => expect(calls).toHaveLength(2));
    });
    expect(
      calls.every((call) => call.action === "game-infrastructure-status"),
    ).toBe(true);
  } finally {
    view.unmount();
    expect(clearInterval).toHaveBeenCalledWith(123);
    clearInterval.mockRestore();
    interval.mockRestore();
    if (visibility)
      Object.defineProperty(document, "visibilityState", visibility);
    else Reflect.deleteProperty(document, "visibilityState");
  }
});
