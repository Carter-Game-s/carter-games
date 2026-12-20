import { afterEach, expect, it, vi } from "vitest";
import {
  normalizeTitle,
  getPopularCandidates,
  searchTitles,
  getTitleDetails,
} from "@/lib/media/tmdb";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("normalizes TMDB records and rejects unsafe artwork paths", () => {
  expect(
    normalizeTitle({
      id: 17,
      media_type: "movie",
      title: "A Film",
      release_date: "2024-01-02",
      poster_path: "/poster.jpg",
      backdrop_path: "//evil.test/image.jpg",
      vote_average: 8.2,
      genre_ids: [1, "2"],
    }),
  ).toEqual({
    id: 17,
    kind: "movie",
    title: "A Film",
    description: "",
    released: "2024-01-02",
    poster: "https://image.tmdb.org/t/p/w500/poster.jpg",
    backdrop: null,
    rating: 8.2,
    genreIds: [1],
  });
  expect(normalizeTitle({ id: 0, name: "bad" })).toBeNull();
});

it("keeps TMDB credentials in the server authorization header", async () => {
  vi.stubEnv("TMDB_API_READ_ACCESS_TOKEN", "server-only-test-token");
  const fetchMock = vi.fn(
    async (_input: string | URL | Request, init?: RequestInit) => {
      expect(new Headers(init?.headers).get("authorization")).toBe(
        "Bearer server-only-test-token",
      );
      return new Response(
        JSON.stringify({
          results: [
            {
              id: 23,
              media_type: "tv",
              name: "Series",
              first_air_date: "2020-03-01",
            },
          ],
          page: 1,
          total_pages: 1,
        }),
        { status: 200 },
      );
    },
  );
  vi.stubGlobal("fetch", fetchMock);
  const result = await searchTitles("series", 1, "all");
  expect(result.results[0]).toMatchObject({
    id: 23,
    kind: "tv",
    title: "Series",
  });
  expect(JSON.stringify(result)).not.toContain("server-only-test-token");
});

it("maps upstream detail failures to a server-side error without exposing credentials", async () => {
  vi.stubEnv("TMDB_API_READ_ACCESS_TOKEN", "server-only-test-token");
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () => new Response("private upstream response", { status: 403 }),
    ),
  );
  await expect(getTitleDetails("movie", 5)).rejects.toThrow(
    "TMDB_UPSTREAM_403",
  );
});

it("fetches popular movies and TV separately, deduplicates and excludes adult entries", async () => {
  vi.stubEnv("TMDB_API_READ_ACCESS_TOKEN", "server-only-test-token");
  const fetchMock = vi.fn(async (input: string | URL | Request) => {
    const url = new URL(input.toString());
    const tv = url.pathname === "/3/tv/popular";
    const page = Number(url.searchParams.get("page"));
    return Response.json({ page, total_pages: 10, results: [
      { id: 10, ...(tv ? { name: "Series" } : { title: "Film" }) },
      { id: 100 + page, ...(tv ? { name: "Series " + page } : { title: "Film " + page }) },
      { id: 900 + page, adult: true, title: "Excluded" },
    ] });
  });
  vi.stubGlobal("fetch", fetchMock);
  const [movies, shows] = await Promise.all([
    getPopularCandidates("movie", 200),
    getPopularCandidates("tv", 200),
  ]);
  expect(fetchMock).toHaveBeenCalledTimes(20);
  expect(movies).toHaveLength(11);
  expect(shows).toHaveLength(11);
  expect(movies.every((item) => item.kind === "movie")).toBe(true);
  expect(shows.every((item) => item.kind === "tv")).toBe(true);
});
