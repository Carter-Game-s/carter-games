"use client";
import dynamic from "next/dynamic";
const RelationshipWorkspace = dynamic(
  () => import("./relationship-workspace"),
  { loading: () => <p role="status">Loading case relationship graph…</p> },
);
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  caseStatuses,
  caseEntityKinds,
  type ModerationCase,
  type CaseDetail,
} from "@/lib/player-chat/case-types";
import styles from "./relationship-workspace.module.css";
const label = (s: string) => s.replaceAll("-", " ");
async function api(
  key: string,
  action: string,
  value: unknown = {},
  target?: string,
  signal?: AbortSignal,
) {
  const response = await fetch("/api/player-chat", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Player-Moderator-Key": key.trim(),
    },
    body: JSON.stringify({ op: "admin", action, value, target }),
    signal,
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Case request failed.");
  return data;
}
export default function CaseWorkspace({
  moderatorKey,
  initialCaseId,
}: {
  moderatorKey: string;
  initialCaseId?: string;
}) {
  const [records, setRecords] = useState<ModerationCase[]>([]),
    [detail, setDetail] = useState<CaseDetail | null>(null),
    [query, setQuery] = useState(""),
    [status, setStatus] = useState(""),
    [next, setNext] = useState<number | null>(null),
    [cursors, setCursors] = useState<number[]>([]),
    [creating, setCreating] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [feedback, setFeedback] = useState("");
  const [showGraph, setShowGraph] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    pending.current = controller;
    api(moderatorKey, "case-list", {}, undefined, controller.signal)
      .then(async (result) => {
        setRecords(result.cases);
        setNext(result.next);
        if (initialCaseId) {
          const selected = await api(
            moderatorKey,
            "case-detail",
            {},
            initialCaseId,
            controller.signal,
          );
          setDetail(selected.detail);
        }
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => {
      controller.abort();
      pending.current?.abort();
    };
  }, [moderatorKey, initialCaseId]);
  async function perform(work: (signal: AbortSignal) => Promise<void>) {
    if (busy) return;
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError("");
    setFeedback("");
    try {
      await work(controller.signal);
    } catch (e) {
      if (!controller.signal.aborted) setError((e as Error).message);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  async function load(before?: number, history: number[] = []) {
    await perform(async (signal) => {
      const result = await api(
        moderatorKey,
        "case-list",
        { query, status, before },
        undefined,
        signal,
      );
      setRecords(result.cases);
      setNext(result.next);
      setCursors(history);
    });
  }
  async function inspect(id: string) {
    await perform(async (signal) => {
      setDetail(null);
      setShowGraph(false);
      const result = await api(moderatorKey, "case-detail", {}, id, signal);
      setDetail(result.detail);
      setCreating(false);
    });
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget,
      data = new FormData(form);
    const fields = Object.fromEntries(data.entries());
    await perform(async (signal) => {
      const result = await api(
        moderatorKey,
        creating ? "case-create" : "case-update",
        { ...fields, id: detail?.record.id, version: detail?.record.version },
        undefined,
        signal,
      );
      setDetail(result.detail);
      setCreating(false);
      const listing = await api(
        moderatorKey,
        "case-list",
        { query, status },
        undefined,
        signal,
      );
      setRecords(listing.cases);
      setNext(listing.next);
      setCursors([]);
      setFeedback("Case saved with an audit trail.");
    });
  }
  async function append(event: FormEvent<HTMLFormElement>, action: string) {
    event.preventDefault();
    if (!detail) return;
    const form = event.currentTarget,
      data = new FormData(form);
    await perform(async (signal) => {
      const result = await api(
        moderatorKey,
        action,
        { ...Object.fromEntries(data.entries()), id: detail.record.id },
        undefined,
        signal,
      );
      setDetail(result.detail);
      setRecords((old) =>
        old.map((record) =>
          record.id === result.detail.record.id ? result.detail.record : record,
        ),
      );
      form.reset();
      setFeedback(
        action === "case-note"
          ? "Internal note appended without overwriting other notes."
          : "Related evidence preserved and linked.",
      );
    });
  }
  return (
    <div className={styles.workspace}>
      <p className={styles.notice}>
        Restricted investigations workspace. Case access, updates, notes and
        evidence links are audited. Do not enter credentials, session tokens or
        unrelated personal information. Cases do not automatically impose
        sanctions or confirm account relationships.
      </p>
      <form
        className={styles.toolbar}
        onSubmit={(e) => {
          e.preventDefault();
          void load();
        }}
      >
        <label>
          Case title prefix or exact ID
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            maxLength={100}
          />
        </label>
        <label>
          Case status filter
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All statuses</option>
            {caseStatuses.map((s) => (
              <option value={s} key={s}>
                {label(s)}
              </option>
            ))}
          </select>
        </label>
        <button disabled={busy}>Search cases</button>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setCreating(true);
            setDetail(null);
          }}
        >
          Open investigation
        </button>
      </form>
      {error && <p role="alert">{error}</p>}
      {feedback && <p role="status">{feedback}</p>}
      {busy && <p role="status">Loading…</p>}
      <div className={styles.split}>
        <div>
          <ul className={styles.list} aria-label="Moderation cases">
            {records.map((c) => (
              <li className={styles.notice} key={c.id}>
                <h3>{c.title}</h3>
                <p>
                  {label(c.status)} · {c.priority} ·{" "}
                  {new Date(c.updated).toLocaleString("en-US")}
                </p>
                <small className={styles.id}>{c.id}</small>
                <button disabled={busy} onClick={() => void inspect(c.id)}>
                  Review {c.title}
                </button>
              </li>
            ))}
          </ul>
          {!records.length && !busy && (
            <p>No investigations match this view.</p>
          )}
          <div className={styles.toolbar}>
            {!!cursors.length && (
              <button
                disabled={busy}
                onClick={() => {
                  const history = cursors.slice(0, -1);
                  void load(history.at(-1), history);
                }}
              >
                Newer cases
              </button>
            )}
            {next && (
              <button
                disabled={busy}
                onClick={() => void load(next, [...cursors, next])}
              >
                Older cases
              </button>
            )}
          </div>
        </div>
        <aside className={styles.sidebar} aria-label="Moderation case details">
          {(creating || detail) && (
            <form
              className={styles.form}
              key={
                creating
                  ? "new"
                  : `${detail!.record.id}:${detail!.record.version}`
              }
              onSubmit={save}
            >
              <h3>
                {creating ? "New investigation" : "Investigation metadata"}
              </h3>
              <label>
                Case title
                <input
                  required
                  name="title"
                  minLength={5}
                  maxLength={100}
                  defaultValue={detail?.record.title}
                />
              </label>
              <label>
                Case description
                <textarea
                  required
                  name="description"
                  minLength={10}
                  maxLength={2000}
                  defaultValue={detail?.record.description}
                />
              </label>
              <label>
                Case priority
                <select
                  name="priority"
                  defaultValue={detail?.record.priority ?? "normal"}
                >
                  {["normal", "high", "urgent"].map((p) => (
                    <option key={p}>{p}</option>
                  ))}
                </select>
              </label>
              <label>
                Assigned moderator account ID
                <input
                  name="assignee"
                  maxLength={40}
                  defaultValue={detail?.record.assignee ?? ""}
                  placeholder="Optional; key-administrator or moderator ID"
                />
              </label>
              {!creating && (
                <>
                  <label>
                    Investigation status
                    <select name="status" defaultValue={detail!.record.status}>
                      {caseStatuses.map((s) => (
                        <option value={s} key={s}>
                          {label(s)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Resolution summary
                    <textarea
                      name="resolution"
                      maxLength={1500}
                      defaultValue={detail!.record.resolution}
                    />
                  </label>
                  <label>
                    Metadata change reason
                    <textarea
                      required
                      name="reason"
                      minLength={12}
                      maxLength={1000}
                    />
                  </label>
                  <p className={styles.id}>
                    Version {detail!.record.version}. Concurrent metadata edits
                    are rejected; reload before retrying.
                  </p>
                </>
              )}
              <button disabled={busy}>
                {creating ? "Create case" : "Save investigation"}
              </button>
            </form>
          )}
          {detail && (
            <>
              <button
                disabled={busy}
                onClick={() => void inspect(detail.record.id)}
              >
                Reload case
              </button>
              <form
                className={styles.form}
                onSubmit={(e) => void append(e, "case-note")}
              >
                <h3>Append an internal note</h3>
                <label>
                  Internal case note
                  <textarea
                    required
                    name="text"
                    minLength={3}
                    maxLength={2000}
                  />
                </label>
                <button disabled={busy}>Append note</button>
              </form>
              <form
                className={styles.form}
                onSubmit={(e) => void append(e, "case-link")}
              >
                <h3>Associate existing evidence</h3>
                <label>
                  Related record type
                  <select name="kind">
                    {caseEntityKinds.map((k) => (
                      <option value={k} key={k}>
                        {label(k)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Related record ID
                  <input required name="target" maxLength={80} />
                </label>
                <p className={styles.hint}>
                  Use the stable ID from the relevant user, room, report,
                  sanction or relationship. A bounded snapshot is retained even
                  if the source changes. Legacy warnings use the target account
                  ID.
                </p>
                <button disabled={busy}>Link evidence</button>
              </form>
              <h3>Related records ({detail.entities.length}/100)</h3>
              <ul className={styles.list}>
                {detail.entities.map((e) => (
                  <li key={e.id}>
                    <details>
                      <summary>
                        {label(e.kind)} · {e.target}
                      </summary>
                      <pre
                        style={{
                          whiteSpace: "pre-wrap",
                          overflowWrap: "anywhere",
                        }}
                      >
                        {e.snapshot}
                      </pre>
                      <small>
                        {new Date(e.created).toLocaleString("en-US")} ·{" "}
                        {e.actor}
                      </small>
                    </details>
                  </li>
                ))}
              </ul>
              <h3>Notes (latest 50)</h3>
              <ol className={styles.timeline}>
                {detail.notes.map((n) => (
                  <li key={n.id}>
                    <p>{n.text}</p>
                    <small>
                      {new Date(n.created).toLocaleString("en-US")} · {n.actor}
                    </small>
                  </li>
                ))}
              </ol>
              <h3>Case timeline (latest 50)</h3>
              <ol className={styles.timeline}>
                {detail.timeline.map((e) => (
                  <li key={e.id}>
                    <strong>{label(e.action)}</strong>
                    <p>{e.reason}</p>
                    <small>
                      {new Date(e.created).toLocaleString("en-US")} · {e.actor}
                    </small>
                    <details>
                      <summary>Recorded changes</summary>
                      <pre
                        style={{
                          whiteSpace: "pre-wrap",
                          overflowWrap: "anywhere",
                        }}
                      >
                        {e.result}
                      </pre>
                    </details>
                  </li>
                ))}
              </ol>
            </>
          )}
          {!creating && !detail && (
            <p>
              Select a case or open an investigation. Notes append independently
              so investigators cannot overwrite one another’s notes.
            </p>
          )}
        </aside>
      </div>
      {detail && (
        <>
          <button disabled={busy} onClick={() => setShowGraph((v) => !v)}>
            {showGraph
              ? "Hide case relationship graph"
              : "View case relationship graph"}
          </button>
          {showGraph && (
            <RelationshipWorkspace
              key={`${detail.record.id}:${detail.record.version}:${detail.entities.length}`}
              moderatorKey={moderatorKey}
              caseId={detail.record.id}
            />
          )}
        </>
      )}
    </div>
  );
}
