"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import styles from "./warning-history.module.css";
type Notice = {
  id: number;
  reason: string;
  created: number;
  cleared: number | null;
  current: number;
  imported: number;
  issuer: string;
  clearedBy: string | null;
  actor?: string | null;
  clearActor?: string | null;
};
const issuer = (kind: string | null) =>
  kind === "administrator"
    ? "Administrator"
    : kind === "moderator"
      ? "Community moderator"
      : "Original issuer not recorded";
export default function WarningHistory({
  target,
  moderatorKey,
  version = 0,
}: {
  target?: string;
  moderatorKey?: string;
  version?: number;
}) {
  const [visible, setVisible] = useState(!target);
  const [rows, setRows] = useState<Notice[]>([]),
    [next, setNext] = useState<number | null>(null),
    [trail, setTrail] = useState<(number | undefined)[]>([]),
    [cursor, setCursor] = useState<number | undefined>();
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [refresh, setRefresh] = useState(0);
  const pending = useRef<AbortController | null>(null);
  const fetchPage = useCallback(
    async (before: number | undefined, signal: AbortSignal) => {
      const response = await fetch(
        target
          ? "/api/player-chat"
          : "/api/player-chat?my-warnings=1" +
              (before ? "&before=" + before : ""),
        target
          ? {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                "X-Player-Moderator-Key": moderatorKey?.trim() ?? "",
              },
              body: JSON.stringify({
                op: "admin",
                action: "warning-history",
                target,
                value: { before },
              }),
              signal,
            }
          : { signal, cache: "no-store" },
      );
      const result = await response.json();
      if (!response.ok)
        throw new Error(result.error || "Could not load warning history.");
      if (!Array.isArray(result.warnings))
        throw new Error("Warning history response is unavailable.");
      return result as { warnings: Notice[]; next: number | null };
    },
    [target, moderatorKey],
  );
  // Remount for identity/target changes; abort old private reads immediately.
  useEffect(() => {
    if (!visible) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError("");
    setRows([]);
    setTrail([]);
    setCursor(undefined);
    void fetchPage(undefined, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) {
          setRows(result.warnings);
          setNext(result.next);
        }
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false);
      });
    return () => {
      controller.abort();
      pending.current?.abort();
    };
  }, [fetchPage, version, refresh, visible]);
  async function load(before?: number, history: (number | undefined)[] = []) {
    if (busy) return;
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError("");
    setRows([]);
    try {
      const result = await fetchPage(before, controller.signal);
      if (!controller.signal.aborted) {
        setRows(result.warnings);
        setNext(result.next);
        setCursor(before);
        setTrail(history);
      }
    } catch (e) {
      if (!controller.signal.aborted) setError((e as Error).message);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  if (!visible)
    return (
      <button type="button" onClick={() => setVisible(true)}>
        Review warning history
      </button>
    );
  return (
    <section className={styles.panel} aria-label="Warning history" tabIndex={0}>
      <h3>Warning history</h3>
      {target && (
        <button
          type="button"
          onClick={() => {
            pending.current?.abort();
            setRows([]);
            setError("");
            setVisible(false);
          }}
        >
          Close warning history
        </button>
      )}
      <p>
        Current and earlier platform notices recorded since this history feature
        was introduced. Older overwritten notices cannot be recovered. These
        records do not by themselves add a restriction.
      </p>
      {busy && <p role="status">Loading warning history…</p>}
      {error && <p role="alert">{error}</p>}
      <ol>
        {rows.map((row) => (
          <li key={row.id}>
            <strong>
              {row.current
                ? "Current warning"
                : row.cleared
                  ? "Cleared warning"
                  : "Earlier warning"}
            </strong>
            <p>{row.reason}</p>
            <p>
              {new Date(row.created).toLocaleString("en-US")} ·{" "}
              {issuer(row.issuer)}
            </p>
            {row.imported === 1 && (
              <p>Preserved from the previous current-warning system.</p>
            )}
            {row.cleared !== null && (
              <p>
                Cleared {new Date(row.cleared).toLocaleString("en-US")} ·{" "}
                {issuer(row.clearedBy)}
              </p>
            )}
            {target && (
              <p>
                Record {row.id} · Issuer account: {row.actor ?? "not recorded"}
                {row.clearActor
                  ? " · Cleared by account: " + row.clearActor
                  : ""}
              </p>
            )}
          </li>
        ))}
      </ol>
      {!busy && !error && !rows.length && <p>No recorded warnings.</p>}
      <div className={styles.controls}>
        <button
          type="button"
          disabled={busy}
          onClick={() => setRefresh((n) => n + 1)}
        >
          Refresh warning history
        </button>
        <button
          type="button"
          disabled={busy || !trail.length}
          onClick={() => void load(trail.at(-1), trail.slice(0, -1))}
        >
          Newer warnings
        </button>
        <button
          type="button"
          disabled={busy || next === null}
          onClick={() => void load(next!, [...trail, cursor])}
        >
          Older warnings
        </button>
      </div>
    </section>
  );
}
