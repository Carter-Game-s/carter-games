// @vitest-environment node
import { beforeAll, beforeEach, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { db } from "@/lib/player-chat/server";
import {
  approvedImportedTitles,
  countImportedTitles,
  pendingImportIds,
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

it("filters pending titles and selects all matching IDs across pages without selecting rejected titles", () => {
  const titles = Array.from({ length: 125 }, (_, i) => makeTitle(810000 + i, "movie", "Batch " + i));
  queueImportedTitles([...titles, makeTitle(820000, "tv", "Other")]);
  reviewImportedTitles(["tmdb:movie:810000"], "rejected", "moderator");
  expect(countImportedTitles("pending", "Batch")).toBe(124);
  const ids = pendingImportIds("Batch");
  expect(ids).toHaveLength(124);
  expect(ids).not.toContain("tmdb:movie:810000");
  expect(reviewImportedTitles(ids, "approved", "moderator").changed).toBe(124);
  expect(countImportedTitles("pending")).toBe(1);
});

it("searches unimported TMDB titles as an admin and queues a server-verified title", async () => {
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => {
    const url = new URL(input.toString());
    const title = { id: 830001, media_type: "movie", title: "Manual Film", release_date: "2024-01-01" };
    if (url.pathname === "/3/search/multi") return Response.json({ results: [title, { id: 830002, media_type: "person", name: "Actor" }], page: 1, total_pages: 1 });
    return Response.json({ ...title, genres: [{ id: 35 }] });
  }));
  const path = "/api/media/admin/imports?action=search&q=Manual";
  expect((await adminGet(request(path, "GET", undefined, false))).status).toBe(403);
  const search = await adminGet(request(path));
  expect((await search.json()).results).toMatchObject([{ id: 830001, importStatus: null }]);
  const added = await adminPost(request("/api/media/admin/imports", "POST", { action: "import-title", kind: "movie", id: 830001 }));
  expect(added.status).toBe(200);
  expect(await added.json()).toMatchObject({ queued: 1, importStatus: "pending" });
  const selected = await adminGet(request("/api/media/admin/imports?action=select-all&q=Manual"));
  expect(await selected.json()).toMatchObject({ ids: ["tmdb:movie:830001"] });
});
