import { afterEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import AdminPlayerRestrictions from "@/components/player/admin-player-restrictions";

afterEach(() => vi.unstubAllGlobals());

it("loads authorized, paginated restriction history without rendering reason markup", async () => {
  const requests: Record<string, unknown>[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      requests.push(body);
      const first = !body.value || !("before" in (body.value as object));
      return Response.json({
        restrictions: [
          {
            id: first ? "r-1" : "r-2",
            kind: "mute",
            scope: "platform",
            rooms: "[]",
            reason: first ? "Review <img src=x>" : "Older review",
            actor: "moderator-id",
            created: 1_700_000_000_000 - (first ? 0 : 1_000),
            expires: null,
            revoked: null,
            revoker: null,
            revocationReason: null,
            authority: "platform",
          },
        ],
        next: first ? { created: 1_700_000_000_000, id: "r-1" } : null,
        asOf: 1_700_000_000_000,
      });
    }),
  );

  render(
    <AdminPlayerRestrictions
      target="stable-account-id"
      moderatorKey={"a".repeat(64)}
    />,
  );
  expect(await screen.findByText("Review <img src=x>")).toBeTruthy();
  expect(document.querySelector("img")).toBeNull();
  expect(requests[0]).toMatchObject({
    action: "admin-player-restrictions",
    target: "stable-account-id",
  });

  fireEvent.click(
    screen.getByRole("button", { name: "Load older restrictions" }),
  );
  expect(await screen.findByText("Older review")).toBeTruthy();
  expect(requests).toHaveLength(2);
  expect(requests[1].value).toMatchObject({
    before: { created: 1_700_000_000_000, id: "r-1" },
  });
});

it("aborts a pending history read when the selected account panel closes", async () => {
  let signal: AbortSignal | undefined;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init?: RequestInit) => {
      signal = init?.signal as AbortSignal;
      return new Promise<Response>(() => {});
    }),
  );
  const view = render(
    <AdminPlayerRestrictions target="stable-account-id" moderatorKey="key" />,
  );
  await vi.waitFor(() => expect(signal).toBeDefined());
  view.unmount();
  expect(signal!.aborted).toBe(true);
});
