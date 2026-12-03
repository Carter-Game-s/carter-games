"use client";
import { useState, useEffect, useRef, useCallback } from "react";
import type { ExternalGameMetadata } from "@/games/types";
import { read, write } from "@/lib/storage";
function savedGame(slug: string) {
  return encodeURIComponent(
    JSON.stringify(read<Record<string, string>>(`game:${slug}:html-save`, {})),
  );
}
export function ExternalGamePlayer({
  metadata,
  packed,
  runtimeRevision,
  onReady,
}: {
  metadata: ExternalGameMetadata;
  packed: boolean;
  runtimeRevision?: string;
  onReady?: () => void;
}) {
  const [attempt, setAttempt] = useState(0);
  const retries = useRef(0);
  const acknowledged = useRef(false);
  const deliveryTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const frame = useRef<HTMLIFrameElement>(null);
  const readyRef = useRef(onReady);
  readyRef.current = onReady;
  const [save, setSave] = useState<string | null>(null);
  const check = useRef<AbortController | null>(null);
  const [status, setStatus] = useState<
    "loading" | "loaded" | "slow" | "retrying" | "error"
  >("loading");
  const reload = useCallback(() => {
    if (packed) setSave(savedGame(metadata.slug));
    acknowledged.current = false;
    setAttempt((value) => value + 1);
  }, [metadata.slug, packed]);
  useEffect(() => {
    if (packed) setSave(savedGame(metadata.slug));
  }, [metadata.slug, packed]);
  useEffect(() => {
    setStatus("loading");
    check.current = new AbortController();
    const timer = setTimeout(
      () => setStatus((s) => (s === "loading" ? "slow" : s)),
      packed ? 150000 : 12000,
    );
    return () => {
      clearTimeout(timer);
      clearTimeout(deliveryTimer.current);
      check.current?.abort();
    };
  }, [attempt, packed]);
  useEffect(() => {
    if (status === "loaded") readyRef.current?.();
  }, [status]);
  useEffect(() => {
    if (!packed) return;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    const message = (event: MessageEvent) => {
      if (
        event.source !== frame.current?.contentWindow ||
        event.origin !== "null"
      )
        return;
      if (event.data?.type === "orbit-game-ready") {
        acknowledged.current = true;
        clearTimeout(deliveryTimer.current);
        setStatus("loaded");
        return;
      }
      if (event.data?.type === "orbit-game-busy") {
        acknowledged.current = true;
        if (retryTimer) return;
        if (retries.current >= 2) {
          setStatus("error");
          return;
        }
        retries.current++;
        setStatus("retrying");
        retryTimer = setTimeout(
          reload,
          2000 * retries.current + Math.random() * 500,
        );
        return;
      }
      if (event.data?.type === "orbit-game-error") {
        acknowledged.current = true;
        setStatus("error");
      }
      if (event.data?.type !== "orbit-game-storage") return;
      const value: unknown = event.data.values;
      if (!value || typeof value !== "object" || Array.isArray(value)) return;
      const entries = Object.entries(value);
      if (
        entries.length > 1000 ||
        entries.some(
          ([key, entry]) => key.length > 1000 || typeof entry !== "string",
        )
      )
        return;
      if (JSON.stringify(value).length <= 128 * 1024)
        write(`game:${metadata.slug}:html-save`, value);
    };
    window.addEventListener("message", message);
    return () => {
      clearTimeout(retryTimer);
      window.removeEventListener("message", message);
    };
  }, [metadata.slug, packed, attempt, reload]);
  return (
    <section aria-label={metadata.title} className="w-full">
      <div className="game-toolbar">
        <h2>{metadata.title}</h2>
        <button
          onClick={() => {
            retries.current = 0;
            reload();
          }}
        >
          Reload game
        </button>
      </div>
      {status === "loading" && (
        <p className="game-loading" role="status">
          Loading game…
        </p>
      )}
      {status === "retrying" && (
        <p role="status">Other games are loading. Retrying shortly…</p>
      )}
      {status === "slow" && (
        <p role="status">
          Still loading. You can keep waiting or reload the game.
        </p>
      )}
      {status === "error" && (
        <p role="alert" className="error">
          The game could not load. Reload to try again.
        </p>
      )}
      {(!packed || save !== null) && (
        <iframe
          ref={frame}
          key={attempt}
          className="external-frame"
          src={
            packed
              ? `/api/offline-games/${metadata.slug}?delivery=2${runtimeRevision ? `&v=${runtimeRevision}` : ""}${attempt ? `&retry=${attempt}` : ""}#orbit-save=${save}`
              : `${metadata.sourcePath}index.html`
          }
          title={metadata.title}
          sandbox={
            packed ? "allow-scripts allow-pointer-lock" : "allow-scripts"
          }
          allow="autoplay; fullscreen"
          loading="eager"
          referrerPolicy="no-referrer"
          onLoad={() => {
            if (packed) {
              // An iframe load also fires for gateway error pages. Only our
              // runtime acknowledgement confirms a game document was delivered.
              if (!acknowledged.current) {
                clearTimeout(deliveryTimer.current);
                deliveryTimer.current = setTimeout(() => {
                  if (acknowledged.current) return;
                  if (retries.current >= 2) {
                    setStatus("error");
                    return;
                  }
                  retries.current++;
                  reload();
                }, 2500);
              }
              return;
            }
            const signal = check.current?.signal;
            void fetch(`${metadata.sourcePath}index.html`, {
              method: "HEAD",
              signal,
            })
              .then((response) => {
                if (!signal?.aborted)
                  setStatus(response.ok ? "loaded" : "error");
              })
              .catch(() => {
                if (!signal?.aborted) setStatus("error");
              });
          }}
          onError={() => setStatus("error")}
        />
      )}
      {packed && status === "loading" && (
        <p className="muted">
          Preparing the game file. Larger games take longer on the first visit.
        </p>
      )}
    </section>
  );
}
