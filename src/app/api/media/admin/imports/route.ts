import { NextResponse } from "next/server";
import { db, isAdmin } from "@/lib/player-chat/server";
import { authenticatedPlayer } from "@/lib/player-chat/auth";
import { allowRequest, sameOrigin } from "@/lib/proxy/security";
import {
  findOriginalSouthPark,
  getPopularMovieCandidates,
  getPopularCandidates,
  tmdbConfigured,
  searchTitles,
  getImportCandidate,
} from "@/lib/media/tmdb";
import {
  listImportedTitles,
  countImportedTitles,
  pendingImportIds,
  importedTitleStatus,
  MAX_IMPORT_REVIEW,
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

export async function GET(request: Request) {
  if (!isAdmin(request))
    return response({ error: "Administrator authorization required." }, 403);
  const params = new URL(request.url).searchParams;
  const query = (params.get("q") ?? "").trim().slice(0, 100);
  if (params.get("action") === "search") {
    if (query.length < 2) return response({ results: [], page: 1, totalPages: 1 });
    const kind = params.get("kind") ?? "all";
    if (!["all", "movie", "tv"].includes(kind)) return response({ error: "Invalid media type." }, 400);
    if (!tmdbConfigured()) return response({ error: "Configure the server-side TMDB token first." }, 503);
    if (!allowRequest(`entertainment-search:${authenticatedPlayer(request)?.id ?? "key-administrator"}`, 60))
      return response({ error: "Search is rate limited. Try again shortly." }, 429);
    try {
      const result = await searchTitles(query, Number(params.get("page") ?? 1), kind);
      return response({ ...result, results: result.results.map((item) => ({ ...item, importStatus: importedTitleStatus(item.kind, item.id) })) });
    } catch {
      return response({ error: "TMDB search failed. Try again." }, 502);
    }
  }
  if (params.get("action") === "select-all") {
    const ids = pendingImportIds(query);
    if (ids.length > MAX_IMPORT_REVIEW) return response({ error: "Too many pending titles. Narrow your search first." }, 409);
    return response({ ids });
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
  const requestedPage = Number(new URL(request.url).searchParams.get("page") ?? "1");
  const page = Number.isFinite(requestedPage) ? Math.max(1, Math.min(1000, Math.floor(requestedPage))) : 1;
  const rows = listImportedTitles(status, 61, (page - 1) * 60, query);
  return response({ titles: rows.slice(0, 60), page, hasMore: rows.length > 60, total: countImportedTitles(status, query) });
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
  if (raw.length > 150_000)
    return response({ error: "Request is too large." }, 413);
  let input: {
    action?: unknown;
    ids?: unknown;
    reason?: unknown;
    status?: unknown;
    kind?: unknown;
    id?: unknown;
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
    if (input.action === "import-title") {
      const { kind, id } = input;
      if ((kind !== "movie" && kind !== "tv") || typeof id !== "number" || !Number.isSafeInteger(id) || id < 1 || id > 9999999999)
        return response({ error: "Invalid TMDB title." }, 400);
      const existing = importedTitleStatus(kind, id);
      if (existing) return response({ queued: 0, importStatus: existing });
      if (!tmdbConfigured()) return response({ error: "Configure the server-side TMDB token first." }, 503);
      const candidate = await getImportCandidate(kind, id);
      if (!candidate) return response({ error: "Title is unavailable under catalog settings." }, 404);
      const result = queueImportedTitles([candidate]);
      database.prepare("INSERT INTO community_audit(actor,action,target,reason,created,result) VALUES(?,?,?,?,?,?)")
        .run(actor, "entertainment-title-imported", `tmdb:${kind}:${id}`, "Manual TMDB metadata import", Date.now(), JSON.stringify(result));
      return response({ ...result, importStatus: importedTitleStatus(kind, id) });
    }
    if (
      input.action === "fetch-popular" ||
      input.action === "fetch-popular-all" ||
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
          : input.action === "fetch-popular-all"
            ? (await Promise.all([
                getPopularCandidates("movie", 200),
                getPopularCandidates("tv", 200),
              ])).flat()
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
          input.action !== "fetch-south-park"
            ? "entertainment-popular-imported"
            : "entertainment-south-park-imported",
          "entertainment-imports",
          input.action !== "fetch-south-park"
            ? "Fetched TMDB popular movie and/or TV metadata"
            : "Matched original South Park TV series by title and 1997 first-air year",
          now,
          JSON.stringify(result),
        );
      return response({ ...result, titles });
    }

    if (input.action === "review") {
      if (
        !Array.isArray(input.ids) ||
        input.ids.length < 1 ||
        input.ids.length > MAX_IMPORT_REVIEW ||
        !input.ids.every(
          (id) =>
            typeof id === "string" && /^tmdb:(movie|tv):[1-9]\d{0,9}$/.test(id),
        ) ||
        (input.reason !== undefined &&
          (typeof input.reason !== "string" ||
            input.reason.trim().length > 300))
      )
        return response(
          { error: `Select up to ${MAX_IMPORT_REVIEW} valid titles to review.` },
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
          JSON.stringify({ ...result, ids: input.ids.slice(0, MAX_IMPORT_REVIEW) }),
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
