import { afterEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import WarningHistory from "@/components/player/warning-history";
afterEach(() => vi.unstubAllGlobals());
it("loads staff evidence only after explicit review and aborts an in-flight older page when closed", async () => {
  let secondSignal: AbortSignal | undefined;
  const fetcher = vi.fn(async (_url: string, options: RequestInit) => {
    const body = JSON.parse(String(options.body));
    if (body.value.before) {
      secondSignal = options.signal as AbortSignal;
      return new Promise<Response>(() => {});
    }
    return Response.json({
      warnings: [
        {
          id: 18,
          reason: "Original notice <img src=x>",
          created: 1700000000000,
          cleared: null,
          current: 1,
          imported: 0,
          issuer: "administrator",
          clearedBy: null,
        },
      ],
      next: 18,
    });
  });
  vi.stubGlobal("fetch", fetcher);
  const view = render(
    <WarningHistory target="fixture-account" moderatorKey={"a".repeat(64)} />,
  );
  expect(fetcher).not.toHaveBeenCalled();
  fireEvent.click(
    screen.getByRole("button", { name: "Review warning history" }),
  );
  await screen.findByText("Original notice <img src=x>");
  expect(document.querySelector("img")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Older warnings" }));
  await waitFor(() => expect(secondSignal).toBeDefined());
  view.unmount();
  expect(secondSignal!.aborted).toBe(true);
});
