// @vitest-environment node
import { beforeAll, beforeEach, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { db } from "@/lib/player-chat/server";
import {
  approvedImportedTitles,
  countImportedTitles,
  listImportedTitles,
  reviewAllPendingTitles,
  getApprovedHomeCollections,
  isImportedTitleApproved,
  queueImportedTitles,
  reviewImportedTitles,
  searchApprovedTitles,
} from "@/lib/media/imports";
import type { TmdbTitle } from "@/lib/media/tmdb";
import {
  GET as adminGet,
  POST as adminPost,
} from "@/app/api/media/admin/imports/route";
import { GET as publicGet } from "@/app/api/media/route";

const adminKey = "a".repeat(64);
const makeTitle = (
  id: number,
  kind: "movie" | "tv" = "movie",
  title = "Film " + id,
): TmdbTitle => ({
  id,
  kind,
  title,
  description: "Overview " + id,
  released: kind === "tv" ? "1997-08-13" : "2024-01-02",
  poster: "/poster.jpg",
  backdrop: "/backdrop.jpg",
  rating: 7.5,
  genreIds: [35],
});

beforeAll(() => {
  vi.stubEnv("PLAYER_CHAT_DB", ":memory:");
  vi.stubEnv(
    "PLAYER_CHAT_ADMIN_HASH",
    createHash("sha256").update(adminKey).digest("hex"),
  );
  vi.stubEnv("TMDB_API_READ_ACCESS_TOKEN", "test-token");
  db();
});

beforeEach(() => {
  vi.stubEnv("TMDB_API_READ_ACCESS_TOKEN", "test-token");
  db().exec("DELETE FROM entertainment_imports; DELETE FROM community_audit;");
  vi.unstubAllGlobals();
});

function request(path: string, method = "GET", data?: unknown, admin = true) {
  return new Request("https://example.test" + path, {
    method,
    headers: {
      origin: "https://example.test",
      ...(method !== "GET" ? { "content-type": "application/json" } : {}),
      ...(admin ? { "x-player-moderator-key": adminKey } : {}),
    },
    ...(data === undefined ? {} : { body: JSON.stringify(data) }),
  });
}

it("deduplicates by media type and TMDB ID and does not requeue rejected titles", () => {
  const movie = makeTitle(700001);
  const tv = makeTitle(700001, "tv", "South Park");
  expect(queueImportedTitles([movie, tv])).toMatchObject({
    queued: 2,
    received: 2,
  });
  expect(queueImportedTitles([movie, tv]).queued).toBe(0);
  expect(
    db().prepare("SELECT count(*) AS n FROM entertainment_imports").get()?.n,
  ).toBe(2);
  expect(
    reviewImportedTitles(["tmdb:movie:" + movie.id], "rejected", "moderator")
      .changed,
  ).toBe(1);
  expect(queueImportedTitles([movie])).toMatchObject({ queued: 0, skipped: 1 });
  expect(isImportedTitleApproved("movie", movie.id)).toBe(false);
  expect(isImportedTitleApproved("tv", tv.id)).toBe(false);
});

it("publishes only approved titles to public catalog queries", () => {
  const pending = makeTitle(700002);
  const approved = makeTitle(700003, "tv", "South Park");
  queueImportedTitles([pending, approved]);
  reviewImportedTitles(["tmdb:tv:" + approved.id], "approved", "moderator");
  expect(approvedImportedTitles().map((item) => item.title)).toEqual([
    "South Park",
  ]);
  expect(getApprovedHomeCollections().shows.map((item) => item.id)).toEqual([
    approved.id,
  ]);
  expect(searchApprovedTitles("Film 700002").results).toHaveLength(0);
  expect(searchApprovedTitles("South Park").results).toHaveLength(1);
});

it("serves cached approved detail metadata when the TMDB token is unavailable", async () => {
  const southPark = makeTitle(700004, "tv", "South Park");
  queueImportedTitles([southPark]);
  reviewImportedTitles(["tmdb:tv:700004"], "approved", "moderator");
  vi.stubEnv("TMDB_API_READ_ACCESS_TOKEN", "");
  const response = await publicGet(
    new Request(
      "https://example.test/api/media?action=details&kind=tv&id=700004",
    ),
  );
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({
    id: 700004,
    name: "South Park",
    first_air_date: "1997-08-13",
    overview: "Overview 700004",
  });
});

it("requires administrator permission for queue reads and reviews", async () => {
  expect(
    (
      await adminGet(
        request("/api/media/admin/imports", "GET", undefined, false),
      )
    ).status,
  ).toBe(403);
  expect(
    (
      await adminPost(
        request(
          "/api/media/admin/imports",
          "POST",
          { action: "fetch-popular" },
          false,
        ),
      )
    ).status,
  ).toBe(403);
});

it("fetches three popular pages, preserves prior decisions, and matches only the 1997 TV series", async () => {
  const fetchMock = vi.fn(async (input: string | URL | Request) => {
    const url = new URL(input.toString());
    if (url.pathname === "/3/movie/popular") {
      const page = Number(url.searchParams.get("page"));
      return Response.json({
        page,
        results: Array.from({ length: 20 }, (_, index) => {
          const id = page * 1000 + index;
          return {
            id,
            media_type: "movie",
            title: "Popular " + id,
            release_date: "2020-01-01",
            poster_path: "/p.jpg",
            overview: "Details",
          };
        }),
      });
    }
    return Response.json({
      results: [
        {
          id: 700099,
          media_type: "movie",
          title: "South Park",
          release_date: "1997-01-01",
        },
        {
          id: 700100,
          name: "South Park: The Special",
          first_air_date: "1997-01-01",
        },
        { id: 700101, name: "South Park", first_air_date: "1998-01-01" },
        {
          id: 700102,
          name: "South Park",
          first_air_date: "1997-08-13",
          poster_path: "/sp.jpg",
          overview: "The original animated series.",
        },
      ],
    });
  });
  vi.stubGlobal("fetch", fetchMock);
  const popular = await adminPost(
    request("/api/media/admin/imports", "POST", { action: "fetch-popular" }),
  );
  expect(popular.status).toBe(200);
  expect((await popular.json()).queued).toBe(60);
  const southPark = await adminPost(
    request("/api/media/admin/imports", "POST", { action: "fetch-south-park" }),
  );
  expect(southPark.status).toBe(200);
  expect((await southPark.json()).titles[0]).toMatchObject({
    id: 700102,
    kind: "tv",
    title: "South Park",
    released: "1997-08-13",
  });
  const repeat = await adminPost(
    request("/api/media/admin/imports", "POST", { action: "fetch-popular" }),
  );
  expect((await repeat.json()).queued).toBe(0);
  expect(
    (await adminGet(request("/api/media/admin/imports?status=pending"))).status,
  ).toBe(200);
  expect(
    (await publicGet(new Request("https://example.test/api/media?action=home")))
      .status,
  ).toBe(200);
  const hidden = await publicGet(
    new Request(
      "https://example.test/api/media?action=details&kind=tv&id=700102",
    ),
  );
  expect(hidden.status).toBe(404);
  const approval = await adminPost(
    request("/api/media/admin/imports", "POST", {
      action: "review",
      ids: ["tmdb:movie:1000", "tmdb:tv:700102"],
      status: "approved",
    }),
  );
  expect(approval.status).toBe(200);
  expect((await approval.json()).changed).toBe(2);
  expect(
    (
      await publicGet(
        new Request("https://example.test/api/media?action=home"),
      ).then((response) => response.json())
    ).shows,
  ).toMatchObject([{ id: 700102, title: "South Park" }]);
  expect(
    (
      await publicGet(
        new Request(
          "https://example.test/api/media?action=details&kind=tv&id=700102",
        ),
      )
    ).status,
  ).toBe(200);
  const season = await publicGet(
    new Request(
      "https://example.test/api/media?action=season&id=700102&season=1",
    ),
  );
  expect(season.status).toBe(200);
});

it("searches the entire import queue and approves all matching pages only", () => {
  const movies = Array.from({ length: 125 }, (_, i) => makeTitle(800000 + i, "movie", "Match " + i));
  queueImportedTitles([...movies, makeTitle(900000, "tv", "Other series")]);
  reviewImportedTitles(["tmdb:movie:800000"], "rejected", "moderator");
  expect(countImportedTitles("pending", "match")).toBe(124);
  expect(listImportedTitles("pending", 60, 60, "Match")).toHaveLength(60);
  expect(reviewAllPendingTitles("Match", 125, "moderator")).toEqual({ changed: 0, conflict: true });
  expect(reviewAllPendingTitles("Match", 124, "moderator")).toEqual({ changed: 124, conflict: false });
  expect(countImportedTitles("approved", "Match")).toBe(124);
  expect(countImportedTitles("pending")).toBe(1);
  expect(countImportedTitles("rejected")).toBe(1);
});

it("searches upstream titles and imports an exact missing TMDB ID", async () => {
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => {
    const url = new URL(input.toString());
    if (url.pathname === "/3/search/movie") return Response.json({ results: [{ id: 800001, title: "Missing Film" }], page: 1, total_pages: 1 });
    if (url.pathname === "/3/movie/800001") return Response.json({ id: 800001, title: "Missing Film", genres: [{ id: 35 }] });
    return new Response(null, { status: 404 });
  }));
  const results = await adminGet(request("/api/media/admin/imports?action=search-tmdb&q=Missing&kind=movie"));
  expect(results.status).toBe(200);
  expect((await results.json()).results[0]).toMatchObject({ id: 800001, importStatus: null });
  const imported = await adminPost(request("/api/media/admin/imports", "POST", { action: "import-title", id: "tmdb:movie:800001" }));
  expect(imported.status).toBe(200);
  expect(await imported.json()).toMatchObject({ queued: 1, status: "pending" });
  expect(isImportedTitleApproved("movie", 800001)).toBe(false);
  const repeat = await adminPost(request("/api/media/admin/imports", "POST", { action: "import-title", id: "tmdb:movie:800001" }));
  expect(await repeat.json()).toMatchObject({ queued: 0, status: "pending" });
});
