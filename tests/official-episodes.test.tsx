import { expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MediaLibrary } from "@/components/media/library";

it("shows four official viewing links and keeps episode links scoped to TV", () => {
  render(<MediaLibrary entries={[]} />);
  expect(
    screen.getByRole("heading", { name: "Official viewing links" }),
  ).toBeVisible();
  const links = screen
    .getAllByRole("link")
    .filter((link) =>
      link
        .getAttribute("href")
        ?.startsWith("https://southpark.cc.com/episodes/"),
    );
  expect(links).toHaveLength(4);
  for (const link of links)
    expect(link.getAttribute("href")).toMatch(
      /^https:\/\/southpark\.cc\.com\/episodes\//,
    );
  fireEvent.change(screen.getByLabelText("Type"), {
    target: { value: "movie" },
  });
  expect(
    screen.queryByRole("heading", { name: "Official viewing links" }),
  ).not.toBeInTheDocument();
});
