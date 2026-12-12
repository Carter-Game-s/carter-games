import { afterEach, expect, it, vi } from "vitest";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { GlobalChat } from "@/components/player/chat";
afterEach(() => vi.unstubAllGlobals());
it("removes a missed deletion after reconnect and does not resurrect an in-flight batch deletion", async () => {
  const stream = Object.assign(new EventTarget(), { close: vi.fn() });
  vi.stubGlobal(
    "EventSource",
    vi.fn(function () {
      return stream;
    }),
  );
  const message = (id: number) => ({
    id,
    name: "Player",
    text: "Recoverable room message " + id,
    created: 1700000000000,
    announcement: 0,
  });
  let phase = 0,
    release: (() => void) | undefined;
  const known: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.body) return Response.json({ name: "Test" });
      const params = new URL(url, "http://localhost").searchParams;
      if (params.has("rooms"))
        return Response.json({
          rooms: [{ id: "room", name: "Recovery", count: 1 }],
        });
      if (params.has("room")) {
        known.push(params.get("known") || "");
        const current = phase;
        if (current === 2)
          await new Promise<void>((resolve) => {
            release = resolve;
          });
        return Response.json({
          messages: current === 0 ? [message(1), message(2)] : [message(2)],
          visibleKnown: current === 0 ? [] : [2],
          permissions: ["delete-messages"],
        });
      }
      return Response.json({ messages: [] });
    }),
  );
  render(<GlobalChat />);
  fireEvent.click(screen.getByRole("button", { name: "Global Chat" }));
  await screen.findByText("Chatting as Test");
  await screen.findByRole("option", { name: "Recovery (1)" });
  fireEvent.change(screen.getByLabelText("Chat room", { exact: true }), {
    target: { value: "room" },
  });
  await screen.findByText("Recoverable room message 1");
  phase = 1;
  act(() =>
    stream.dispatchEvent(
      new MessageEvent("snapshot", {
        data: JSON.stringify({
          name: "Test",
          room: {},
          messages: [],
          online: 1,
          connection: "reconnected",
        }),
      }),
    ),
  );
  await waitFor(() =>
    expect(screen.queryByText("Recoverable room message 1")).toBeNull(),
  );
  expect(known).toContain("1,2");
  expect(screen.getByText("Recoverable room message 2")).toBeVisible();
  phase = 2;
  act(() =>
    stream.dispatchEvent(
      new MessageEvent("room-updated", { data: JSON.stringify("room") }),
    ),
  );
  await waitFor(() => expect(release).toBeTypeOf("function"));
  act(() =>
    stream.dispatchEvent(
      new MessageEvent("room-messages-deleted", {
        data: JSON.stringify({ room: "room", messages: [2] }),
      }),
    ),
  );
  await waitFor(() =>
    expect(screen.queryByText("Recoverable room message 2")).toBeNull(),
  );
  await act(async () => release!());
  expect(screen.queryByText("Recoverable room message 2")).toBeNull();
  expect(vi.mocked(EventSource)).toHaveBeenCalledTimes(1);
});
