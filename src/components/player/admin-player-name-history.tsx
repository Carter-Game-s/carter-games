"use client";

import { useEffect, useState } from "react";
import styles from "./admin-player-restrictions.module.css";

type Entry = { name: string; changed: number };
const timestamp = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeStyle: "short",
});

export default function AdminPlayerNameHistory({
  target,
  moderatorKey,
}: {
  target: string;
  moderatorKey: string;
}) {
  const [history, setHistory] = useState<Entry[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    setHistory([]);
    setError("");
    setLoading(true);
    void fetch("/api/player-chat", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Player-Moderator-Key": moderatorKey,
      },
      body: JSON.stringify({
        op: "admin",
        action: "admin-player-name-history",
        target,
      }),
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok)
          throw new Error(result.error || "Name history unavailable.");
        if (controller.signal.aborted) return;
        setHistory(Array.isArray(result.history) ? result.history : []);
      })
      .catch((caught: unknown) => {
        if (!controller.signal.aborted)
          setError(
            caught instanceof Error
              ? caught.message
              : "Name history unavailable.",
          );
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [moderatorKey, target]);

  return (
    <section className={styles.section} aria-labelledby="name-history-heading">
      <h3 id="name-history-heading">Retained previous names</h3>
      {error && <p role="alert">{error}</p>}
      {loading && <p role="status">Loading retained names…</p>}
      {!loading && !error && history.length === 0 && (
        <p>No previous names are retained for this account.</p>
      )}
      <ol className={styles.list}>
        {history.map((entry, index) => (
          <li className={styles.item} key={`${entry.changed}-${index}`}>
            <strong>{entry.name}</strong>
            <small>{timestamp.format(entry.changed)}</small>
          </li>
        ))}
      </ol>
    </section>
  );
}
