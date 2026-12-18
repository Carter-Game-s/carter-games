"use client";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Check, Play, Plus } from "lucide-react";
import { useStorage } from "@/lib/storage/use-storage";
import styles from "./media.module.css";
import { officialEpisodes } from "@/lib/media/official-episodes";

export type Title = {
  id: number;
  title?: string;
  name?: string;
  overview?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  release_date?: string;
  first_air_date?: string;
  vote_average?: number;
  genres?: { id: number; name: string }[];
  runtime?: number;
  episode_run_time?: number[];
  status?: string;
  tagline?: string;
  number_of_seasons?: number;
  number_of_episodes?: number;
  credits?: {
    cast?: {
      id: number;
      name: string;
      character?: string;
      profile_path?: string | null;
    }[];
    crew?: { id: number; name: string; job: string }[];
  };
  videos?: {
    results?: {
      id: string;
      name: string;
      key: string;
      site: string;
      type: string;
      official?: boolean;
    }[];
  };
  recommendations?: {
    results?: {
      id: number;
      title?: string;
      name?: string;
      poster_path?: string | null;
    }[];
  };
  "watch/providers"?: {
    results?: Record<
      string,
      {
        link?: string;
        flatrate?: Provider[];
        rent?: Provider[];
        buy?: Provider[];
        free?: Provider[];
        ads?: Provider[];
      }
    >;
  };
  content_ratings?: { results?: { iso_3166_1: string; rating: string }[] };
  release_dates?: {
    results?: {
      iso_3166_1: string;
      release_dates: { certification?: string }[];
    }[];
  };
  seasons?: {
    id: number;
    season_number: number;
    name: string;
    episode_count: number;
    poster_path?: string | null;
  }[];
  images?: { logos?: { file_path: string; iso_639_1?: string | null }[] };
};
type Provider = {
  provider_id: number;
  provider_name: string;
  logo_path?: string | null;
};
type EpisodeData = {
  episodes?: {
    id: number;
    episode_number: number;
    name: string;
    overview?: string;
    air_date?: string;
    runtime?: number;
    still_path?: string | null;
  }[];
};
const image = (path: string, width: string) =>
  path.startsWith("/") &&
  !path.startsWith("//") &&
  !path.includes("..") &&
  /^\/[A-Za-z0-9_./-]{1,250}$/.test(path)
    ? `https://image.tmdb.org/t/p/${width}${path}`
    : "";
function safeProviderGuide(value?: string) {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.port &&
      ["www.themoviedb.org", "themoviedb.org"].includes(url.hostname)
      ? url.href
      : null;
  } catch {
    return null;
  }
}

export function TmdbDetail({
  kind,
  id,
  initial,
}: {
  kind: "movie" | "tv";
  id: number;
  initial: Title;
}) {
  const detail = initial;
  const [playing, setPlaying] = useState<{ path: string; label: string } | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    const sync = () => setExpanded(document.fullscreenElement === stage.current && !!stage.current);
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, []);
  async function toggleFullscreen() {
    if (expanded) {
      if (document.fullscreenElement === stage.current && document.fullscreenElement)
        await document.exitFullscreen();
      setExpanded(false);
      return;
    }
    setExpanded(true);
    try {
      await stage.current?.requestFullscreen?.();
    } catch {
      // Keep the viewport-sized stage when native fullscreen is unavailable.
    }
  }
  const theater = useRef<HTMLDialogElement>(null);
  const [season, setSeason] = useState(1);
  const [episodeData, setEpisodeData] = useState<EpisodeData | null>(null);
  const [episodeError, setEpisodeError] = useState("");
  const [watchlist, setWatchlist] = useStorage<string[]>("media-watchlist", []);
  const [history, setHistory] = useStorage<string[]>("media-history", []);
  const [watched, setWatched] = useStorage<string[]>(
    "media-watched-episodes",
    [],
  );
  const key = `tmdb:${kind}:${id}`;
  useEffect(() => {
    setHistory([key, ...history.filter((item) => item !== key)].slice(0, 100));
    // History is intentionally updated only when the title changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, id]);
  useEffect(() => {
    if (kind !== "tv" || !detail) return;
    const controller = new AbortController();
    setEpisodeError("");
    setEpisodeData(null);
    fetch(`/api/media?action=season&id=${id}&season=${season}`, {
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok)
          throw new Error("Episodes are temporarily unavailable.");
        return response.json() as Promise<EpisodeData>;
      })
      .then(setEpisodeData)
      .catch((cause: unknown) => {
        if (!(cause instanceof Error && cause.name === "AbortError"))
          setEpisodeError(
            cause instanceof Error
              ? cause.message
              : "Episodes are temporarily unavailable.",
          );
      });
    return () => controller.abort();
  }, [detail, id, kind, season]);
  const title = detail.title ?? detail.name ?? "Untitled";
  const isOriginalSouthPark =
    kind === "tv" &&
    title.trim().toLocaleLowerCase("en-US") === "south park" &&
    detail.first_air_date?.startsWith("1997");
  const country =
    typeof navigator === "undefined" || typeof navigator.language !== "string"
      ? "US"
      : (navigator.language.split("-")[1] || "US").toUpperCase();
  const providers =
    detail["watch/providers"]?.results?.[country] ??
    detail["watch/providers"]?.results?.US;
  const providerGuide = safeProviderGuide(providers?.link);
  const available = [
    ...(providers?.flatrate ?? []),
    ...(providers?.free ?? []),
    ...(providers?.ads ?? []),
    ...(providers?.rent ?? []),
    ...(providers?.buy ?? []),
  ].filter(
    (provider, index, list) =>
      list.findIndex((other) => other.provider_id === provider.provider_id) ===
      index,
  );
  const videos = (detail.videos?.results ?? []).filter(
    (video) =>
      video.site === "YouTube" &&
      /^[A-Za-z0-9_-]{6,20}$/.test(video.key) &&
      ["Trailer", "Teaser"].includes(video.type),
  );
  const trailer =
    videos.find((video) => video.type === "Trailer" && video.official) ??
    videos.find((video) => video.type === "Trailer");
  const certificate =
    kind === "tv"
      ? detail.content_ratings?.results?.find(
          (item) => item.iso_3166_1 === country,
        )?.rating
      : detail.release_dates?.results
          ?.find((item) => item.iso_3166_1 === country)
          ?.release_dates.find((release) => release.certification)
          ?.certification;
  const background = detail.backdrop_path
    ? image(detail.backdrop_path, "w1280")
    : undefined;
  const logo =
    detail.images?.logos?.find((item) => item.iso_639_1 === "en") ??
    detail.images?.logos?.find((item) => !item.iso_639_1);
  function playback(path: string, label: string) {
    return (
      <button
        type="button"
        className={styles.primaryAction}
        aria-haspopup="dialog"
        onClick={() => {
          setPlaying({ path, label });
          theater.current?.showModal();
        }}
      >
        <Play size={16} fill="currentColor" /> Play {kind === "tv" ? "episode" : "movie"}
      </button>
    );
  }

  const toggleWatchlist = () =>
    setWatchlist(
      watchlist.includes(key)
        ? watchlist.filter((item) => item !== key)
        : [key, ...watchlist],
    );
  return (
    <main className={styles.entertainment}>
      <dialog
        ref={theater}
        className="watchTheater"
        aria-label={playing?.label ?? "Video player"}
        onClose={() => { setExpanded(false); setPlaying(null); }}
      >
        <header className="watchBar">
          <button type="button" aria-label="Back to title" onClick={() => theater.current?.close()}>
            <ArrowLeft size={20} aria-hidden="true" />
          </button>
          <div>
            <h2>{playing?.label}</h2>
            <small>{[(detail.release_date || detail.first_air_date || "").slice(0, 4), "VidLink"].filter(Boolean).join(" · ")}</small>
          </div>
        </header>
        <div ref={stage} className={`watchStage ${expanded ? "expanded" : ""}`}>
          <button className="expandButton" type="button" aria-pressed={expanded} onClick={toggleFullscreen}>
            {expanded ? "Exit fullscreen" : "Fullscreen"}
          </button>
        {playing && (
          <iframe
            title={playing.label}
            src={`https://vidlink.pro/${playing.path}`}
            allow="autoplay; picture-in-picture; encrypted-media; fullscreen 'none'"
          />
        )}
        </div>
      </dialog>
      <style jsx>{`
        .watchTheater {
          position: fixed; inset: 0; margin: 0; padding: 0; box-sizing: border-box;
          width: 100%; height: 100%; height: 100dvh; max-width: none; max-height: none;
          color: #f6f4ef; background: #08090b; border: 0; overflow: hidden;
        }
        .watchTheater[open] { display: grid; grid-template-rows: auto minmax(0, 1fr); }
        .watchTheater::backdrop { background: black; }
        .watchBar {
          display: flex; align-items: center; gap: 12px;
          padding: max(8px, env(safe-area-inset-top)) 16px 8px max(16px, env(safe-area-inset-left));
          border-bottom: 1px solid #2b2c2f;
        }
        .watchBar button {
          display: grid; place-items: center; flex: none; width: 44px; height: 44px;
          background: #202126; color: inherit; border: 0; border-radius: 50%; cursor: pointer;
        }
        .watchBar h2 { font-size: clamp(1rem, 2vw, 1.3rem); margin: 0; line-height: 1.25; }
        .watchBar small { color: #c8ad9e; }
        .watchStage { position: relative; min-height: 0; background: black; }
        .watchStage.expanded { position: fixed; inset: 0; z-index: 1; }
        .expandButton {
          position: absolute; z-index: 1; top: max(8px, env(safe-area-inset-top));
          right: max(8px, env(safe-area-inset-right)); padding: 8px 12px;
          color: white; background: #202126e6; border: 0; border-radius: 8px; cursor: pointer;
        }
        .watchTheater iframe { display: block; height: 100%; width: 100%; border: 0; background: black; }
      `}</style>
      <nav className={styles.nav} aria-label="Entertainment navigation">
        <Link className={styles.brand} href="/movies">
          CARTER <span>ENTERTAINMENT</span>
        </Link>
        <div className={styles.navLinks}>
          <Link href="/movies">Home</Link>
          <Link href="/movies?kind=movie">Movies</Link>
          <Link href="/movies?kind=tv">TV Shows</Link>
          <Link href="/movies?view=discover">Discover</Link>
          <Link href="/movies?view=watchlist">My List</Link>
          <Link href="/movies?view=history">History</Link>
        </div>
      </nav>
      <div
        className={styles.detailHero}
        style={
          background
            ? {
                backgroundImage: `linear-gradient(90deg,#090a0d 0%,rgba(9,10,13,.83) 43%,rgba(9,10,13,.16) 100%),linear-gradient(0deg,#090a0d 0%,transparent 65%),url("${background}")`,
              }
            : undefined
        }
      >
        <div className={styles.detailCopy}>
          <Link href="/movies" className={styles.back}>
            <ArrowLeft size={16} /> Entertainment
          </Link>
          <span className={styles.eyebrow}>
            {kind === "tv" ? "SERIES" : "MOVIE"}
            {certificate ? ` · ${certificate}` : ""}
          </span>
          {logo?.file_path ? (
            <Image
              className={styles.titleLogo}
              src={image(logo.file_path, "original")}
              alt={title}
              width={480}
              height={180}
              unoptimized
            />
          ) : null}
          <h1 className={logo?.file_path ? styles.srOnly : undefined}>
            {title}
          </h1>
          {detail.tagline && <p className={styles.tagline}>{detail.tagline}</p>}
          <p className={styles.overview}>
            {detail.overview || "No description is available."}
          </p>
          <div className={styles.heroMeta}>
            <span>
              {(detail.release_date || detail.first_air_date || "").slice(0, 4)}
            </span>
            {certificate && <span>{certificate}</span>}
            {detail.vote_average ? (
              <span>★ {detail.vote_average.toFixed(1)}</span>
            ) : null}
            {detail.runtime ? (
              <span>
                {Math.floor(detail.runtime / 60)}h {detail.runtime % 60}m
              </span>
            ) : detail.episode_run_time?.[0] ? (
              <span>{detail.episode_run_time[0]} min episodes</span>
            ) : null}
          </div>
          {detail.genres?.length ? (
            <div className={styles.genreLine}>
              {detail.genres.map((genre) => (
                <span key={genre.id}>{genre.name}</span>
              ))}
            </div>
          ) : null}
          <div className={styles.heroActions}>
            {trailer && (
              <a
                className={styles.primaryAction}
                href={`https://www.youtube.com/watch?v=${encodeURIComponent(trailer.key)}`}
                target="_blank"
                rel="noreferrer"
              >
                <Play size={16} fill="currentColor" /> Watch trailer
              </a>
            )}
            <button
              className={styles.secondaryAction}
              onClick={toggleWatchlist}
            >
              {watchlist.includes(key) ? (
                <Check size={16} />
              ) : (
                <Plus size={16} />
              )}{" "}
              {watchlist.includes(key) ? "In My List" : "Add to My List"}
            </button>
          </div>
        </div>
        {detail.poster_path && (
          <Image
            className={styles.detailPoster}
            src={image(detail.poster_path, "w500")}
            alt={`${title} poster`}
            width={300}
            height={450}
            unoptimized
          />
        )}
      </div>
      <div className={`${styles.content} ${styles.detailContent}`}>
        {kind === "movie" && playback(`movie/${id}`, title)}
        <section className={styles.providerSection}>
          <div>
            <span className={styles.eyebrow}>LEGAL VIEWING OPTIONS</span>
            <h2>Where to watch</h2>
          </div>
          <p className={styles.note}>
            Metadata and episode listings are not playback sources. Watch
            through an official service listed for your region.
          </p>
          {providerGuide && available.length ? (
            <>
              <div className={styles.providerList}>
                {available.map((provider) => (
                  <a
                    href={providerGuide}
                    target="_blank"
                    rel="noreferrer"
                    key={provider.provider_id}
                    title={`View ${provider.provider_name} options`}
                  >
                    {provider.logo_path && image(provider.logo_path, "w92") ? (
                      <Image
                        src={image(provider.logo_path, "w92")}
                        alt=""
                        width={42}
                        height={42}
                        unoptimized
                      />
                    ) : (
                      provider.provider_name
                    )}
                    <span>{provider.provider_name}</span>
                  </a>
                ))}
              </div>
              <a
                className={styles.providerLink}
                href={providerGuide}
                target="_blank"
                rel="noreferrer"
              >
                See current options at the provider guide ↗
              </a>
            </>
          ) : (
            <p className={styles.note}>
              No provider listing was returned for {country}. Availability
              changes by region; check official services directly.
            </p>
          )}
        </section>
        {kind === "tv" && (
          <section className={styles.episodeSection}>
            <div className={styles.railHeading}>
              <div>
                <span className={styles.eyebrow}>EPISODES</span>
                <h2>Seasons and episodes</h2>
              </div>
              <label className={styles.seasonSelect}>
                Season{" "}
                <select
                  value={season}
                  onChange={(event) => setSeason(Number(event.target.value))}
                >
                  {detail.seasons
                    ?.filter((item) => item.season_number >= 0)
                    .map((item) => (
                      <option key={item.id} value={item.season_number}>
                        {item.name}
                      </option>
                    ))}
                </select>
              </label>
            </div>
            {episodeError && <p role="alert">{episodeError}</p>}
            {!episodeData && !episodeError && (
              <p role="status">Loading episodes…</p>
            )}
            <div className={styles.episodeList}>
              {episodeData?.episodes?.map((episode) => {
                const episodeKey = `${key}:s${season}:e${episode.episode_number}`;
                return (
                  <article className={styles.episode} key={episode.id}>
                    {episode.still_path ? (
                      <Image
                        src={image(episode.still_path, "w500")}
                        alt=""
                        width={250}
                        height={141}
                        unoptimized
                      />
                    ) : (
                      <div className={styles.episodePlaceholder}>
                        {season} · {episode.episode_number}
                      </div>
                    )}
                    <div className={styles.episodeCopy}>
                      <span className={styles.eyebrow}>
                        S{season} · E{episode.episode_number}
                        {episode.air_date ? ` · ${episode.air_date}` : ""}
                      </span>
                      <h3>{episode.name}</h3>
                      {playback(
                        `tv/${id}/${season}/${episode.episode_number}`,
                        `${title} · S${season} E${episode.episode_number} · ${episode.name}`,
                      )}
                      <p>
                        {episode.overview || "Episode synopsis unavailable."}
                      </p>
                      <span className={styles.episodeMeta}>
                        {episode.runtime
                          ? `${episode.runtime} min`
                          : "Runtime unavailable"}{" "}
                        ·{" "}
                        {watched.includes(episodeKey)
                          ? "Marked watched"
                          : "Not watched"}
                      </span>
                    </div>
                    <button
                      className={styles.watchToggle}
                      onClick={() =>
                        setWatched(
                          watched.includes(episodeKey)
                            ? watched.filter((item) => item !== episodeKey)
                            : [...watched, episodeKey],
                        )
                      }
                    >
                      {watched.includes(episodeKey)
                        ? "Watched"
                        : "Mark watched"}
                    </button>
                  </article>
                );
              })}
            </div>
          </section>
        )}
        {isOriginalSouthPark && (
          <section className={styles.official}>
            <h2>Official South Park viewing links</h2>
            <p>
              Availability, login, and age restrictions are set by South Park
              Studios.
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
        {detail.credits?.cast?.length ? (
          <section className={styles.castSection}>
            <h2>Cast</h2>
            <div className={styles.castList}>
              {detail.credits.cast.slice(0, 12).map((person) => (
                <div key={person.id}>
                  {person.profile_path ? (
                    <Image
                      src={image(person.profile_path, "w185")}
                      alt=""
                      width={72}
                      height={90}
                      unoptimized
                    />
                  ) : (
                    <div className={styles.castPlaceholder} />
                  )}
                  <strong>{person.name}</strong>
                  <span>{person.character}</span>
                </div>
              ))}
            </div>
          </section>
        ) : null}
        {trailer && (
          <section className={styles.trailerSection}>
            <h2>Official trailer</h2>
            <div className={styles.trailer}>
              <iframe
                src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(trailer.key)}`}
                title={`${title} official trailer`}
                loading="lazy"
                referrerPolicy="strict-origin-when-cross-origin"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                allowFullScreen
              />
            </div>
          </section>
        )}
        {detail.recommendations?.results?.length ? (
          <section className={styles.recommendations}>
            <h2>You may also like</h2>
            <div>
              {detail.recommendations.results.slice(0, 10).map((item) => (
                <Link key={item.id} href={`/movies/tmdb-${kind}-${item.id}`}>
                  {item.poster_path ? (
                    <Image
                      src={image(item.poster_path, "w342")}
                      alt=""
                      width={160}
                      height={240}
                      unoptimized
                    />
                  ) : (
                    <span>{item.title ?? item.name}</span>
                  )}
                  <small>{item.title ?? item.name}</small>
                </Link>
              ))}
            </div>
          </section>
        ) : null}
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
            Content metadata is informational and does not grant playback or
            distribution rights.
          </span>
        </footer>
      </div>
    </main>
  );
}
