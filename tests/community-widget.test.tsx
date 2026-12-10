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
it("switches rooms without creating another connection and shows global warnings in room view", async () => {
  const stream = Object.assign(new EventTarget(), { close: vi.fn() });
  const connections = vi.fn(function () {
    return stream;
  });
  vi.stubGlobal("EventSource", connections);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST")
        return Response.json({ name: "Player", registered: false });
      if (url.includes("rooms=1"))
        return Response.json({
          rooms: [{ id: "lounge", name: "Lounge", count: 0 }],
        });
      return Response.json({ messages: [] });
    }),
  );
  render(<GlobalChat />);
  fireEvent.click(
    screen.getByRole("button", { name: "Global Chat" }),
  );
  await screen.findByText("Chatting as Player");
  await waitFor(() =>
    expect(
      screen.getByRole("option", { name: "Lounge (0)" }),
    ).toBeInTheDocument(),
  );
  fireEvent.change(screen.getByLabelText("Chat room", { exact: true }), {
    target: { value: "lounge" },
  });
  act(() => {
    stream.dispatchEvent(
      new MessageEvent("warning", {
        data: JSON.stringify("Review the community rules"),
      }),
    );
    stream.dispatchEvent(
      new MessageEvent("room-message", {
        data: JSON.stringify({
          room: "lounge",
          message: {
            id: 5,
            name: "Other",
            text: "Live room message",
            created: Date.now(),
            announcement: 0,
          },
        }),
      }),
    );
  });
  expect(await screen.findByText("Review the community rules")).toBeVisible();
  expect(await screen.findByText("Live room message")).toBeVisible();
  expect(connections).toHaveBeenCalledTimes(1);
  act(() =>
    stream.dispatchEvent(
      new MessageEvent("community-policy", {
        data: JSON.stringify({
          asOf: Date.now(),
          restrictions: [
            {
              id: "pause",
              kind: "pause",
              scope: "platform",
              rooms: [],
              reason: "Safety check",
              created: Date.now(),
              expires: null,
              revoked: null,
            },
          ],
        }),
      }),
    ),
  );
  expect(await screen.findByText(/Safety check/)).toBeVisible();
  expect(
    screen.getByRole("button", { name: "Send" }),
  ).toBeDisabled();
});
