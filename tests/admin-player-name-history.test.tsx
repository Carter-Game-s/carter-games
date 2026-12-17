import { afterEach, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import AdminPlayerNameHistory from "@/components/player/admin-player-name-history";

afterEach(() => vi.unstubAllGlobals());

it("loads the audited name-history endpoint and renders names as text", async () => {
  let requestBody: Record<string, unknown> | undefined;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init?: RequestInit) => {
      requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return Response.json({
        history: [
          {
            name: "Former <script>alert(1)</script>",
            changed: 1_700_000_000_000,
          },
        ],
      });
    }),
  );
  render(
    <AdminPlayerNameHistory
      target="stable-account-id"
      moderatorKey="admin-key"
    />,
  );
  expect(
    await screen.findByText("Former <script>alert(1)</script>"),
  ).toBeTruthy();
  expect(document.querySelector("script")).toBeNull();
  expect(requestBody).toMatchObject({
    op: "admin",
    action: "admin-player-name-history",
    target: "stable-account-id",
  });
});
