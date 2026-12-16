import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { expect, it, vi } from "vitest";
import ModeratorPermissionWorkspace from "@/components/player/moderator-permission-workspace";
it("keeps a filtered roster when the initial response arrives late", async () => {
  let finish!: (value: Response) => void;
  const initial = new Promise<Response>((resolve) => {
    finish = resolve;
  });
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockImplementationOnce(() => initial)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          moderators: [{ id: "2", name: "Filtered" }],
          next: null,
          ready: true,
        }),
      }),
  );
  render(<ModeratorPermissionWorkspace moderatorKey="key" />);
  fireEvent.change(screen.getByLabelText("Moderator name prefix or exact ID"), {
    target: { value: "Filtered" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Search moderators" }));
  await screen.findByText("Filtered");
  await act(async () =>
    finish({
      ok: true,
      json: async () => ({
        moderators: [{ id: "1", name: "Stale" }],
        next: null,
        ready: true,
      }),
    } as Response),
  );
  await waitFor(() =>
    expect(screen.queryByText("Stale")).not.toBeInTheDocument(),
  );
  expect(screen.getByText("Filtered")).toBeInTheDocument();
});
it("clears old roster and ignores stale searches when credentials change", async () => {
  let finish!: (value: Response) => void;
  const oldSearch = new Promise<Response>((resolve) => {
    finish = resolve;
  });
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          moderators: [{ id: "1", name: "Old staff" }],
          next: null,
          ready: true,
        }),
      })
      .mockImplementationOnce(() => oldSearch)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ moderators: [], next: null, ready: false }),
      }),
  );
  const { rerender } = render(
    <ModeratorPermissionWorkspace moderatorKey="old" />,
  );
  await screen.findByText("Old staff");
  fireEvent.click(screen.getByRole("button", { name: "Search moderators" }));
  rerender(<ModeratorPermissionWorkspace moderatorKey="new" />);
  await waitFor(() =>
    expect(screen.queryByText("Old staff")).not.toBeInTheDocument(),
  );
  expect(
    screen.getByRole("button", { name: "Search moderators" }),
  ).toBeEnabled();
  await act(async () =>
    finish({
      ok: true,
      json: async () => ({
        moderators: [{ id: "2", name: "Stale staff" }],
        next: null,
        ready: true,
      }),
    } as Response),
  );
  expect(screen.queryByText("Stale staff")).not.toBeInTheDocument();
});
