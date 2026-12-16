import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { expect, it, vi } from "vitest";
import CaseWorkspace from "@/components/player/case-workspace";
it("keeps filtered cases when a superseded initial response arrives late", async () => {
  let finish!: (value: Response) => void;
  const old = new Promise<Response>((resolve) => {
    finish = resolve;
  });
  const row = (title: string) => ({
    id: title,
    title,
    status: "open",
    priority: "normal",
    updated: 1,
  });
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockImplementationOnce(() => old)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ cases: [row("Filtered")], next: null }),
      }),
  );
  render(<CaseWorkspace moderatorKey="key" />);
  fireEvent.change(screen.getByLabelText("Case title prefix or exact ID"), {
    target: { value: "Filtered" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Search cases" }));
  await screen.findByRole("heading", { name: "Filtered" });
  await act(async () =>
    finish({
      ok: true,
      json: async () => ({ cases: [row("Stale")], next: null }),
    } as Response),
  );
  await waitFor(() =>
    expect(
      screen.queryByRole("heading", { name: "Stale" }),
    ).not.toBeInTheDocument(),
  );
});
it("clears old cases and ignores a pending search after a credential change", async () => {
  let finish!: (value: Response) => void;
  const oldSearch = new Promise<Response>((resolve) => {
    finish = resolve;
  });
  const row = (title: string) => ({
    id: title,
    title,
    status: "open",
    priority: "normal",
    updated: 1,
  });
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ cases: [row("Old case")], next: null }),
      })
      .mockImplementationOnce(() => oldSearch)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ cases: [], next: null }),
      }),
  );
  const { rerender } = render(<CaseWorkspace moderatorKey="old" />);
  await screen.findByRole("heading", { name: "Old case" });
  fireEvent.click(screen.getByRole("button", { name: "Search cases" }));
  rerender(<CaseWorkspace moderatorKey="new" />);
  await waitFor(() =>
    expect(
      screen.queryByRole("heading", { name: "Old case" }),
    ).not.toBeInTheDocument(),
  );
  expect(screen.getByRole("button", { name: "Search cases" })).toBeEnabled();
  await act(async () =>
    finish({
      ok: true,
      json: async () => ({ cases: [row("Stale case")], next: null }),
    } as Response),
  );
  expect(
    screen.queryByRole("heading", { name: "Stale case" }),
  ).not.toBeInTheDocument();
});
