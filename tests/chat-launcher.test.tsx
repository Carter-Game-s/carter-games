import { afterEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ChatLauncher } from "@/components/player/chat-launcher";
afterEach(() => {
  window.location.hash = "";
  widget.mockClear();
});
const widget = vi.hoisted(() => vi.fn());
vi.mock("@/components/player/chat", () => ({
  GlobalChat: ({ initialOpen }: { initialOpen: boolean }) => {
    widget(initialOpen);
    return <div>Connected widget</div>;
  },
}));
it("does not mount chat until requested and opens on the first click", async () => {
  render(<ChatLauncher />);
  expect(widget).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Global Chat" }));
  expect(await screen.findByText("Connected widget")).toBeVisible();
  expect(widget).toHaveBeenCalledWith(true);
});

it("opens an invitation from the fragment without putting its code in a request URL", async () => {
  window.location.hash = "roomInvite=" + "a".repeat(64);
  render(<ChatLauncher />);
  expect(await screen.findByText("Connected widget")).toBeVisible();
  expect(widget).toHaveBeenCalledWith(true);
});
