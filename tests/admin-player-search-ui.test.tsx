import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import ModerationPage from "@/app/settings/moderation/page";

afterEach(() => vi.unstubAllGlobals());

it("searches the full account directory from the player workspace and opens its profile", async () => {
  const requests: Array<{ body: Record<string, unknown>; headers: Headers }> =
    [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      requests.push({
        body,
        headers: new Headers(init?.headers),
      });
      if (body.action === "admin-player-search") {
        const pageTwo = Boolean(
          (body.value as { before?: unknown } | undefined)?.before,
        );
        return Response.json({
          players: [
            {
              id: "stable-account-id",
              name: "Older Account",
              username: "saved-login",
              role: "player",
              label: null,
              seen: Date.now() - 30 * 86_400_000,
              mute: 0,
              ban: 0,
              messages: 9,
              recentMessages: 2,
              reports: 1,
              roomMessages: 4,
            },
            ...(pageTwo
              ? [
                  {
                    id: "second-account-id",
                    name: "Second Account",
                    username: "second-login",
                    role: "player",
                    label: null,
                    seen: Date.now() - 31 * 86_400_000,
                    mute: 0,
                    ban: 0,
                    messages: 1,
                    recentMessages: 0,
                    reports: 0,
                    roomMessages: 0,
                  },
                ]
              : []),
          ],
          next: pageTwo ? null : { seen: 1, id: "stable-account-id" },
        });
      }
      return Response.json({
        asOf: Date.now(),
        online: 0,
        viewerRole: "admin",
        viewerPermissions: ["*"],
        totals: { openReports: 0, restrictedPlayers: 0 },
        community: {},
        publicRooms: [],
        restricted: [],
        messages: [],
        reports: [],
        notes: [],
        audit: [],
        playerStats: [],
        room: { locked: false, slow: 0, pinned: null },
        site: { notice: null, pauses: {} },
        players: [],
      });
    }),
  );

  render(<ModerationPage />);
  fireEvent.change(screen.getByLabelText("Moderator key"), {
    target: { value: "owner fixture key" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
  fireEvent.click(await screen.findByRole("button", { name: "Players" }));
  fireEvent.change(
    screen.getByLabelText("Display name, saved username or stable account ID"),
    { target: { value: "saved-login" } },
  );
  fireEvent.click(screen.getByRole("button", { name: "Search all accounts" }));
  fireEvent.click(
    await screen.findByRole("button", { name: "Load more accounts" }),
  );
  expect(await screen.findByText(/2 accounts loaded/)).toBeTruthy();
  fireEvent.click(await screen.findByRole("button", { name: /Older Account/ }));

  expect(
    screen.getByText("Retained global messages").previousElementSibling,
  ).toHaveTextContent("9");
  const search = requests.find(
    (request) => request.body.action === "admin-player-search",
  );
  expect(search?.body).toMatchObject({
    op: "admin",
    action: "admin-player-search",
    value: { query: "saved-login" },
  });
  expect(search?.headers.get("X-Player-Moderator-Key")).toBe(
    "owner fixture key",
  );
  expect(
    requests.filter((request) => request.body.action === "admin-player-search"),
  ).toHaveLength(2);
}, 10_000);

it("shows community moderator sections only when the account can inspect them", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      Response.json({
        asOf: Date.now(),
        online: 0,
        viewerRole: "community_moderator",
        viewerPermissions: ["dashboard", "users.note"],
        totals: { openReports: 0, restrictedPlayers: 0 },
        community: {},
        publicRooms: [],
        restricted: [],
        messages: [],
        reports: [],
        notes: [],
        audit: [],
        playerStats: [],
        room: { locked: false, slow: 0, pinned: null },
        site: { notice: null, pauses: {} },
        players: [],
      }),
    ),
  );
  render(<ModerationPage />);
  fireEvent.click(
    screen.getByRole("button", { name: "Continue as community moderator" }),
  );
  const nav = await screen.findByRole("navigation", {
    name: "Moderation sections",
  });
  expect(nav).toContainElement(screen.getByRole("button", { name: "Players" }));
  expect(await screen.findByRole("heading", { name: "Players" })).toBeVisible();
  for (const section of ["Messages", "Purge Chat", "Reports", "Emergency"])
    expect(screen.queryByRole("button", { name: section })).toBeNull();
});

it("appends older paginated reports without replacing the moderation overview", async () => {
  const firstReport = {
    id: 100,
    user: "player-a",
    message: 100,
    text: "First evidence",
    reason: "First report",
    created: Date.now(),
    resolved: 0,
    priority: 1,
  };
  const calls: Record<string, unknown>[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      calls.push(body);
      return Response.json(
        body.action === "admin-report-page"
          ? {
              reports: [
                {
                  ...firstReport,
                  id: 99,
                  message: 99,
                  reason: "Older report",
                  priority: 0,
                },
              ],
              next: null,
            }
          : {
              asOf: Date.now(),
              online: 0,
              viewerRole: "admin",
              viewerPermissions: ["*"],
              totals: { openReports: 1, restrictedPlayers: 0 },
              community: {},
              publicRooms: [],
              restricted: [],
              messages: [],
              reports: [firstReport],
              reportsNext: { resolved: 0, priority: 1, id: 100 },
              notes: [],
              audit: [],
              playerStats: [],
              room: { locked: false, slow: 0, pinned: null },
              site: { notice: null, pauses: {} },
              players: [],
            },
      );
    }),
  );
  render(<ModerationPage />);
  fireEvent.change(screen.getByLabelText("Moderator key"), {
    target: { value: "owner fixture key" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
  fireEvent.click(await screen.findByRole("button", { name: /Reports/ }));
  expect(await screen.findByText(/First report/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Load older reports" }));
  expect(await screen.findByText("Older report")).toBeInTheDocument();
  expect(screen.getByText(/First report/)).toBeInTheDocument();
  expect(calls.at(-1)).toMatchObject({
    op: "admin",
    action: "admin-report-page",
    value: { resolved: 0, priority: 1, id: 100 },
  });
  expect(screen.getByRole("button", { name: "Refresh" })).toBeInTheDocument();
});
