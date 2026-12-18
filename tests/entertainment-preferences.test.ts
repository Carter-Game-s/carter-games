import { expect, it } from "vitest";
import { validEntertainmentPreferences } from "@/lib/media/preferences";

it("accepts bounded account-owned media preferences", () => {
  expect(
    validEntertainmentPreferences({
      watchlist: ["tmdb:movie:123", "the-general"],
      history: ["tmdb:tv:456"],
      watchedEpisodes: ["tmdb:tv:456:s1:e2"],
      progress: { "the-general": 140, "caminandes/1/2": 60 },
    }),
  ).toBe(true);
});

it("rejects unsafe IDs and unreasonable progress values", () => {
  expect(
    validEntertainmentPreferences({
      watchlist: ["../someone-elses-account"],
      history: [],
      watchedEpisodes: [],
      progress: {},
    }),
  ).toBe(false);
  expect(
    validEntertainmentPreferences({
      watchlist: [],
      history: [],
      watchedEpisodes: [],
      progress: { "the-general": -1 },
    }),
  ).toBe(false);
});
