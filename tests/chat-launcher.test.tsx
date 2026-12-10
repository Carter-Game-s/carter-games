import { expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ChatLauncher } from "@/components/player/chat-launcher";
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
