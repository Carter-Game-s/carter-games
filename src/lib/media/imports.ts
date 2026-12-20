import { db } from "@/lib/player-chat/server";
import type { TmdbTitle } from "@/lib/media/tmdb";

export type ImportedTitle = TmdbTitle & {
  status: "pending" | "approved" | "rejected";
  addedAt: number;
  reviewedAt: number | null;
  reviewer: string | null;
};

type ImportRow = {
  tmdb_id: number;
  media_type: "movie" | "tv";
  title: string;
  overview: string;
  release_date: string;
  poster_path: string | null;
  backdrop_path: string | null;
  rating: number | null;
  genre_ids: string;
  status: ImportedTitle["status"];
  added_at: number;
  reviewed_at: number | null;
  reviewer: string | null;
};

function inTransaction<T>(work: () => T): T {
  const database = db();
  database.exec("BEGIN IMMEDIATE");
  try {
    const result = work();
    database.exec("COMMIT");
    return result;
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  }
}

function fromRow(row: ImportRow): ImportedTitle {
  let genreIds: number[] = [];
  try {
    const parsed: unknown = JSON.parse(row.genre_ids);
    if (Array.isArray(parsed))
      genreIds = parsed.filter(
        (id): id is number => Number.isSafeInteger(id) && id > 0,
      );
  } catch {
    genreIds = [];
  }
  return {
    id: row.tmdb_id,
    kind: row.media_type,
    title: row.title,
    description: row.overview,
    released: row.release_date,
    poster: row.poster_path
      ? `https://image.tmdb.org/t/p/w500${row.poster_path}`
      : null,
    backdrop: row.backdrop_path
      ? `https://image.tmdb.org/t/p/w1280${row.backdrop_path}`
      : null,
    rating: row.rating,
    genreIds,
    status: row.status,
    addedAt: row.added_at,
    reviewedAt: row.reviewed_at,
    reviewer: row.reviewer,
  };
}

function publicTitle(item: ImportedTitle): TmdbTitle {
  return {
    id: item.id,
    kind: item.kind,
    title: item.title,
    description: item.description,
    released: item.released,
    poster: item.poster,
    backdrop: item.backdrop,
    rating: item.rating,
    genreIds: item.genreIds,
  };
}

export function queueImportedTitles(titles: TmdbTitle[]) {
  const database = db();
  const insert = database.prepare(`
    INSERT INTO entertainment_imports
      (media_type,tmdb_id,title,overview,release_date,poster_path,backdrop_path,rating,genre_ids,status,added_at)
    VALUES (?,?,?,?,?,?,?,?,?,'pending',?)
    ON CONFLICT(media_type,tmdb_id) DO UPDATE SET
      title=excluded.title, overview=excluded.overview, release_date=excluded.release_date,
      poster_path=excluded.poster_path, backdrop_path=excluded.backdrop_path,
      rating=excluded.rating, genre_ids=excluded.genre_ids
    WHERE entertainment_imports.status='pending'
  `);
  const existing = database.prepare(
    "SELECT status FROM entertainment_imports WHERE media_type=? AND tmdb_id=?",
  );
  const result = inTransaction(() => {
    let queued = 0;
    let refreshed = 0;
    let skipped = 0;
    for (const item of titles) {
      const prior = existing.get(item.kind, item.id) as
        { status: ImportedTitle["status"] } | undefined;
      if (prior?.status === "approved" || prior?.status === "rejected") {
        skipped++;
        continue;
      }
      const result = insert.run(
        item.kind,
        item.id,
        item.title.slice(0, 180),
        item.description.slice(0, 1600),
        item.released.slice(0, 10),
        item.poster
          ? item.poster.replace("https://image.tmdb.org/t/p/w500", "")
          : null,
        item.backdrop
          ? item.backdrop.replace("https://image.tmdb.org/t/p/w1280", "")
          : null,
        item.rating,
        JSON.stringify(item.genreIds.slice(0, 50)),
        Date.now(),
      );
      if (result.changes > 0) {
        if (prior) refreshed++;
        else queued++;
      }
    }
    return { queued, refreshed, skipped };
  });
  return { ...result, received: titles.length };
}

function importFilter(status?: ImportedTitle["status"], query = "") {
  const clauses: string[] = [];
  const args: string[] = [];
  if (status) { clauses.push("status=?"); args.push(status); }
  const q = query.trim().slice(0, 100);
  if (q) { clauses.push("instr(lower(title), lower(?)) > 0"); args.push(q); }
  return { where: clauses.length ? " WHERE " + clauses.join(" AND ") : "", args };
}

export function countImportedTitles(status?: ImportedTitle["status"], query = "") {
  const { where, args } = importFilter(status, query);
  const row = db().prepare("SELECT count(*) AS n FROM entertainment_imports" + where).get(...args) as { n: number };
  return Number(row.n);
}

export function listImportedTitles(status?: ImportedTitle["status"], limit = 60, offset = 0, query = ""): ImportedTitle[] {
  const safeLimit = Math.max(1, Math.min(200, Math.floor(limit)));
  const safeOffset = Math.max(0, Math.min(100000, Math.floor(Number.isFinite(offset) ? offset : 0)));
  const { where, args } = importFilter(status, query);
  const rows = db().prepare("SELECT * FROM entertainment_imports" + where +
    " ORDER BY added_at DESC, title COLLATE NOCASE, media_type, tmdb_id LIMIT ? OFFSET ?"
  ).all(...args, safeLimit, safeOffset) as ImportRow[];
  return rows.map(fromRow);
}

export function importedTitleStatus(kind: "movie" | "tv", id: number) {
  const row = db().prepare("SELECT status FROM entertainment_imports WHERE media_type=? AND tmdb_id=?").get(kind, id) as { status: ImportedTitle["status"] } | undefined;
  return row?.status ?? null;
}

export function reviewAllPendingTitles(query: string, expectedCount: number, actor: string) {
  return inTransaction(() => {
    const count = countImportedTitles("pending", query);
    if (count !== expectedCount) return { changed: 0, conflict: true };
    const { where, args } = importFilter("pending", query);
    const result = db().prepare("UPDATE entertainment_imports SET status='approved', reviewed_at=?, reviewer=?" + where).run(Date.now(), actor, ...args);
    return { changed: Number(result.changes), conflict: false };
  });
}

export function isImportedTitleApproved(kind: "movie" | "tv", id: number) {
  return !!db()
    .prepare(
      "SELECT 1 FROM entertainment_imports WHERE media_type=? AND tmdb_id=? AND status='approved'",
    )
    .get(kind, id);
}

export function getApprovedImportedTitle(
  kind: "movie" | "tv",
  id: number,
): ImportedTitle | null {
  const row = db()
    .prepare(
      "SELECT * FROM entertainment_imports WHERE media_type=? AND tmdb_id=? AND status='approved'",
    )
    .get(kind, id) as ImportRow | undefined;
  return row ? fromRow(row) : null;
}

export function detailFromApprovedImport(item: ImportedTitle) {
  const posterPath = item.poster?.replace(
    "https://image.tmdb.org/t/p/w500",
    "",
  );
  const backdropPath = item.backdrop?.replace(
    "https://image.tmdb.org/t/p/w1280",
    "",
  );
  return {
    id: item.id,
    ...(item.kind === "movie"
      ? { title: item.title, release_date: item.released }
      : { name: item.title, first_air_date: item.released, seasons: [] }),
    overview: item.description,
    poster_path: posterPath || null,
    backdrop_path: backdropPath || null,
    vote_average: item.rating ?? undefined,
    genres: [],
  };
}

export function filterDetailToApprovedTitles(detail: Record<string, unknown>) {
  const approved = new Set(
    approvedImportedTitles().map((item) => `${item.kind}:${item.id}`),
  );
  for (const key of ["recommendations", "similar"] as const) {
    const group = detail[key] as
      { results?: Record<string, unknown>[] } | undefined;
    if (group?.results)
      group.results = group.results.filter((item) => {
        const kind =
          item.media_type === "tv" || "name" in item ? "tv" : "movie";
        return approved.has(`${kind}:${Number(item.id)}`);
      });
  }
  return detail;
}

export function approvedImportedTitles(kind?: "movie" | "tv") {
  const rows = kind
    ? (db()
        .prepare(
          "SELECT * FROM entertainment_imports WHERE status='approved' AND media_type=? ORDER BY rating DESC, title COLLATE NOCASE LIMIT 2000",
        )
        .all(kind) as ImportRow[])
    : (db()
        .prepare(
          "SELECT * FROM entertainment_imports WHERE status='approved' ORDER BY rating DESC, title COLLATE NOCASE LIMIT 2000",
        )
        .all() as ImportRow[]);
  return rows.map(fromRow);
}

export function getApprovedHomeCollections() {
  const all = approvedImportedTitles().map(publicTitle);
  const byRecent = (left: TmdbTitle, right: TmdbTitle) =>
    right.released.localeCompare(left.released) ||
    (right.rating ?? 0) - (left.rating ?? 0);
  return {
    trending: all,
    movies: all.filter((item) => item.kind === "movie"),
    shows: all.filter((item) => item.kind === "tv"),
    upcoming: [],
    rated: [...all].sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0)),
    newReleases: [...all].sort(byRecent),
  };
}

export function searchApprovedTitles(query: string, page = 1, kind = "all") {
  const normalized = query.trim().toLocaleLowerCase("en-US").slice(0, 100);
  const matches = approvedImportedTitles()
    .filter((item) => kind === "all" || item.kind === kind)
    .filter(
      (item) =>
        !normalized ||
        `${item.title} ${item.description}`
          .toLocaleLowerCase("en-US")
          .includes(normalized),
    )
    .map(publicTitle);
  const safePage = Math.max(
    1,
    Math.min(500, Math.floor(Number.isFinite(page) ? page : 1)),
  );
  return {
    results: matches.slice((safePage - 1) * 20, safePage * 20),
    page: safePage,
    totalPages: Math.max(1, Math.ceil(matches.length / 20)),
  };
}

export function discoverApprovedTitles(options: {
  kind: "movie" | "tv";
  genre?: number;
  year?: number;
  sort?: string;
  page?: number;
}) {
  const matches = approvedImportedTitles(options.kind).filter(
    (item) =>
      (!options.genre || item.genreIds.includes(options.genre)) &&
      (!options.year || Number(item.released.slice(0, 4)) === options.year),
  );
  if (options.sort === "vote_average.desc")
    matches.sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0));
  else if (
    options.sort === "release_date.desc" ||
    options.sort === "first_air_date.desc"
  )
    matches.sort((a, b) => b.released.localeCompare(a.released));
  else matches.sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0));
  const safePage = Math.max(
    1,
    Math.min(
      500,
      Math.floor(Number.isFinite(options.page) ? (options.page ?? 1) : 1),
    ),
  );
  return {
    results: matches.slice((safePage - 1) * 20, safePage * 20),
    page: safePage,
    totalPages: Math.max(1, Math.ceil(matches.length / 20)),
  };
}

export function reviewImportedTitles(
  ids: string[],
  status: "approved" | "rejected",
  actor: string,
) {
  const parsed = [...new Set(ids)]
    .map((value) => /^tmdb:(movie|tv):([1-9]\d{0,9})$/.exec(value))
    .filter((match): match is RegExpExecArray => !!match)
    .slice(0, 60)
    .map((match) => ({
      kind: match[1] as "movie" | "tv",
      id: Number(match[2]),
    }));
  if (!parsed.length) return { changed: 0, requested: ids.length };
  const update = db().prepare(`
    UPDATE entertainment_imports SET status=?,reviewed_at=?,reviewer=?
    WHERE media_type=? AND tmdb_id=? AND status='pending'
  `);
  const now = Date.now();
  const changed = inTransaction(() => {
    let changed = 0;
    for (const item of parsed)
      changed += Number(
        update.run(status, now, actor, item.kind, item.id).changes,
      );
    return changed;
  });
  return { changed, requested: parsed.length };
}
