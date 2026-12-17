"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import styles from "./admin-player-restrictions.module.css";

type Restriction = {
  id: string;
  kind: string;
  scope: string;
  rooms: string;
  reason: string;
  actor: string;
  created: number;
  expires: number | null;
  revoked: number | null;
  revoker: string | null;
  revocationReason: string | null;
  authority: string;
};
type Cursor = { created: number; id: string };
const timestamp = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeStyle: "short",
});

export default function AdminPlayerRestrictions({
  target,
  moderatorKey,
}: {
  target: string;
  moderatorKey: string;
}) {
  const [rows, setRows] = useState<Restriction[]>([]);
  const [next, setNext] = useState<Cursor | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [asOf, setAsOf] = useState(0);
  const activeRequest = useRef<AbortController | null>(null);

  const load = useCallback(
    async (before?: Cursor) => {
      activeRequest.current?.abort();
      const controller = new AbortController();
      activeRequest.current = controller;
      setBusy(true);
      setError("");
      try {
        const response = await fetch("/api/player-chat", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Player-Moderator-Key": moderatorKey,
          },
          body: JSON.stringify({
            op: "admin",
            action: "admin-player-restrictions",
            target,
            value: before ? { before } : {},
          }),
          cache: "no-store",
          signal: controller.signal,
        });
        const result = await response.json();
        if (!response.ok)
          throw new Error(result.error || "Restriction history unavailable.");
        setRows((current) =>
          before && Array.isArray(result.restrictions)
            ? [...current, ...result.restrictions]
            : Array.isArray(result.restrictions)
              ? result.restrictions
              : [],
        );
        setNext(result.next ?? null);
        if (typeof result.asOf === "number") setAsOf(result.asOf);
      } catch (caught) {
        if (!controller.signal.aborted)
          setError(
            (caught as Error).message || "Restriction history unavailable.",
          );
      } finally {
        if (activeRequest.current === controller) {
          activeRequest.current = null;
          if (!controller.signal.aborted) setBusy(false);
        }
      }
    },
    [moderatorKey, target],
  );

  useEffect(() => {
    setRows([]);
    setNext(null);
    void load();
    return () => activeRequest.current?.abort();
  }, [load, reload]);

  return (
    <section className={styles.section} aria-labelledby="restriction-history">
      <div className={styles.heading}>
        <h3 id="restriction-history">Restriction history</h3>
        <button
          type="button"
          onClick={() => setReload((value) => value + 1)}
          disabled={busy}
        >
          Refresh
        </button>
      </div>
      {busy && rows.length === 0 && <p role="status">Loading history…</p>}
      {error && <p role="alert">{error}</p>}
      {!busy && !error && rows.length === 0 && (
        <p>No platform or room restrictions recorded for this account.</p>
      )}
      <ol className={styles.list}>
        {rows.map((row) => {
          let rooms: string[] = [];
          try {
            const parsed: unknown = JSON.parse(row.rooms);
            if (Array.isArray(parsed))
              rooms = parsed.filter(
                (room): room is string => typeof room === "string",
              );
          } catch {
            rooms = [];
          }
          const active = !row.revoked && (!row.expires || row.expires > asOf);
          return (
            <li className={styles.item} key={row.id}>
              <div className={styles.heading}>
                <strong>
                  {row.kind} · {row.scope}
                </strong>
                <span>
                  {active ? "Active" : row.revoked ? "Revoked" : "Expired"}
                </span>
              </div>
              <p>{row.reason}</p>
              <small>
                Issued {timestamp.format(row.created)} by {row.actor} ·{" "}
                {row.authority} authority
                {row.expires
                  ? ` · Expires ${timestamp.format(row.expires)}`
                  : " · No expiration"}
                {rooms.length ? ` · Rooms: ${rooms.join(", ")}` : ""}
              </small>
              {row.revoked && (
                <small>
                  Revoked {timestamp.format(row.revoked)} by{" "}
                  {row.revoker || "unknown"}
                  {row.revocationReason ? ` · ${row.revocationReason}` : ""}
                </small>
              )}
            </li>
          );
        })}
      </ol>
      {next && (
        <button type="button" disabled={busy} onClick={() => void load(next)}>
          {busy ? "Loading…" : "Load older restrictions"}
        </button>
      )}
    </section>
  );
}
