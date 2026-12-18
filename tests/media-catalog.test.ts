import { expect, it } from "vitest";
import { initialCatalog, validateCatalog } from "@/lib/media/catalog";

it("keeps The General's low-bandwidth stream as the default and higher quality selectable", () => {
  const entry = initialCatalog.find((item) => item.id === "the-general");
  expect(entry?.kind).toBe("movie");
  if (!entry || entry.kind !== "movie")
    throw new Error("The General is missing from the reviewed catalog");
  expect(entry.video.sources.map((source) => source.label)).toEqual([
    "240p · Faster start",
    "480p · Higher quality",
  ]);
  expect(entry.video.sources[0].url).toContain("240p.vp9.webm");
  expect(entry.video.sources[1].url).toContain("480p.vp9.webm");
  expect(validateCatalog(initialCatalog)).toBe(true);
});
