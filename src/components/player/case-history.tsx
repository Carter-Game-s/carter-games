"use client";
import { useState } from "react";
import type { CaseHistoryItem } from "@/lib/player-chat/case-types";
import styles from "./relationship-workspace.module.css";
export function CaseHistory({
  kind,
  initial,
  next: initialNext,
  request,
}: {
  kind: "notes" | "timeline";
  initial: CaseHistoryItem[];
  next: number | null;
  request: (
    before?: number,
  ) => Promise<{ items: CaseHistoryItem[]; next: number | null }>;
}) {
  const [items, setItems] = useState(initial),
    [next, setNext] = useState(initialNext);
  const [cursor, setCursor] = useState<number | undefined>(),
    [trail, setTrail] = useState<(number | undefined)[]>([]);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const name = kind === "notes" ? "Case notes" : "Case timeline";
  async function load(before?: number, history: (number | undefined)[] = []) {
    if (busy) return;
    setBusy(true);
    setError("");
    setItems([]);
    try {
      const page = await request(before);
      setItems(page.items);
      setNext(page.next);
      setCursor(before);
      setTrail(history);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section aria-label={name}>
      <h3>{name}</h3>
      <p>50 entries per page · Newest first</p>
      {error && <p role="alert">{error}</p>}
      {busy && <p role="status">Loading {name.toLowerCase()}…</p>}
      <ol className={styles.timeline} aria-label={name + " entries"}>
        {items.map((item) => (
          <li key={item.id}>
            {"action" in item ? (
              <>
                <strong>{item.action.replaceAll("-", " ")}</strong>
                <p>{item.reason}</p>
              </>
            ) : (
              <p>{item.text}</p>
            )}
            <small>
              {new Date(item.created).toLocaleString("en-US")} · {item.actor} ·
              Entry {item.id}
            </small>
            {"result" in item && (
              <details>
                <summary>Recorded changes</summary>
                <pre
                  style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}
                >
                  {item.result}
                </pre>
              </details>
            )}
          </li>
        ))}
      </ol>
      {!busy && !error && !items.length && (
        <p>No {kind} entries on this page.</p>
      )}
      <div className={styles.actions}>
        <button
          type="button"
          disabled={busy || cursor === undefined}
          onClick={() => void load()}
        >
          Latest {kind}
        </button>
        <button
          type="button"
          disabled={busy || !trail.length}
          onClick={() => void load(trail.at(-1), trail.slice(0, -1))}
        >
          Newer {kind}
        </button>
        <button
          type="button"
          disabled={busy || next === null}
          onClick={() => void load(next!, [...trail, cursor])}
        >
          Older {kind}
        </button>
      </div>
    </section>
  );
}
