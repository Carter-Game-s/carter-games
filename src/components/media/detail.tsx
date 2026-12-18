"use client";
import { useEffect, useRef, useState } from "react";
import { read, write } from "@/lib/storage";
import { useStorage } from "@/lib/storage/use-storage";
import type { MediaEntry, MediaVideo } from "@/lib/media/catalog";
import type { Progress } from "./library";
import styles from "./media.module.css";

function Video({
  video,
  mediaId,
  title,
}: {
  video: MediaVideo;
  mediaId: string;
  title: string;
}) {
  const [index, setIndex] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState("");
  const [buffering, setBuffering] = useState(false);
  const lastWrite = useRef(0);
  const element = useRef<HTMLVideoElement>(null);
  const source = video.sources[index];
  useEffect(() => {
    const player = element.current;
    if (!player || source.kind === "embed") return;
    let cleanup: (() => void) | undefined;
    let canceled = false;
    if (
      source.kind !== "hls" ||
      player.canPlayType("application/vnd.apple.mpegurl")
    ) {
      player.src = source.url;
    } else {
      void import("hls.js")
        .then(({ default: Hls }) => {
          if (canceled) return;
          if (!Hls.isSupported()) {
            setError("This browser cannot play this streaming format.");
            return;
          }
          const hls = new Hls({ maxBufferLength: 20 });
          cleanup = () => hls.destroy();
          hls.on(Hls.Events.ERROR, (_event, data) => {
            if (data.fatal && !canceled)
              setError("The stream stopped before playback could finish.");
          });
          hls.loadSource(source.url);
          hls.attachMedia(player);
        })
        .catch(() => {
          if (!canceled) setError("The streaming player could not start.");
        });
    }
    return () => {
      canceled = true;
      cleanup?.();
      player.removeAttribute("src");
      player.load();
    };
  }, [source, attempt]);
  function save(clear = false) {
    const player = element.current;
    if (!player || (!clear && player.currentTime < 1)) return;
    const values = read<Progress>("media-progress", {});
    if (clear || player.ended) delete values[mediaId];
    else {
      delete values[mediaId];
      values[mediaId] = Math.floor(player.currentTime);
    }
    write("media-progress", values);
  }
  return (
    <section className={styles.player} aria-label={`Watch ${title}`}>
      {video.sources.length > 1 && (
        <label>
          Video source{" "}
          <select
            value={index}
            onChange={(event) => {
              save();
              setError("");
              setBuffering(false);
              setIndex(Number(event.target.value));
            }}
          >
            {video.sources.map((item, i) => (
              <option value={i} key={i}>
                {item.label ?? `${i + 1} · ${item.kind.toUpperCase()}`}
              </option>
            ))}
          </select>
        </label>
      )}
      {source.kind === "embed" ? (
        <iframe
          src={source.url}
          title={title}
          loading="lazy"
          referrerPolicy="strict-origin-when-cross-origin"
          sandbox="allow-scripts allow-same-origin allow-presentation"
          allow="encrypted-media; fullscreen; picture-in-picture"
          allowFullScreen
        />
      ) : (
        <>
          <div className={styles.surface}>
            <video
              ref={element}
              controls
              playsInline
              preload="metadata"
              aria-label={title}
              crossOrigin={
                video.subtitles?.some((track) => track.url.startsWith("https:"))
                  ? "anonymous"
                  : undefined
              }
              onWaiting={(event) => setBuffering(!event.currentTarget.paused)}
              onPlaying={() => {
                setBuffering(false);
                setError("");
              }}
              onCanPlay={() => setBuffering(false)}
              onError={(event) => {
                const code = event.currentTarget.error?.code;
                if (code === 1) return;
                setBuffering(false);
                setError(
                  code === 2
                    ? "The connection to the video source was interrupted."
                    : code === 3
                      ? "The browser could not decode this video."
                      : "This video source is unavailable or unsupported.",
                );
              }}
              onLoadedMetadata={(event) => {
                const position = read<Progress>("media-progress", {})[mediaId];
                const player = event.currentTarget;
                if (position > 0 && position < player.duration - 5)
                  player.currentTime = position;
              }}
              onTimeUpdate={() => {
                if (Date.now() - lastWrite.current > 5000) {
                  lastWrite.current = Date.now();
                  save();
                }
              }}
              onSeeked={() => save()}
              onPause={() => {
                setBuffering(false);
                save();
              }}
              onEnded={() => save(true)}
            >
              {video.subtitles?.map((track) => (
                <track
                  key={track.url}
                  kind="subtitles"
                  label={track.label}
                  srcLang={track.language}
                  src={track.url}
                />
              ))}
            </video>
            {buffering && !error && (
              <span className={styles.buffering} role="status">
                Buffering video…
              </span>
            )}
          </div>
          <label>
            Playback speed{" "}
            <select
              defaultValue="1"
              onChange={(event) => {
                if (element.current)
                  element.current.playbackRate = Number(event.target.value);
              }}
            >
              {[0.5, 0.75, 1, 1.25, 1.5, 2].map((rate) => (
                <option key={rate} value={rate}>
                  {rate}×
                </option>
              ))}
            </select>
          </label>
        </>
      )}
      {error && (
        <div role="alert" className="error">
          {error}{" "}
          <button
            onClick={() => {
              setError("");
              setBuffering(false);
              setAttempt((value) => value + 1);
            }}
          >
            Retry video
          </button>
        </div>
      )}
    </section>
  );
}

function safeBackdrop(value: string) {
  if (
    value.startsWith("/media/") &&
    !value.includes("..") &&
    /^\/media\/[A-Za-z0-9._/-]+$/.test(value)
  )
    return `url("${value}")`;
  try {
    const url = new URL(value);
    if (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.port
    )
      return `url("${url.href}")`;
  } catch {
    // Omit invalid catalog artwork and keep the neutral surface.
  }
  return "none";
}

export function MediaDetail({
  entry,
  requestedSeason,
  requestedEpisode,
}: {
  entry: MediaEntry;
  requestedSeason: number;
  requestedEpisode: number;
}) {
  const [favorites, setFavorites] = useStorage<string[]>("media-favorites", []);
  const [watchlist, setWatchlist] = useStorage<string[]>("media-watchlist", []);
  const [seasonIndex, setSeason] = useState(() =>
    entry.kind === "show"
      ? Math.max(
          0,
          entry.seasons.findIndex((item) => item.number === requestedSeason),
        )
      : 0,
  );
  const [episodeIndex, setEpisode] = useState(() =>
    entry.kind === "show"
      ? Math.max(
          0,
          entry.seasons[seasonIndex].episodes.findIndex(
            (item) => item.number === requestedEpisode,
          ),
        )
      : 0,
  );
  const season = entry.kind === "show" ? entry.seasons[seasonIndex] : undefined;
  const episode = season?.episodes[episodeIndex];
  const video = entry.kind === "movie" ? entry.video : episode!;
  const id =
    season && episode
      ? `${entry.id}/${season.number}/${episode.number}`
      : entry.id;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(entry.released)
    ? new Date(`${entry.released}T00:00:00Z`).toLocaleDateString("en-US", {
        dateStyle: "long",
        timeZone: "UTC",
      })
    : entry.released;
  const favorite = favorites.includes(entry.id);
  const listed = watchlist.includes(entry.id);
  return (
    <section className={styles.localDetail}>
      <header
        className={styles.localHeader}
        style={{
          backgroundImage: `linear-gradient(90deg,#090a0d 0%,rgba(9,10,13,.83) 54%,rgba(9,10,13,.3) 100%),linear-gradient(0deg,#090a0d 0%,transparent 65%),${safeBackdrop(entry.poster)}`,
        }}
      >
        <span className={styles.eyebrow}>
          RIGHTS-REVIEWED {entry.kind === "show" ? "SERIES" : "FILM"}
        </span>
        <h1>{entry.title}</h1>
        <p className={styles.localMeta}>
          {date} · {entry.genres.join(" · ")} · {Math.round(video.runtime / 60)}{" "}
          min
        </p>
        <p className={styles.localSynopsis}>{entry.description}</p>
        <div className={styles.heroActions}>
          <button
            className={styles.secondaryAction}
            aria-pressed={favorite}
            onClick={() =>
              setFavorites(
                favorite
                  ? favorites.filter((id) => id !== entry.id)
                  : [...favorites, entry.id],
              )
            }
          >
            {favorite ? "Remove from favorites" : "Add to favorites"}
          </button>
          <button
            className={styles.secondaryAction}
            aria-pressed={listed}
            onClick={() =>
              setWatchlist(
                listed
                  ? watchlist.filter((id) => id !== entry.id)
                  : [...watchlist, entry.id],
              )
            }
          >
            {listed ? "Remove from watchlist" : "Add to watchlist"}
          </button>
        </div>
      </header>
      {entry.kind === "show" && season && (
        <div className={styles.episodeSection}>
          <div className={styles.filters}>
            <label>
              Season{" "}
              <select
                value={seasonIndex}
                onChange={(event) => {
                  setSeason(Number(event.target.value));
                  setEpisode(0);
                }}
              >
                {entry.seasons.map((item, i) => (
                  <option key={item.number} value={i}>
                    Season {item.number}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Episode{" "}
              <select
                value={episodeIndex}
                onChange={(event) => setEpisode(Number(event.target.value))}
              >
                {season.episodes.map((item, i) => (
                  <option key={item.number} value={i}>
                    {item.number} · {item.title}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <h2>{episode?.title ?? "Episodes"}</h2>
        </div>
      )}
      <Video
        key={id}
        mediaId={id}
        title={episode?.title ?? entry.title}
        video={video}
      />
      <p className={styles.localRights}>
        {entry.rights}{" "}
        <a className={styles.source} href={entry.reference}>
          Source and rights
        </a>
      </p>
    </section>
  );
}
