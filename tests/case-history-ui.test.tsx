import { expect, it, vi } from "vitest";
import {
  fireEvent,
  render,
  screen,
  within,
  waitFor,
} from "@testing-library/react";
import { CaseHistory } from "@/components/player/case-history";
it("replaces bounded pages, navigates newer/latest and clears evidence on an authorization failure", async () => {
  const row = (id: number) => ({
    id,
    actor: "Reviewer",
    text: "Note " + id,
    created: 1700000000000,
  });
  const request = vi.fn(async (before?: number) => {
    if (before === 50) return { items: [row(49)], next: null };
    return { items: [row(100), row(50)], next: 50 };
  });
  render(
    <CaseHistory
      kind="notes"
      initial={[row(100), row(50)]}
      next={50}
      request={request}
    />,
  );
  const panel = screen.getByRole("region", { name: "Case notes" });
  fireEvent.click(within(panel).getByRole("button", { name: "Older notes" }));
  await within(panel).findByText("Note 49");
  expect(request).toHaveBeenLastCalledWith(50);
  expect(within(panel).queryByText("Note 100")).toBeNull();
  expect(
    within(panel).getByRole("button", { name: "Older notes" }),
  ).toBeDisabled();
  fireEvent.click(within(panel).getByRole("button", { name: "Newer notes" }));
  await within(panel).findByText("Note 100");
  expect(request).toHaveBeenLastCalledWith(undefined);
  fireEvent.click(within(panel).getByRole("button", { name: "Older notes" }));
  await within(panel).findByText("Note 49");
  fireEvent.click(within(panel).getByRole("button", { name: "Latest notes" }));
  await within(panel).findByText("Note 100");
  request.mockRejectedValueOnce(new Error("Full administrator required."));
  fireEvent.click(within(panel).getByRole("button", { name: "Older notes" }));
  await waitFor(() =>
    expect(within(panel).getByRole("alert")).toHaveTextContent(
      "Full administrator required.",
    ),
  );
  expect(within(panel).queryByText("Note 100")).toBeNull();
  expect(within(panel).queryByText("Note 49")).toBeNull();
});
