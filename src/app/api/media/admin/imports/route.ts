import { NextResponse } from "next/server";
import { db, isAdmin } from "@/lib/player-chat/server";
import { authenticatedPlayer } from "@/lib/player-chat/auth";
import { allowRequest, sameOrigin } from "@/lib/proxy/security";
import {
  findOriginalSouthPark,
  getPopularMovieCandidates,
  searchTitles,
  tmdbConfigured,
} from "@/lib/media/tmdb";
import {
  listImportedTitles,
  excludeImportedTitles,
  queueImportedTitles,
  reviewImportedTitles,
  type ImportedTitle,
} from "@/lib/media/imports";

export const dynamic = "force-dynamic";

function response(data: unknown, status = 200) {
  return NextResponse.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}

function validSearch(query: unknown, kind: unknown, page: unknown) {
  return typeof query === "string" && query.trim().length >= 2 &&
    query.trim().length <= 100 && (kind === "movie" || kind === "tv") &&
    typeof page === "number" && Number.isInteger(page) && page >= 1 && page <= 500;
}

export async function GET(request: Request) {
  if (!isAdmin(request))
    return response({ error: "Administrator authorization required." }, 403);
  const params = new URL(request.url).searchParams;
  if (params.get("action") === "search") {
    const actor = authenticatedPlayer(request)?.id ?? "key-administrator";
    if (!allowRequest(`entertainment-search:${actor}`, 30))
      return response({ error: "Search is rate limited." }, 429);
    const query = (params.get("q") ?? "").trim();
    const kind = params.get("kind") ?? "movie";
    const page = Number(params.get("page") ?? "1");
    if (!validSearch(query, kind, page))
      return response({ error: "Enter a title and a valid search page." }, 400);
    if (!tmdbConfigured())
      return response({ error: "Configure the server-side TMDB token first." }, 503);
    try {
      const result = await searchTitles(query, page, kind);
      return response({ ...result, results: excludeImportedTitles(result.results) });
    } catch {
      return response({ error: "TMDB search failed. Try again." }, 502);
    }
  }
  const rawStatus = params.get("status") ?? "pending";
  if (
    !(["pending", "approved", "rejected", "all"] as const).includes(
      rawStatus as "pending" | "approved" | "rejected" | "all",
    )
  )
    return response({ error: "Invalid import status." }, 400);
  const status =
    rawStatus === "all" ? undefined : (rawStatus as ImportedTitle["status"]);
  return response({ titles: listImportedTitles(status, 200) });
}

export async function POST(request: Request) {
  if (!sameOrigin(request))
    return response({ error: "Same-origin request required." }, 403);
  if (!isAdmin(request))
    return response({ error: "Administrator authorization required." }, 403);
  const actor = authenticatedPlayer(request)?.id ?? "key-administrator";
  if (!allowRequest(`entertainment-import:${actor}`, 12))
    return response({ error: "Import actions are rate limited." }, 429);
  const raw = await request.text();
  if (raw.length > 10_000)
    return response({ error: "Request is too large." }, 413);
  let input: {
    action?: unknown;
    ids?: unknown;
    reason?: unknown;
    status?: unknown;
    query?: unknown;
    kind?: unknown;
    page?: unknown;
  };
  try {
    input = JSON.parse(raw) as typeof input;
  } catch {
    return response({ error: "Invalid request." }, 400);
  }
  if (!input || typeof input !== "object")
    return response({ error: "Invalid request." }, 400);
  const database = db();
  try {
    if (
      input.action === "fetch-popular" ||
      input.action === "fetch-south-park"
    ) {
      if (!tmdbConfigured())
        return response(
          { error: "Configure the server-side TMDB token first." },
          503,
        );
      const titles =
        input.action === "fetch-popular"
          ? await getPopularMovieCandidates(60)
          : [await findOriginalSouthPark()].filter((item) => item !== null);
      if (input.action === "fetch-south-park" && titles.length === 0)
        return response(
          {
            error:
              "TMDB did not return the original South Park series from 1997.",
          },
          404,
        );
      const result = queueImportedTitles(titles);
      const now = Date.now();
      database
        .prepare(
          "INSERT INTO community_audit(actor,action,target,reason,created,result) VALUES(?,?,?,?,?,?)",
        )
        .run(
          actor,
          input.action === "fetch-popular"
            ? "entertainment-popular-imported"
            : "entertainment-south-park-imported",
          "entertainment-imports",
          input.action === "fetch-popular"
            ? "Fetched TMDB popular movies"
            : "Matched original South Park TV series by title and 1997 first-air year",
          now,
          JSON.stringify(result),
        );
      return response({ ...result, titles });
    }

    if (input.action === "import-search") {
      const { query, kind, page, ids } = input;
      if (
        !validSearch(query, kind, page) ||
        !Array.isArray(ids) || ids.length < 1 || ids.length > 20 ||
        !ids.every((id) => typeof id === "string" && /^tmdb:(movie|tv):[1-9]\d{0,9}$/.test(id))
      )
        return response({ error: "Select up to 20 valid search results." }, 400);
      // Resolve the selected IDs against fresh server-side provider data.
      const found = await searchTitles(query as string, page as number, kind as string);
      const requested = new Set(ids as string[]);
      const matched = found.results.filter((item) =>
        requested.has(`tmdb:${item.kind}:${item.id}`),
      );
      if (new Set(matched.map((item) => `tmdb:${item.kind}:${item.id}`)).size !== requested.size)
        return response({ error: "Search results changed. Search again before importing." }, 409);
      const result = queueImportedTitles(excludeImportedTitles(matched));
      database.prepare(
        "INSERT INTO community_audit(actor,action,target,reason,created,result) VALUES(?,?,?,?,?,?)",
      ).run(actor, "entertainment-search-imported", "entertainment-imports",
        "Imported selected TMDB search results", Date.now(),
        JSON.stringify({ ...result, ids: [...requested] }));
      return response({ ...result, skipped: requested.size - result.queued });
    }

    if (input.action === "review") {
      if (
        !Array.isArray(input.ids) ||
        input.ids.length < 1 ||
        input.ids.length > 200 ||
        !input.ids.every(
          (id) =>
            typeof id === "string" && /^tmdb:(movie|tv):[1-9]\d{0,9}$/.test(id),
        ) ||
        (input.reason !== undefined &&
          (typeof input.reason !== "string" ||
            input.reason.trim().length > 300))
      )
        return response(
          { error: "Select up to 200 valid titles to review." },
          400,
        );
      const requestedStatus = input.status;
      if (requestedStatus !== "approved" && requestedStatus !== "rejected")
        return response({ error: "Choose approve or reject." }, 400);
      const reason =
        typeof input.reason === "string" && input.reason.trim().length >= 5
          ? input.reason.trim()
          : requestedStatus === "approved"
            ? "Moderator approved after poster and metadata review"
            : "Moderator rejected after poster and metadata review";
      const result = reviewImportedTitles(
        input.ids as string[],
        requestedStatus,
        actor,
      );
      const now = Date.now();
      database
        .prepare(
          "INSERT INTO community_audit(actor,action,target,reason,created,result) VALUES(?,?,?,?,?,?)",
        )
        .run(
          actor,
          `entertainment-import-${requestedStatus}`,
          "entertainment-imports",
          reason,
          now,
          JSON.stringify({ ...result, ids: input.ids.slice(0, 200) }),
        );
      return response({ ...result, status: requestedStatus });
    }
    return response({ error: "Unknown import action." }, 400);
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message === "TMDB_API_NOT_CONFIGURED")
      return response(
        { error: "Configure the server-side TMDB token first." },
        503,
      );
    if (message === "TimeoutError")
      return response(
        { error: "TMDB took too long to respond. Try again." },
        504,
      );
    return response(
      { error: "TMDB import failed. Check provider status and try again." },
      502,
    );
  }
}
