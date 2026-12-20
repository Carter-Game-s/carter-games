/** Server-only TMDB client. The read token is never serialized into responses. */
export type TmdbTitle = {
  id: number;
  kind: "movie" | "tv";
  title: string;
  description: string;
  released: string;
  poster: string | null;
  backdrop: string | null;
  rating: number | null;
  genreIds: number[];
};

type TmdbRecord = Record<string, unknown>;
const api = "https://api.themoviedb.org/3";
const image = "https://image.tmdb.org/t/p";
const token = () => process.env.TMDB_API_READ_ACCESS_TOKEN?.trim();
const requests = new Map<string, Promise<unknown>>();

function safePath(value: unknown) {
  return typeof value === "string" &&
    !value.startsWith("//") &&
    !value.includes("..") &&
    /^\/[A-Za-z0-9_./-]{1,250}$/.test(value)
    ? value
    : null;
}

export function normalizeTitle(value: unknown): TmdbTitle | null {
  if (!value || typeof value !== "object") return null;
  const row = value as TmdbRecord;
  if (row.adult === true || row.media_type === "person") return null;
  const id = Number(row.id);
  const kind = row.media_type === "tv" || row.name ? "tv" : "movie";
  const title = kind === "tv" ? row.name : row.title;
  if (!Number.isSafeInteger(id) || id < 1 || typeof title !== "string")
    return null;
  const release = kind === "tv" ? row.first_air_date : row.release_date;
  const rating = Number(row.vote_average);
  const genreIds = Array.isArray(row.genre_ids)
    ? row.genre_ids.filter(
        (item): item is number =>
          typeof item === "number" && Number.isInteger(item) && item > 0,
      )
    : [];
  const poster = safePath(row.poster_path);
  const backdrop = safePath(row.backdrop_path);
  return {
    id,
    kind,
    title: title.slice(0, 180),
    description:
      typeof row.overview === "string" ? row.overview.slice(0, 1600) : "",
    released: typeof release === "string" ? release.slice(0, 10) : "",
    poster: poster ? `${image}/w500${poster}` : null,
    backdrop: backdrop ? `${image}/w1280${backdrop}` : null,
    rating: Number.isFinite(rating) && rating > 0 ? rating : null,
    genreIds,
  };
}

async function tmdb<T>(
  path: string,
  params: Record<string, string> = {},
): Promise<T> {
  const accessToken = token();
  if (!accessToken) throw new Error("TMDB_API_NOT_CONFIGURED");
  const url = new URL(`${api}${path}`);
  for (const [key, value] of Object.entries(params))
    url.searchParams.set(key, value);
  const key = url.toString();
  const existing = requests.get(key);
  if (existing) return existing as Promise<T>;
  const pending = fetch(key, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/json",
    },
    signal: AbortSignal.timeout(7000),
    next: { revalidate: 900, tags: ["tmdb-metadata"] },
  })
    .then(async (response) => {
      if (!response.ok) throw new Error(`TMDB_UPSTREAM_${response.status}`);
      return response.json() as Promise<T>;
    })
    .finally(() => requests.delete(key));
  requests.set(key, pending);
  return pending;
}

type ListResponse = {
  results?: unknown[];
  total_pages?: number;
  page?: number;
};
async function titles(path: string, params: Record<string, string> = {}) {
  const result = await tmdb<ListResponse>(path, {
    language: "en-US",
    ...params,
  });
  return {
    results: (result.results ?? [])
      .map(normalizeTitle)
      .filter((item): item is TmdbTitle => !!item),
    page: Number(result.page) || 1,
    totalPages: Math.min(Number(result.total_pages) || 1, 500),
  };
}

export async function getHomeCollections() {
  const empty = { results: [] as TmdbTitle[], page: 1, totalPages: 1 };
  const fallback = <T>(request: Promise<T>): Promise<T | typeof empty> =>
    request.catch(() => empty);
  const [trending, movies, shows, upcoming, rated, newMovies, newShows] =
    await Promise.all([
      fallback(titles("/trending/all/week")),
      fallback(titles("/movie/popular")),
      fallback(titles("/tv/popular")),
      fallback(titles("/movie/upcoming")),
      fallback(titles("/movie/top_rated")),
      fallback(titles("/movie/now_playing")),
      fallback(titles("/tv/on_the_air")),
    ]);
  return {
    trending: trending.results,
    movies: movies.results,
    shows: shows.results,
    upcoming: upcoming.results,
    rated: rated.results,
    newReleases: [...newMovies.results, ...newShows.results],
  };
}

export async function getPopularMovieCandidates(limit = 60) {
  const safeLimit = Math.max(1, Math.min(60, Math.floor(limit)));
  const pageCount = Math.ceil(safeLimit / 20);
  const pages = await Promise.all(
    Array.from({ length: pageCount }, (_, index) =>
      titles("/movie/popular", { page: String(index + 1) }),
    ),
  );
  const seen = new Set<number>();
  return pages
    .flatMap((page) => page.results)
    .filter((title) => {
      if (title.kind !== "movie" || seen.has(title.id)) return false;
      seen.add(title.id);
      return true;
    })
    .slice(0, safeLimit);
}

/** Fetch a bounded, deduplicated set of popular metadata for either media type. */
export async function getPopularCandidates(kind: "movie" | "tv", limit = 200) {
  const safeLimit = Number.isFinite(limit)
    ? Math.max(1, Math.min(200, Math.floor(limit)))
    : 200;
  const pageCount = Math.ceil(safeLimit / 20);
  const seen = new Set<number>();
  const result: TmdbTitle[] = [];
  for (let start = 1; start <= pageCount; start += 5) {
    const pages = await Promise.all(
      Array.from({ length: Math.min(5, pageCount - start + 1) }, (_, offset) =>
        titles(`/${kind}/popular`, { page: String(start + offset) }),
      ),
    );
    for (const page of pages) {
      for (const title of page.results) {
        if (title.kind !== kind || seen.has(title.id)) continue;
        seen.add(title.id);
        result.push(title);
      }
    }
  }
  return result.slice(0, safeLimit);
}

export async function findOriginalSouthPark() {
  const result = await tmdb<ListResponse>("/search/tv", {
    query: "South Park",
    first_air_date_year: "1997",
    include_adult: "false",
    language: "en-US",
    page: "1",
  });
  const candidates = (result.results ?? [])
    .map(normalizeTitle)
    .filter((item): item is TmdbTitle => !!item && item.kind === "tv")
    .filter(
      (item) =>
        item.title.trim().toLocaleLowerCase("en-US") === "south park" &&
        item.released.slice(0, 4) === "1997",
    );
  return candidates[0] ?? null;
}

export async function searchTitles(query: string, page = 1, kind = "all") {
  const normalized = query.trim().slice(0, 100);
  if (!normalized) return { results: [], page: 1, totalPages: 1 };
  const safePage = Number.isFinite(page)
    ? Math.max(1, Math.min(500, Math.floor(page)))
    : 1;
  if (kind === "movie" || kind === "tv") {
    return titles(`/search/${kind}`, {
      query: normalized,
      page: String(safePage),
      include_adult: "false",
    });
  }
  return titles("/search/multi", {
    query: normalized,
    page: String(safePage),
    include_adult: "false",
  });
}

export async function discoverTitles(options: {
  kind: "movie" | "tv";
  genre?: number;
  year?: number;
  sort?: string;
  page?: number;
}) {
  const sortOptions = [
    "popularity.desc",
    "vote_average.desc",
    "release_date.desc",
    "first_air_date.desc",
    "revenue.desc",
  ];
  const sort = sortOptions.includes(options.sort ?? "")
    ? options.sort!
    : "popularity.desc";
  const year =
    options.year &&
    options.year >= 1870 &&
    options.year <= new Date().getFullYear() + 8
      ? options.year
      : undefined;
  const requestedPage = Number.isFinite(options.page)
    ? Math.floor(options.page!)
    : 1;
  const params: Record<string, string> = {
    sort_by: sort,
    include_adult: "false",
    page: String(Math.max(1, Math.min(500, requestedPage))),
  };
  if (options.genre && Number.isInteger(options.genre))
    params.with_genres = String(options.genre);
  if (year)
    params[
      options.kind === "movie" ? "primary_release_year" : "first_air_date_year"
    ] = String(year);
  return titles(`/discover/${options.kind}`, params);
}

export async function getImportCandidate(kind: "movie" | "tv", id: number) {
  if (!Number.isSafeInteger(id) || id < 1) throw new Error("Invalid title ID");
  const row = await tmdb<TmdbRecord>(`/${kind}/${id}`, { language: "en-US" });
  const genreIds = Array.isArray(row.genres)
    ? row.genres.map((genre) => (genre as { id?: unknown } | null)?.id)
    : [];
  const candidate = normalizeTitle({ ...row, media_type: kind, genre_ids: genreIds });
  return candidate?.kind === kind && candidate.id === id ? candidate : null;
}

export async function getTitleDetails(kind: "movie" | "tv", id: number) {
  if (!Number.isSafeInteger(id) || id < 1) throw new Error("Invalid title ID");
  const result = await tmdb<TmdbRecord>(`/${kind}/${id}`, {
    language: "en-US",
    append_to_response:
      "credits,videos,recommendations,similar,images,content_ratings,release_dates,external_ids",
    include_image_language: "en,null",
  });
  if (result.adult === true)
    throw new Error(
      "This title is not available under default content settings.",
    );
  return result;
}

export async function getGenres(kind: "movie" | "tv") {
  const result = await tmdb<{ genres?: { id: number; name: string }[] }>(
    `/genre/${kind}/list`,
    { language: "en-US" },
  );
  return result.genres ?? [];
}

export async function getSeasonDetails(id: number, season: number) {
  if (
    !Number.isSafeInteger(id) ||
    id < 1 ||
    !Number.isInteger(season) ||
    season < 0 ||
    season > 100
  )
    throw new Error("Invalid season");
  return tmdb<TmdbRecord>(`/tv/${id}/season/${season}`, { language: "en-US" });
}

export function tmdbConfigured() {
  return !!token();
}
