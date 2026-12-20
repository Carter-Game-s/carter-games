"use client";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Search,
  ChevronLeft,
  ChevronRight,
  Play,
  Plus,
  Check,
  X,
} from "lucide-react";
import type { MediaEntry } from "@/lib/media/catalog";
import type { TmdbTitle } from "@/lib/media/tmdb";
import { useStorage } from "@/lib/storage/use-storage";
import { read } from "@/lib/storage";
import { officialEpisodes } from "@/lib/media/official-episodes";
import styles from "./media.module.css";

export type Progress = Record<string, number>;
type Collections = {
  trending: TmdbTitle[];
  movies: TmdbTitle[];
  shows: TmdbTitle[];
  upcoming: TmdbTitle[];
  rated: TmdbTitle[];
  newReleases: TmdbTitle[];
};
const entertainmentNav = [
  ["Home", "/movies"],
  ["Movies", "/movies?kind=movie"],
  ["TV Shows", "/movies?kind=tv"],
  ["Discover", "/movies?view=discover"],
  ["Genres", "/movies?view=discover"],
  ["My List", "/movies?view=watchlist"],
  ["History", "/movies?view=history"],
];

function Rail({
  title,
  items,
  watchlist,
  toggle,
}: {
  title: string;
  items: TmdbTitle[];
  watchlist: string[];
  toggle: (id: string) => void;
}) {
  const rail = useRef<HTMLDivElement>(null);
  if (!items.length) return null;
  return (
    <section className={styles.railSection} aria-label={title}>
      <div className={styles.railHeading}>
        <h2>{title}</h2>
        <div className={styles.railControls}>
          <button
            aria-label={`Scroll ${title} left`}
            onClick={() =>
              rail.current?.scrollBy({ left: -560, behavior: "smooth" })
            }
          >
            <ChevronLeft size={18} />
          </button>
          <button
            aria-label={`Scroll ${title} right`}
            onClick={() =>
              rail.current?.scrollBy({ left: 560, behavior: "smooth" })
            }
          >
            <ChevronRight size={18} />
          </button>
        </div>
      </div>
      <div className={styles.rail} ref={rail}>
        {items.slice(0, 40).map((item) => {
          const id = `tmdb:${item.kind}:${item.id}`;
          return (
            <article
              className={styles.titleCard}
              key={`${item.kind}-${item.id}`}
            >
              <Link
                className={styles.posterLink}
                href={`/movies/tmdb-${item.kind}-${item.id}`}
                aria-label={`${item.title} details`}
              >
                {item.poster ? (
                  <Image
                    src={item.poster}
                    alt=""
                    width={342}
                    height={513}
                    sizes="(max-width: 600px) 38vw, (max-width: 1000px) 24vw, 15vw"
                    loading="lazy"
                    unoptimized
                  />
                ) : (
                  <span className={styles.noPoster}>{item.title}</span>
                )}
                <span className={styles.cardOverlay}>
                  <span>
                    <Play size={16} fill="currentColor" /> Details
                  </span>
                  <button
                    aria-label={`${watchlist.includes(id) ? "Remove" : "Add"} ${item.title} ${watchlist.includes(id) ? "from" : "to"} My List`}
                    onClick={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      toggle(id);
                    }}
                  >
                    {watchlist.includes(id) ? (
                      <Check size={17} />
                    ) : (
                      <Plus size={17} />
                    )}
                  </button>
                </span>
              </Link>
              <Link
                className={styles.titleCaption}
                href={`/movies/tmdb-${item.kind}-${item.id}`}
              >
                <strong>{item.title}</strong>
                <span>
                  {item.released.slice(0, 4) || "—"}
                  {item.rating ? ` · ★ ${item.rating.toFixed(1)}` : ""}
                </span>
              </Link>
            </article>
          );
        })}
      </div>
    </section>
  );
}

export function MediaLibrary({
  entries,
  collections,
  featuredIds = [],
  enabled = true,
  southParkApproved = false,
  initialView = "all",
  initialKind = "all",
}: {
  entries: MediaEntry[];
  collections?: Collections | null;
  featuredIds?: string[];
  enabled?: boolean;
  southParkApproved?: boolean;
  initialView?: string;
  initialKind?: "all" | "movie" | "tv";
}) {
  const [query, setQuery] = useState("");
  const [view, setView] = useState(initialView);
  const [kind, setKind] = useState<"all" | "movie" | "tv">(initialKind);
  const [watchlist, setWatchlist] = useStorage<string[]>("media-watchlist", []);
  const [progress, setProgress] = useStorage<Progress>("media-progress", {});
  const [recent, setRecent] = useStorage<string[]>("media-history", []);
  const [watchedEpisodes, setWatchedEpisodes] = useStorage<string[]>(
    "media-watched-episodes",
    [],
  );
  const [syncReady, setSyncReady] = useState(false);
  const [syncAuthenticated, setSyncAuthenticated] = useState(false);
  const [heroIndex, setHeroIndex] = useState(0);
  const [remoteResults, setRemoteResults] = useState<TmdbTitle[]>([]);
  const [resultsPage, setResultsPage] = useState(1);
  const [resultsTotalPages, setResultsTotalPages] = useState(1);
  const [remoteGenres, setRemoteGenres] = useState<
    { id: number; name: string }[]
  >([]);
  const [discovery, setDiscovery] = useState<TmdbTitle[]>([]);
  const [discoveryPage, setDiscoveryPage] = useState(1);
  const [discoveryTotalPages, setDiscoveryTotalPages] = useState(1);
  const [selectedGenre, setSelectedGenre] = useState("");
  const [releaseYear, setReleaseYear] = useState("");
  const [sortOrder, setSortOrder] = useState("popularity.desc");
  const [searchState, setSearchState] = useState<"idle" | "loading" | "error">(
    "idle",
  );
  const [message, setMessage] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const curated = useMemo(
    () =>
      entries.filter(
        (entry) =>
          kind === "all" ||
          (kind === "tv" ? entry.kind === "show" : entry.kind === "movie"),
      ),
    [entries, kind],
  );
  const latest = useMemo(() => {
    const map = new Map<string, { key: string; index: number }>();
    Object.keys(progress).forEach((key, index) =>
      map.set(key.split("/")[0], { key, index }),
    );
    return map;
  }, [progress]);
  const matches = curated.filter((entry) =>
    entry.title.toLowerCase().includes(query.toLowerCase()),
  );
  const episodeMatches = southParkApproved
    ? officialEpisodes.filter((item) =>
        `South Park ${item.title} ${item.description} season ${item.season} episode ${item.episode}`
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
      )
    : [];
  const remoteList = (collections?.trending ?? []).filter(
    (item) => kind === "all" || item.kind === kind,
  );
  const isBrowsing = !query.trim() && view === "all";

  useEffect(() => {
    function syncFromLocation() {
      const params = new URLSearchParams(window.location.search);
      const nextView = params.get("view");
      setView(
        ["discover", "genres", "watchlist", "history"].includes(nextView ?? "")
          ? nextView!
          : "all",
      );
      const nextKind = params.get("kind");
      setKind(nextKind === "movie" || nextKind === "tv" ? nextKind : "all");
    }
    window.addEventListener("popstate", syncFromLocation);
    return () => window.removeEventListener("popstate", syncFromLocation);
  }, []);

  useEffect(() => {
    let active = true;
    function syncPreferences() {
      void fetch("/api/player-chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ op: "media-preferences", action: "get" }),
      })
        .then((response) => (response.ok ? response.json() : null))
        .then(
          (
            data: {
              authenticated?: boolean;
              preferences?: {
                watchlist?: string[];
                history?: string[];
                watchedEpisodes?: string[];
                progress?: Progress;
              };
            } | null,
          ) => {
            if (!active) return;
            if (data?.authenticated && data.preferences) {
              setSyncAuthenticated(true);
              const merge = (local: string[], remote?: string[]) =>
                [...new Set([...local, ...(remote ?? [])])].slice(0, 500);
              setWatchlist(
                merge(
                  read<string[]>("media-watchlist", []),
                  data.preferences.watchlist,
                ),
              );
              setRecent(
                merge(
                  read<string[]>("media-history", []),
                  data.preferences.history,
                ),
              );
              setWatchedEpisodes(
                merge(
                  read<string[]>("media-watched-episodes", []),
                  data.preferences.watchedEpisodes,
                ),
              );
              setProgress({
                ...(data.preferences.progress ?? {}),
                ...read<Progress>("media-progress", {}),
              });
            }
          },
        )
        .catch(() => undefined)
        .finally(() => {
          if (active) setSyncReady(true);
        });
    }
    syncPreferences();
    window.addEventListener("carter-account-changed", syncPreferences);
    return () => {
      active = false;
      window.removeEventListener("carter-account-changed", syncPreferences);
    };
    // Merge on mount and account registration. Local state remains the fallback.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!syncReady || !syncAuthenticated) return;
    void fetch("/api/player-chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        op: "media-preferences",
        action: "save",
        preferences: { watchlist, history: recent, watchedEpisodes, progress },
      }),
    }).catch(() => undefined);
  }, [
    syncReady,
    syncAuthenticated,
    watchlist,
    recent,
    watchedEpisodes,
    progress,
  ]);

  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    if (!query.trim()) {
      setRemoteResults([]);
      setSearchState("idle");
      return;
    }
    setSearchState("loading");
    const controller = new AbortController();
    timer.current = setTimeout(() => {
      void fetch(
        `/api/media?action=search&q=${encodeURIComponent(query.trim())}&kind=${kind}&page=${resultsPage}`,
        { signal: controller.signal },
      )
        .then(async (response) => {
          if (!response.ok)
            throw new Error("Search is temporarily unavailable");
          return response.json();
        })
        .then((data: { results?: TmdbTitle[]; totalPages?: number }) => {
          setRemoteResults((current) =>
            resultsPage === 1
              ? (data.results ?? [])
              : [
                  ...current,
                  ...(data.results ?? []).filter(
                    (item) =>
                      !current.some(
                        (existing) =>
                          existing.id === item.id &&
                          existing.kind === item.kind,
                      ),
                  ),
                ],
          );
          setResultsTotalPages(data.totalPages ?? 1);
          setSearchState("idle");
        })
        .catch((error: unknown) => {
          if (error instanceof Error && error.name === "AbortError") return;
          setSearchState("error");
        });
    }, 280);
    return () => {
      controller.abort();
      if (timer.current) clearTimeout(timer.current);
    };
  }, [query, kind, resultsPage]);
  useEffect(() => {
    setResultsPage(1);
    setRemoteResults([]);
  }, [query, kind]);

  useEffect(() => {
    if (view !== "discover" && view !== "genres") return;
    const controller = new AbortController();
    void fetch(
      `/api/media?action=genres&kind=${kind === "tv" ? "tv" : "movie"}`,
      { signal: controller.signal },
    )
      .then((response) => (response.ok ? response.json() : []))
      .then((data) => {
        if (!controller.signal.aborted)
          setRemoteGenres(Array.isArray(data) ? data : []);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [view, kind]);
  useEffect(() => {
    if (view !== "discover" && view !== "genres") return;
    const controller = new AbortController();
    const params = new URLSearchParams({
      action: "discover",
      kind: kind === "tv" ? "tv" : "movie",
      page: String(discoveryPage),
      sort: sortOrder,
    });
    if (selectedGenre) params.set("genre", selectedGenre);
    if (releaseYear) params.set("year", releaseYear);
    void fetch(`/api/media?${params}`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("Discovery unavailable");
        return response.json();
      })
      .then((data: { results?: TmdbTitle[]; totalPages?: number }) => {
        if (!controller.signal.aborted) {
          setDiscovery((current) =>
            discoveryPage === 1
              ? (data.results ?? [])
              : [...current, ...(data.results ?? [])],
          );
          setDiscoveryTotalPages(data.totalPages ?? 1);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setMessage("Discovery is temporarily unavailable.");
      });
    return () => controller.abort();
  }, [view, kind, discoveryPage, selectedGenre, releaseYear, sortOrder]);
  useEffect(() => {
    setDiscoveryPage(1);
    setDiscovery([]);
  }, [kind, selectedGenre, releaseYear, sortOrder]);

  function toggleList(id: string) {
    const existing = new Set(watchlist);
    if (existing.has(id)) existing.delete(id);
    else existing.add(id);
    setWatchlist([...existing]);
  }
  const allRemote = [
    ...(collections?.trending ?? []),
    ...(collections?.movies ?? []),
    ...(collections?.shows ?? []),
  ];
  const featuredItems = [
    ...featuredIds
      .map((id) =>
        allRemote.find((item) => `tmdb:${item.kind}:${item.id}` === id),
      )
      .filter((item): item is TmdbTitle => !!item),
    ...(collections?.trending ?? []).filter((item) => item.backdrop),
  ]
    .filter(
      (item, index, list) =>
        list.findIndex(
          (other) => other.id === item.id && other.kind === item.kind,
        ) === index,
    )
    .slice(0, 5);
  const featured = featuredItems[heroIndex] ?? null;
  const featuredEntry = entries.find((entry) => entry.featured) ?? entries[0];
  const heroTitle = featured?.title ?? featuredEntry?.title;
  const heroBackdrop =
    featured?.backdrop ?? (featured ? undefined : featuredEntry?.poster);

  if (!enabled)
    return (
      <main className={styles.entertainment}>
        <div className={styles.content}>
          <h1>Entertainment is temporarily unavailable</h1>
          <p className={styles.note}>
            The entertainment section is paused by an administrator. Games and
            other Carter Games features are unaffected.
          </p>
        </div>
      </main>
    );
  return (
    <main className={styles.entertainment}>
      <nav className={styles.nav} aria-label="Entertainment navigation">
        <Link className={styles.brand} href="/movies">
          CARTER <span>ENTERTAINMENT</span>
        </Link>
        <div className={styles.navLinks}>
          {entertainmentNav.map(([label, href], index) => (
            <Link
              key={`${label}-${index}`}
              href={href}
              aria-current={
                (label === "Home" && view === "all" && kind === "all") ||
                (label === "Discover" && view === "discover") ||
                (label === "Genres" && view === "discover") ||
                (label === "My List" && view === "watchlist") ||
                (label === "History" && view === "history") ||
                (label === "Movies" && kind === "movie") ||
                (label === "TV Shows" && kind === "tv")
                  ? "page"
                  : undefined
              }
              onClick={(event) => {
                event.preventDefault();
                const params = new URLSearchParams();
                if (label === "Movies") params.set("kind", "movie");
                else if (label === "TV Shows") params.set("kind", "tv");
                else if (label === "Discover" || label === "Genres")
                  params.set("view", "discover");
                else if (label === "My List") params.set("view", "watchlist");
                else if (label === "History") params.set("view", "history");
                const suffix = params.toString();
                window.history.pushState(
                  {},
                  "",
                  `/movies${suffix ? `?${suffix}` : ""}`,
                );
                setKind(
                  label === "Movies"
                    ? "movie"
                    : label === "TV Shows"
                      ? "tv"
                      : "all",
                );
                setView(
                  label === "Discover" || label === "Genres"
                    ? "discover"
                    : label === "My List"
                      ? "watchlist"
                      : label === "History"
                        ? "history"
                        : "all",
                );
              }}
            >
              {label}
            </Link>
          ))}
        </div>
        <label className={styles.navSearch}>
          <Search size={16} />
          <input
            aria-label="Search movies and TV"
            placeholder="Titles, people, genres"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          {query && (
            <button aria-label="Clear search" onClick={() => setQuery("")}>
              <X size={15} />
            </button>
          )}
        </label>
      </nav>
      <div className={styles.mobileNav}>
        <select
          aria-label="Entertainment section"
          value={view}
          onChange={(event) => setView(event.target.value)}
        >
          <option value="all">Home</option>
          <option value="discover">Discover</option>
          <option value="watchlist">My List</option>
          <option value="history">History</option>
        </select>
        <select
          aria-label="Filter by format"
          value={kind}
          onChange={(event) => setKind(event.target.value as typeof kind)}
        >
          <option value="all">All</option>
          <option value="movie">Movies</option>
          <option value="tv">TV Shows</option>
        </select>
      </div>
      {isBrowsing && heroTitle && (
        <section
          className={styles.hero}
          style={
            heroBackdrop
              ? {
                  backgroundImage: `linear-gradient(90deg, #090a0d 0%, rgba(9,10,13,.83) 31%, rgba(9,10,13,.15) 74%), linear-gradient(0deg,#090a0d 0%,transparent 55%), url("${heroBackdrop}")`,
                }
              : undefined
          }
        >
          <div className={styles.heroCopy}>
            <span className={styles.eyebrow}>
              FEATURED ·{" "}
              {featured
                ? featured.kind === "tv"
                  ? "SERIES"
                  : "MOVIE"
                : "CURATED FILM"}
            </span>
            <h1>{heroTitle}</h1>
            <p>{featured?.description || featuredEntry?.description}</p>
            <div className={styles.heroMeta}>
              <span>
                {(featured?.released || featuredEntry?.released || "").slice(
                  0,
                  4,
                )}
              </span>
              {featured?.rating && <span>★ {featured.rating.toFixed(1)}</span>}
              <span>
                {featured ? "TMDB metadata" : "Rights-reviewed selection"}
              </span>
            </div>
            <div className={styles.heroActions}>
              <Link
                className={styles.primaryAction}
                href={
                  featured
                    ? `/movies/tmdb-${featured.kind}-${featured.id}`
                    : `/movies/${featuredEntry?.id}`
                }
              >
                <Play size={16} fill="currentColor" /> Explore title
              </Link>
              <Link
                className={styles.secondaryAction}
                href="/movies?view=discover"
              >
                Discover
              </Link>
            </div>
          </div>
          {featuredItems.length > 1 && (
            <div className={styles.heroControls}>
              <button
                aria-label="Previous featured title"
                onClick={() =>
                  setHeroIndex(
                    (heroIndex + featuredItems.length - 1) %
                      featuredItems.length,
                  )
                }
              >
                <ChevronLeft size={17} />
              </button>
              {featuredItems.map((item, index) => (
                <button
                  key={`${item.kind}-${item.id}`}
                  aria-label={`Show featured title ${index + 1}: ${item.title}`}
                  aria-current={index === heroIndex ? "true" : undefined}
                  onClick={() => setHeroIndex(index)}
                />
              ))}
              <button
                aria-label="Next featured title"
                onClick={() =>
                  setHeroIndex((heroIndex + 1) % featuredItems.length)
                }
              >
                <ChevronRight size={17} />
              </button>
            </div>
          )}
        </section>
      )}
      <div className={styles.content}>
        <div className={styles.headingRow}>
          <div>
            <span className={styles.eyebrow}>THE ENTERTAINMENT COLLECTION</span>
            <h1>
              {query
                ? `Search “${query}”`
                : view === "watchlist"
                  ? "My List"
                  : view === "history"
                    ? "Recently Watched"
                    : view === "discover"
                      ? "Discover"
                      : kind === "movie"
                        ? "Movies"
                        : kind === "tv"
                          ? "TV Shows"
                          : "Explore"}
            </h1>
          </div>
          <div className={styles.filters}>
            <label>
              <span>Type</span>
              <select
                value={kind}
                onChange={(event) => setKind(event.target.value as typeof kind)}
              >
                <option value="all">All titles</option>
                <option value="movie">Movies</option>
                <option value="tv">TV shows</option>
              </select>
            </label>
          </div>
        </div>
        {message && <p role="status">{message}</p>}
        {!!query && (
          <>
            <section className={styles.resultGrid} aria-live="polite">
              {searchState === "loading" && (
                <p role="status">Searching titles…</p>
              )}
              {searchState === "error" && (
                <p role="alert">
                  Search could not reach the metadata catalog. Rights-reviewed
                  titles below remain available.
                </p>
              )}
              {matches.map((entry) => (
                <article className={styles.titleCard} key={entry.id}>
                  <Link
                    className={styles.posterLink}
                    href={`/movies/${entry.id}`}
                  >
                    <Image
                      src={entry.poster}
                      alt=""
                      width={320}
                      height={480}
                      unoptimized
                    />
                  </Link>
                  <Link
                    className={styles.titleCaption}
                    href={`/movies/${entry.id}`}
                  >
                    <strong>{entry.title}</strong>
                    <span>{entry.released.slice(0, 4)} · Rights-reviewed</span>
                  </Link>
                </article>
              ))}
              {remoteResults.map((item) => (
                <article
                  className={styles.titleCard}
                  key={`${item.kind}-${item.id}`}
                >
                  <Link
                    className={styles.posterLink}
                    href={`/movies/tmdb-${item.kind}-${item.id}`}
                  >
                    {item.poster ? (
                      <Image
                        src={item.poster}
                        alt=""
                        width={342}
                        height={513}
                        sizes="(max-width:600px) 40vw, 18vw"
                        unoptimized
                      />
                    ) : (
                      <span className={styles.noPoster}>{item.title}</span>
                    )}
                  </Link>
                  <Link
                    className={styles.titleCaption}
                    href={`/movies/tmdb-${item.kind}-${item.id}`}
                  >
                    <strong>{item.title}</strong>
                    <span>
                      {item.released.slice(0, 4)} ·{" "}
                      {item.kind === "tv" ? "TV" : "Movie"}
                    </span>
                  </Link>
                </article>
              ))}
            </section>
            {episodeMatches.length > 0 && (
              <section className={styles.official}>
                <h2>Official viewing links</h2>
                <div className={styles.officialGrid}>
                  {episodeMatches.map((item) => (
                    <a
                      key={item.path}
                      href={`https://southpark.cc.com/episodes/${item.path}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <span>
                        TV-MA · Season {item.season} · Episode {item.episode}
                      </span>
                      <strong>{item.title}</strong>
                      <small>{item.description}</small>
                      <u>Watch at South Park Studios ↗</u>
                    </a>
                  ))}
                </div>
              </section>
            )}
            {!matches.length &&
              !remoteResults.length &&
              !episodeMatches.length &&
              searchState === "idle" && (
                <p className={styles.note}>
                  No titles found. Try a different search.
                </p>
              )}
            {resultsPage < resultsTotalPages && (
              <button
                className={styles.loadMore}
                onClick={() => setResultsPage((page) => page + 1)}
              >
                Load more search results
              </button>
            )}
          </>
        )}
        {!query && view === "all" && collections && (
          <>
            <Rail
              title="Trending this week"
              items={remoteList}
              watchlist={watchlist}
              toggle={toggleList}
            />
            <Rail
              title="Popular movies"
              items={collections.movies}
              watchlist={watchlist}
              toggle={toggleList}
            />
            <Rail
              title="Popular series"
              items={collections.shows}
              watchlist={watchlist}
              toggle={toggleList}
            />
            <Rail
              title="New releases"
              items={collections.newReleases}
              watchlist={watchlist}
              toggle={toggleList}
            />
            <Rail
              title="Top rated"
              items={collections.rated}
              watchlist={watchlist}
              toggle={toggleList}
            />
            <Rail
              title="Upcoming releases"
              items={collections.upcoming}
              watchlist={watchlist}
              toggle={toggleList}
            />
          </>
        )}
        {!query && (view === "discover" || view === "genres") && (
          <>
            <p className={styles.note}>
              Browse titles and follow official viewing links where available.
              Metadata does not imply streaming rights.
            </p>
            <div className={styles.discoveryFilters}>
              <label>
                Genre
                <select
                  value={selectedGenre}
                  onChange={(event) => setSelectedGenre(event.target.value)}
                >
                  <option value="">All genres</option>
                  {remoteGenres.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Year
                <input
                  type="number"
                  min="1870"
                  max={new Date().getFullYear() + 8}
                  value={releaseYear}
                  onChange={(event) => setReleaseYear(event.target.value)}
                  placeholder="Any year"
                />
              </label>
              <label>
                Sort
                <select
                  value={sortOrder}
                  onChange={(event) => setSortOrder(event.target.value)}
                >
                  <option value="popularity.desc">Popularity</option>
                  <option value="vote_average.desc">Rating</option>
                  <option value="release_date.desc">Release date</option>
                  <option value="revenue.desc">Revenue</option>
                </select>
              </label>
            </div>
            <div className={styles.resultGrid}>
              {discovery.map((item) => (
                <article
                  className={styles.titleCard}
                  key={`${item.kind}-${item.id}`}
                >
                  <Link
                    className={styles.posterLink}
                    href={`/movies/tmdb-${item.kind}-${item.id}`}
                  >
                    {item.poster ? (
                      <Image
                        src={item.poster}
                        alt=""
                        width={342}
                        height={513}
                        unoptimized
                      />
                    ) : (
                      item.title
                    )}
                  </Link>
                  <Link
                    className={styles.titleCaption}
                    href={`/movies/tmdb-${item.kind}-${item.id}`}
                  >
                    <strong>{item.title}</strong>
                    <span>
                      {item.released.slice(0, 4)} ·{" "}
                      {item.rating ? `★ ${item.rating.toFixed(1)}` : item.kind}
                    </span>
                  </Link>
                </article>
              ))}
            </div>
            {discoveryPage < discoveryTotalPages && (
              <button
                className={styles.loadMore}
                onClick={() => setDiscoveryPage((page) => page + 1)}
              >
                Load more titles
              </button>
            )}
          </>
        )}
        {!query && view === "watchlist" && (
          <section className={styles.resultGrid}>
            {watchlist.map((id) => {
              const [, itemKind, rawId] = id.split(":");
              const item = [
                ...(collections?.movies ?? []),
                ...(collections?.shows ?? []),
                ...(collections?.trending ?? []),
              ].find(
                (candidate) =>
                  candidate.kind === itemKind && String(candidate.id) === rawId,
              );
              const local = entries.find((entry) => entry.id === id);
              if (item)
                return (
                  <article className={styles.titleCard} key={id}>
                    <Link
                      href={`/movies/tmdb-${item.kind}-${item.id}`}
                      className={styles.posterLink}
                    >
                      {item.poster ? (
                        <Image
                          src={item.poster}
                          alt=""
                          width={342}
                          height={513}
                          unoptimized
                        />
                      ) : (
                        item.title
                      )}
                    </Link>
                    <Link
                      className={styles.titleCaption}
                      href={`/movies/tmdb-${item.kind}-${item.id}`}
                    >
                      {item.title}
                    </Link>
                  </article>
                );
              return local ? (
                <article className={styles.titleCard} key={id}>
                  <Link
                    href={`/movies/${local.id}`}
                    className={styles.posterLink}
                  >
                    <Image
                      src={local.poster}
                      alt=""
                      width={320}
                      height={480}
                      unoptimized
                    />
                  </Link>
                  <Link
                    className={styles.titleCaption}
                    href={`/movies/${local.id}`}
                  >
                    {local.title}
                  </Link>
                </article>
              ) : null;
            })}
          </section>
        )}
        {!query && view === "history" && (
          <section className={styles.resultGrid}>
            {recent.map((id) => {
              const item = [
                ...(collections?.movies ?? []),
                ...(collections?.shows ?? []),
                ...(collections?.trending ?? []),
              ].find(
                (candidate) => `tmdb:${candidate.kind}:${candidate.id}` === id,
              );
              return item ? (
                <article className={styles.titleCard} key={id}>
                  <Link
                    href={`/movies/tmdb-${item.kind}-${item.id}`}
                    className={styles.posterLink}
                  >
                    {item.poster ? (
                      <Image
                        src={item.poster}
                        alt=""
                        width={342}
                        height={513}
                        unoptimized
                      />
                    ) : (
                      item.title
                    )}
                  </Link>
                  <Link
                    className={styles.titleCaption}
                    href={`/movies/tmdb-${item.kind}-${item.id}`}
                  >
                    {item.title}
                  </Link>
                </article>
              ) : null;
            })}
          </section>
        )}
        {!query && view === "all" && (
          <>
            {!!Object.keys(progress).length && (
              <section className={styles.railSection}>
                <h2>Continue watching</h2>
                <div className={styles.rail}>
                  {entries
                    .filter((entry) => latest.has(entry.id))
                    .map((entry) => {
                      const key = latest.get(entry.id)?.key;
                      return (
                        <article className={styles.titleCard} key={entry.id}>
                          <Link
                            href={`/movies/${entry.id}${entry.kind === "show" && key ? `?season=${key.split("/")[1]}&episode=${key.split("/")[2]}` : ""}`}
                            className={styles.posterLink}
                          >
                            <Image
                              src={entry.poster}
                              alt=""
                              width={320}
                              height={480}
                              unoptimized
                            />
                          </Link>
                          <Link
                            className={styles.titleCaption}
                            href={`/movies/${entry.id}`}
                          >
                            {entry.title}
                            <span>Continue watching</span>
                          </Link>
                        </article>
                      );
                    })}
                </div>
              </section>
            )}
            <section className={styles.railSection}>
              <div className={styles.railHeading}>
                <h2>Available to watch here</h2>
                <span className={styles.licenseNote}>
                  Reviewed sources · no placeholder streams
                </span>
              </div>
              <div className={styles.rail}>
                {matches.map((entry) => (
                  <article className={styles.titleCard} key={entry.id}>
                    <Link
                      href={`/movies/${entry.id}`}
                      className={styles.posterLink}
                    >
                      <Image
                        src={entry.poster}
                        alt=""
                        width={320}
                        height={480}
                        unoptimized
                      />
                      <span className={styles.cardOverlay}>
                        <span>
                          <Play size={16} fill="currentColor" /> Play
                        </span>
                      </span>
                    </Link>
                    <Link
                      className={styles.titleCaption}
                      href={`/movies/${entry.id}`}
                    >
                      <strong>{entry.title}</strong>
                      <span>
                        {entry.released.slice(0, 4)} ·{" "}
                        {entry.kind === "show" ? "Series" : "Film"}
                      </span>
                    </Link>
                  </article>
                ))}
              </div>
            </section>
            {southParkApproved && (kind === "all" || kind === "tv") && (
              <section className={styles.official}>
                <h2>Official viewing links</h2>
                <p>
                  Availability depends on location, authentication, and provider
                  terms.
                </p>
                <div className={styles.officialGrid}>
                  {officialEpisodes.map((item) => (
                    <a
                      key={item.path}
                      href={`https://southpark.cc.com/episodes/${item.path}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <span>
                        TV-MA · S{item.season} E{item.episode}
                      </span>
                      <strong>{item.title}</strong>
                      <small>{item.description}</small>
                      <u>Watch at South Park Studios ↗</u>
                    </a>
                  ))}
                </div>
              </section>
            )}
          </>
        )}
        <footer className={styles.attribution}>
          <a href="https://www.themoviedb.org" target="_blank" rel="noreferrer">
            <Image
              src="/media/tmdb-logo.svg"
              alt="The Movie Database"
              width={42}
              height={31}
              unoptimized
            />
          </a>
          <span>
            This product uses the TMDB API but is not endorsed or certified by
            TMDB.
          </span>
          <span>
            Titles and images are metadata. Viewing links are provided by rights
            holders or official services.
          </span>
        </footer>
      </div>
    </main>
  );
}
