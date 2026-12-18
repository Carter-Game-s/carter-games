import { NextResponse } from "next/server";
import { allowRequest } from "@/lib/proxy/security";
import {
  getGenres,
  getSeasonDetails,
  getTitleDetails,
  tmdbConfigured,
} from "@/lib/media/tmdb";
import { getEntertainmentSettings } from "@/lib/media/settings";
import {
  discoverApprovedTitles,
  filterDetailToApprovedTitles,
  getApprovedHomeCollections,
  detailFromApprovedImport,
  getApprovedImportedTitle,
  searchApprovedTitles,
} from "@/lib/media/imports";

export const dynamic = "force-dynamic";
function clientKey(request: Request) {
  const forwarded = request.headers
    .get("x-forwarded-for")
    ?.split(",")[0]
    ?.trim();
  const address = request.headers.get("x-real-ip") || forwarded || "unknown";
  return address.slice(0, 80);
}
function errorResponse(error: unknown) {
  const upstream =
    error instanceof Error && /^TMDB_UPSTREAM_\d+$/.test(error.message);
  if (error instanceof Error && error.message === "TMDB_API_NOT_CONFIGURED")
    return NextResponse.json(
      { error: "Entertainment discovery is not configured yet." },
      { status: 503 },
    );
  if (error instanceof Error && error.name === "TimeoutError")
    return NextResponse.json(
      { error: "The metadata service took too long. Try again." },
      { status: 504 },
    );
  if (upstream)
    return NextResponse.json(
      { error: "The metadata provider is temporarily unavailable." },
      { status: 502 },
    );
  return NextResponse.json(
    { error: "Could not load entertainment metadata." },
    { status: 502 },
  );
}

export async function GET(request: Request) {
  const key = clientKey(request);
  if (!allowRequest(`media-api:${key}`, 90))
    return NextResponse.json(
      { error: "Please slow down and try again shortly." },
      { status: 429 },
    );
  if (!getEntertainmentSettings().enabled)
    return NextResponse.json(
      { error: "Entertainment is temporarily unavailable." },
      { status: 503 },
    );
  const params = new URL(request.url).searchParams;
  const action = params.get("action") ?? "home";
  try {
    let data: unknown;
    if (action === "home") data = getApprovedHomeCollections();
    else if (action === "search")
      data = searchApprovedTitles(
        params.get("q") ?? "",
        Number(params.get("page") ?? 1),
        params.get("kind") ?? "all",
      );
    else if (action === "discover") {
      const kind = params.get("kind") === "tv" ? "tv" : "movie";
      const rawGenre = Number(params.get("genre"));
      const rawYear = Number(params.get("year"));
      data = discoverApprovedTitles({
        kind,
        genre:
          Number.isInteger(rawGenre) && rawGenre > 0 ? rawGenre : undefined,
        year: Number.isInteger(rawYear) && rawYear > 0 ? rawYear : undefined,
        sort: params.get("sort") ?? undefined,
        page: Number(params.get("page") ?? 1),
      });
    } else if (action === "genres") {
      if (!tmdbConfigured())
        return NextResponse.json(
          { error: "TMDB metadata is not configured yet." },
          { status: 503 },
        );
      const kind = params.get("kind") === "tv" ? "tv" : "movie";
      data = await getGenres(kind);
    } else if (action === "details") {
      const kind = params.get("kind") === "tv" ? "tv" : "movie";
      const id = Number(params.get("id"));
      const approved = getApprovedImportedTitle(kind, id);
      if (!approved)
        return NextResponse.json(
          { error: "This title has not been approved for the public catalog." },
          { status: 404 },
        );
      if (!tmdbConfigured()) data = detailFromApprovedImport(approved);
      else data = filterDetailToApprovedTitles(await getTitleDetails(kind, id));
    } else if (action === "season") {
      const id = Number(params.get("id"));
      const season = Number(params.get("season"));
      if (
        !Number.isSafeInteger(id) ||
        id < 1 ||
        !Number.isInteger(season) ||
        season < 0 ||
        season > 100
      )
        return NextResponse.json(
          { error: "Invalid show or season." },
          { status: 400 },
        );
      if (!getApprovedImportedTitle("tv", id))
        return NextResponse.json(
          { error: "This show has not been approved for the public catalog." },
          { status: 404 },
        );
      if (!tmdbConfigured())
        return NextResponse.json(
          { error: "TMDB metadata is not configured yet." },
          { status: 503 },
        );
      data = await getSeasonDetails(id, season);
    } else
      return NextResponse.json(
        { error: "Unknown metadata action." },
        { status: 400 },
      );
    return NextResponse.json(data, {
      headers: {
        "Cache-Control": "public, s-maxage=900, stale-while-revalidate=3600",
        Vary: "Accept-Encoding",
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
