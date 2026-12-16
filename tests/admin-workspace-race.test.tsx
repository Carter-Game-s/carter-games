import {
  render,
  screen,
  fireEvent,
  waitFor,
  act,
} from "@testing-library/react";
import { expect, it, vi } from "vitest";
import ModerationWorkspace from "@/components/player/moderation-workspace";
it("does not replace search results with a late initial response", async () => {
  let finish!: (value: Response) => void;
  const initial = new Promise<Response>((resolve) => {
    finish = resolve;
  });
  const row = (name: string) => ({
    cursor: 1,
    id: name,
    name,
    owner: "owner",
    ownerName: "owner",
    visibility: "public",
    description: "",
    category: "general",
    memberLimit: 50,
    archived: 0,
    members: 1,
    reports: 0,
  });
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockImplementationOnce(() => initial)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ rooms: [row("Filtered")], next: null }),
      }),
  );
  render(<ModerationWorkspace moderatorKey="key" mode="rooms" />);
  fireEvent.change(screen.getByLabelText("Room name prefix or exact ID"), {
    target: { value: "Filtered" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Search / refresh" }));
  await screen.findByRole("heading", { name: "Filtered" });
  await act(async () =>
    finish({
      ok: true,
      json: async () => ({ rooms: [row("Stale")], next: null }),
    } as Response),
  );
  await waitFor(() =>
    expect(
      screen.queryByRole("heading", { name: "Stale" }),
    ).not.toBeInTheDocument(),
  );
  expect(screen.getByRole("heading", { name: "Filtered" })).toBeInTheDocument();
});
it("ignores a late response from the previous workspace mode", async () => {
  let finish!: (value: Response) => void;
  const old = new Promise<Response>((resolve) => {
    finish = resolve;
  });
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockImplementationOnce(() => old)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          events: [
            {
              id: 2,
              actor: "actor",
              action: "current-action",
              target: "target",
              reason: "reason",
              created: 1,
              result: "{}",
            },
          ],
          next: null,
        }),
      }),
  );
  const { rerender } = render(
    <ModerationWorkspace moderatorKey="key" mode="rooms" />,
  );
  rerender(<ModerationWorkspace moderatorKey="key" mode="audit" />);
  await screen.findByText("current action");
  await act(async () =>
    finish({
      ok: true,
      json: async () => ({
        events: [
          {
            id: 1,
            actor: "actor",
            action: "stale-action",
            target: "target",
            reason: "reason",
            created: 1,
            result: "{}",
          },
        ],
        next: null,
      }),
    } as Response),
  );
  expect(screen.queryByText("stale action")).not.toBeInTheDocument();
  expect(screen.getByText("current action")).toBeInTheDocument();
});
it("ignores a late search after changing modes and re-enables controls", async () => {
  let finish!: (value: Response) => void;
  const delayed = new Promise<Response>((resolve) => {
    finish = resolve;
  });
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ rooms: [], next: null }),
      })
      .mockImplementationOnce(() => delayed)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ events: [], next: null }),
      }),
  );
  const { rerender } = render(
    <ModerationWorkspace moderatorKey="key" mode="rooms" />,
  );
  await screen.findByText("No rooms match these filters.");
  fireEvent.change(screen.getByLabelText("Room name prefix or exact ID"), {
    target: { value: "old" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Search / refresh" }));
  expect(
    screen.getByRole("button", { name: "Search / refresh" }),
  ).toBeDisabled();
  rerender(<ModerationWorkspace moderatorKey="key" mode="audit" />);
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: "Search / refresh" }),
    ).toBeEnabled(),
  );
  await act(async () =>
    finish({
      ok: true,
      json: async () => ({
        events: [
          {
            id: 1,
            actor: "a",
            action: "stale-search",
            target: "t",
            reason: "r",
            created: 1,
            result: "{}",
          },
        ],
        next: null,
      }),
    } as Response),
  );
  expect(screen.queryByText("stale search")).not.toBeInTheDocument();
});
