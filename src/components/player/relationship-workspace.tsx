"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  evidenceKinds,
  relationshipStatuses,
  type RelationshipGraph,
  type RelationshipAccount,
  type RelationshipDetail,
} from "@/lib/player-chat/relationship-types";
import { relationshipLayout, relationshipPath } from "./relationship-layout";
import styles from "./relationship-workspace.module.css";

const date = (value: number | null) =>
  value === null
    ? "Unknown (legacy account)"
    : new Date(value).toLocaleString("en-US");
const label = (value: string) => value.replaceAll("-", " ");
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
  const result = await response.json();
  if (!response.ok) {
    const error = new Error(
      result.error || "Relationship request failed.",
    ) as Error & { status: number };
    error.status = response.status;
    throw error;
  }
  return result;
}
const empty: RelationshipGraph = {
  edges: [],
  nodes: [],
  next: null,
  counts: {
    pending: 0,
    suspected: 0,
    confirmed: 0,
    insufficient: 0,
    dismissed: 0,
  },
  asOf: 0,
};
export default function RelationshipWorkspace({
  moderatorKey,
  caseId,
  onOpenCase,
}: {
  moderatorKey: string;
  caseId?: string;
  onOpenCase?: (id: string) => void;
}) {
  const [graph, setGraph] = useState<RelationshipGraph>(empty);
  const [status, setStatus] = useState("");
  const [accountFilter, setAccountFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [results, setResults] = useState<RelationshipAccount[]>([]);
  const [focus, setFocus] = useState("");
  const [selected, setSelected] = useState("");
  const [profile, setProfile] = useState<RelationshipAccount | null>(null);
  const [detail, setDetail] = useState<RelationshipDetail | null>(null);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");
  const [busy, setBusy] = useState(false);
  const [hidden, setHidden] = useState<string[]>([]);
  const [view, setView] = useState({ x: 0, y: 0, width: 1040, height: 600 });
  const [first, setFirst] = useState("");
  const [second, setSecond] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const drag = useRef<{
    x: number;
    y: number;
    vx: number;
    vy: number;
    pointer: number;
  } | null>(null);
  const pending = useRef<AbortController | null>(null);

  function fail(reason: unknown) {
    setError((reason as Error).message);
    if ((reason as Error & { status?: number }).status === 403) {
      setGraph(empty);
      setDetail(null);
      setResults([]);
      setSelected("");
    }
  }
  useEffect(() => {
    const controller = new AbortController();
    api(
      moderatorKey,
      "relationship-graph",
      { caseId },
      undefined,
      controller.signal,
    )
      .then((result) => {
        setGraph(result.graph);
        const layout = relationshipLayout(
          result.graph.nodes,
          result.graph.edges,
        );
        setView({ x: 0, y: 0, width: layout.width, height: layout.height });
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => {
      controller.abort();
      pending.current?.abort();
    };
  }, [moderatorKey, caseId]);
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
      if (!controller.signal.aborted) fail(e);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  async function load(
    nextStatus = status,
    account = focus,
    append = false,
    before?: number,
  ) {
    await perform(async (signal) => {
      const result = await api(
        moderatorKey,
        "relationship-graph",
        { status: nextStatus, account, before, caseId },
        undefined,
        signal,
      );
      setGraph((old) =>
        append
          ? {
              ...result.graph,
              edges: [
                ...new Map(
                  [...old.edges, ...result.graph.edges].map((e) => [e.id, e]),
                ).values(),
              ].slice(-120),
              nodes: [
                ...new Map(
                  [...old.nodes, ...result.graph.nodes].map((n) => [n.id, n]),
                ).values(),
              ].slice(-200),
            }
          : result.graph,
      );
      setHidden([]);
      if (!append) {
        setSelected("");
        setDetail(null);
        const layout = relationshipLayout(
          result.graph.nodes,
          result.graph.edges,
        );
        setView({ x: 0, y: 0, width: layout.width, height: layout.height });
      }
      setFeedback("Relationship records loaded.");
    });
  }
  const nodes = graph.nodes.filter(
    (n) =>
      !hidden.includes(n.id) &&
      (accountFilter === "all" ||
        (accountFilter === "sanctioned"
          ? n.sanctions > 0
          : accountFilter === "banned"
            ? n.banned > 0
            : accountFilter === "registered"
              ? n.registered > 0
              : !n.registered)),
  );
  const visible = new Set(nodes.map((n) => n.id));
  const edges = graph.edges.filter(
    (e) =>
      visible.has(e.first) &&
      visible.has(e.second) &&
      (!status || e.status === status),
  );
  const layout = relationshipLayout(nodes, edges);
  const chosen =
    (profile?.id === selected ? profile : null) ||
    graph.nodes.find((n) => n.id === selected) ||
    results.find((n) => n.id === selected);
  function fit() {
    setView({ x: 0, y: 0, width: layout.width, height: layout.height });
  }
  function zoom(factor: number) {
    setView((v) => {
      const width = Math.min(5000, Math.max(150, v.width * factor)),
        height = (width * v.height) / v.width;
      return {
        x: v.x + (v.width - width) / 2,
        y: v.y + (v.height - height) / 2,
        width,
        height,
      };
    });
  }
  function selectAccount(id: string) {
    if (busy) return;
    setSelected(id);
    setDetail(null);
    setProfile(null);
    void perform(async (signal) => {
      const result = await api(
        moderatorKey,
        "relationship-account",
        {},
        id,
        signal,
      );
      setProfile(result.account);
    });
  }
  function inspect(id: string) {
    void perform(async (signal) => {
      const result = await api(
        moderatorKey,
        "relationship-detail",
        {},
        id,
        signal,
      );
      setDetail(result.detail);
      setSelected("");
    });
  }
  async function saveReview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!detail) return;
    const data = new FormData(event.currentTarget);
    await perform(async (signal) => {
      const result = await api(
        moderatorKey,
        "relationship-review",
        {
          id: detail.relationship.id,
          version: detail.relationship.version,
          status: data.get("status"),
          confidence: data.get("confidence"),
          evidence: data.get("evidence"),
          notes: data.get("notes"),
          reason: data.get("reason"),
          acknowledge: data.get("acknowledge") === "on",
        },
        undefined,
        signal,
      );
      setDetail(result.detail);
      setGraph((g) => ({
        ...g,
        counts: {
          ...g.counts,
          [detail.relationship.status]:
            g.counts[detail.relationship.status] -
            1 +
            Number(
              result.detail.relationship.status === detail.relationship.status,
            ),
          ...(result.detail.relationship.status !== detail.relationship.status
            ? {
                [result.detail.relationship.status]:
                  g.counts[
                    result.detail.relationship.status as keyof typeof g.counts
                  ] + 1,
              }
            : {}),
        },
        edges: g.edges.map((e) =>
          e.id === result.detail.relationship.id
            ? result.detail.relationship
            : e,
        ),
      }));
      setFeedback("Human review saved. No sanctions were transferred.");
    });
  }
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    await perform(async (signal) => {
      const result = await api(
        moderatorKey,
        "relationship-create",
        {
          first,
          second,
          classification: data.get("classification"),
          evidence: data.get("evidence"),
          notes: data.get("notes"),
          acknowledge: data.get("acknowledge") === "on",
        },
        undefined,
        signal,
      );
      const updated = await api(
        moderatorKey,
        "relationship-graph",
        {},
        undefined,
        signal,
      );
      setGraph(updated.graph);
      setDetail(result.detail);
      setSelected("");
      setStatus("");
      setFocus("");
      setCreateOpen(false);
      setFeedback("Relationship submitted as pending review.");
    });
  }
  return (
    <div className={styles.workspace} ref={container}>
      <p className={styles.notice}>
        Restricted human-review workspace. Suspected relationships are
        unconfirmed. Shared school networks or devices do not prove common
        ownership. No fingerprinting, IP-based associations, or automatic
        sanctions.
      </p>
      <div className={styles.counts}>
        {relationshipStatuses.map((s) => (
          <span key={s}>
            {label(s)}: <strong>{graph.counts[s]}</strong>
          </span>
        ))}
      </div>
      {!caseId && (
        <>
          <form
            className={styles.toolbar}
            onSubmit={(e) => {
              e.preventDefault();
              void perform(async (signal) => {
                const result = await api(
                  moderatorKey,
                  "relationship-search",
                  { query: search },
                  undefined,
                  signal,
                );
                setResults(result.accounts);
                setFeedback(
                  result.accounts.length
                    ? "Choose an account below."
                    : "No matching accounts.",
                );
              });
            }}
          >
            <label>
              Account name or stable ID
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                minLength={2}
                maxLength={60}
                placeholder="Current or retained name / ID prefix"
              />
            </label>
            <button disabled={busy || search.trim().length < 2}>
              Find accounts
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => setCreateOpen((v) => !v)}
            >
              Document relationship
            </button>
          </form>
        </>
      )}
      {!!results.length && (
        <ul className={styles.results} aria-label="Account search results">
          {results.map((n) => (
            <li key={n.id}>
              <button
                onClick={() => {
                  selectAccount(n.id);
                }}
              >
                {n.name}
              </button>
              <small>{n.id}</small>
              <button
                disabled={busy}
                onClick={() => {
                  setFocus(n.id);
                  void load(status, n.id);
                }}
              >
                Open cluster
              </button>
              <button
                onClick={() => {
                  setFirst(n.id);
                  setCreateOpen(true);
                }}
              >
                Use first
              </button>
              <button
                onClick={() => {
                  setSecond(n.id);
                  setCreateOpen(true);
                }}
              >
                Use second
              </button>
            </li>
          ))}
        </ul>
      )}
      {createOpen && (
        <form className={styles.form} onSubmit={create}>
          <h3>Document first-party evidence</h3>
          <label>
            First account ID
            <input
              required
              value={first}
              minLength={36}
              maxLength={36}
              onChange={(e) => setFirst(e.target.value)}
            />
          </label>
          <label>
            Second account ID
            <input
              required
              value={second}
              minLength={36}
              maxLength={36}
              onChange={(e) => setSecond(e.target.value)}
            />
          </label>
          <label>
            Evidence classification
            <select name="classification">
              {evidenceKinds.map((k) => (
                <option key={k} value={k}>
                  {label(k)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Supporting evidence
            <textarea
              required
              name="evidence"
              minLength={20}
              maxLength={1500}
              placeholder="Document a relevant first-party report, explicit link or reviewed continuity. Do not include passwords, IP addresses or unrelated personal information."
            />
          </label>
          <label>
            Internal notes
            <textarea name="notes" maxLength={1500} />
          </label>
          <label className={styles.check}>
            <input required type="checkbox" name="acknowledge" />I have
            meaningful, legitimate evidence. Shared infrastructure alone is not
            evidence, and this record does not justify transferring sanctions.
          </label>
          <button disabled={busy}>Submit for human review</button>
        </form>
      )}
      <div className={styles.toolbar}>
        <label>
          Relationship status
          <select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              void load(e.target.value);
            }}
            disabled={busy}
          >
            <option value="">All statuses</option>
            {relationshipStatuses.map((s) => (
              <option key={s} value={s}>
                {label(s)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Account status
          <select
            value={accountFilter}
            onChange={(e) => setAccountFilter(e.target.value)}
          >
            <option value="all">All accounts</option>
            <option value="sanctioned">Active sanctions</option>
            <option value="banned">Legacy access ban</option>
            <option value="registered">Registered</option>
            <option value="guest">Guest</option>
          </select>
        </label>
        <button
          disabled={busy}
          onClick={() => {
            setFocus("");
            void load(status, "");
          }}
        >
          All clusters
        </button>
        <button disabled={busy} onClick={() => void load()}>
          Refresh graph
        </button>
        <button onClick={fit}>Fit to view</button>
        <button aria-label="Zoom in" onClick={() => zoom(0.8)}>
          +
        </button>
        <button aria-label="Zoom out" onClick={() => zoom(1.25)}>
          −
        </button>
        <button
          onClick={async () => {
            try {
              if (document.fullscreenElement) await document.exitFullscreen();
              else if (container.current?.requestFullscreen)
                await container.current.requestFullscreen();
              else setError("Fullscreen is unavailable in this browser.");
            } catch (error) {
              fail(error);
            }
          }}
        >
          Fullscreen
        </button>
        <button
          onClick={() => {
            setHidden([]);
            fit();
          }}
        >
          Restore branches
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {feedback && <p role="status">{feedback}</p>}
      {busy && <p role="status">Loading…</p>}
      <div className={styles.legend}>
        <span data-status="confirmed">Solid green: confirmed</span>
        <span data-status="suspected">Dashed amber: suspected</span>
        <span data-status="pending">Dotted blue: pending review</span>
        <span data-status="insufficient">Gray: insufficient evidence</span>
        <span data-status="dismissed">Faded: dismissed</span>
      </div>
      <div className={styles.split}>
        <div>
          <svg
            className={styles.graph}
            viewBox={`${view.x} ${view.y} ${view.width} ${view.height}`}
            role="group"
            aria-label="Account relationship graph"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.target !== e.currentTarget) return;
              const delta = view.width / 10;
              if (
                ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(
                  e.key,
                )
              ) {
                e.preventDefault();
                setView((v) => ({
                  ...v,
                  x:
                    v.x +
                    (e.key === "ArrowLeft"
                      ? -delta
                      : e.key === "ArrowRight"
                        ? delta
                        : 0),
                  y:
                    v.y +
                    (e.key === "ArrowUp"
                      ? -delta
                      : e.key === "ArrowDown"
                        ? delta
                        : 0),
                }));
              }
            }}
            onPointerDown={(e) => {
              if (e.target !== e.currentTarget) return;
              drag.current = {
                x: e.clientX,
                y: e.clientY,
                vx: view.x,
                vy: view.y,
                pointer: e.pointerId,
              };
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => {
              const start = drag.current;
              if (!start) return;
              const rect = e.currentTarget.getBoundingClientRect();
              const scale = Math.max(
                view.width / rect.width,
                view.height / rect.height,
              );
              setView((v) => ({
                ...v,
                x: start.vx - (e.clientX - start.x) * scale,
                y: start.vy - (e.clientY - start.y) * scale,
              }));
            }}
            onPointerUp={() => {
              drag.current = null;
            }}
            onPointerCancel={() => {
              drag.current = null;
            }}
          >
            {edges.map((edge) => {
              const a = layout.positions.get(edge.first)!,
                b = layout.positions.get(edge.second)!;
              return (
                <g
                  key={edge.id}
                  role="button"
                  tabIndex={0}
                  aria-label={`${label(edge.status)} relationship ${graph.nodes.find((n) => n.id === edge.first)?.name} and ${graph.nodes.find((n) => n.id === edge.second)?.name}`}
                  onClick={() => inspect(edge.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      inspect(edge.id);
                    }
                  }}
                  className={styles.edge}
                  data-status={edge.status}
                >
                  <path d={relationshipPath(a, b)} className={styles.hit} />
                  <path d={relationshipPath(a, b)} />
                  <title>
                    {label(edge.status)} — select to review evidence
                  </title>
                </g>
              );
            })}
            {nodes.map((node) => {
              const pos = layout.positions.get(node.id)!;
              return (
                <g
                  key={node.id}
                  transform={`translate(${pos.x} ${pos.y})`}
                  role="button"
                  tabIndex={0}
                  aria-label={`Account ${node.name}`}
                  aria-pressed={selected === node.id}
                  onClick={() => selectAccount(node.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      selectAccount(node.id);
                    }
                  }}
                  className={styles.node}
                >
                  <title>{`Stable ID: ${node.id}. Created: ${date(node.created)}. Relationship reviews: ${[...new Set(graph.edges.filter((e) => e.first === node.id || e.second === node.id).map((e) => e.status))].join(", ") || "None"}.`}</title>
                  <rect width={210} height={90} rx={10} />
                  <text x={12} y={24}>
                    {node.name}
                  </text>
                  <text x={12} y={44} className={styles.small}>
                    {node.id.slice(0, 18)}…
                  </text>
                  <text x={12} y={65} className={styles.small}>
                    {node.sanctions} active sanctions · {node.warning} active
                    warning
                  </text>
                  <text x={12} y={81} className={styles.small}>
                    {node.registered ? "Registered" : "Guest"}
                    {node.cases ? ` · ${node.cases} cases` : ""}
                    {node.banned ? " · Banned" : ""}
                  </text>
                </g>
              );
            })}
          </svg>
          {!nodes.length && (
            <p>
              No relationship records match this view. Documented relationships
              will appear here; no automatic associations are created.
            </p>
          )}
          <p className={styles.hint}>
            Drag the background to pan, or focus it and use arrow keys. Select
            an account or connection to inspect. Layout layers do not imply
            original or primary accounts. Showing {edges.length} relationships /{" "}
            {nodes.length} accounts; at most 120 relationships and 200 accounts
            in memory.
          </p>
          {graph.next && (
            <button
              disabled={busy}
              onClick={() => void load(status, focus, true, graph.next!)}
            >
              Load older relationships
            </button>
          )}
          <ul className={styles.list} aria-label="Accessible relationship list">
            {edges.map((e) => (
              <li key={e.id}>
                <button disabled={busy} onClick={() => inspect(e.id)}>
                  {graph.nodes.find((n) => n.id === e.first)?.name} ↔{" "}
                  {graph.nodes.find((n) => n.id === e.second)?.name} ·{" "}
                  {label(e.status)}
                </button>
              </li>
            ))}
          </ul>
        </div>
        <aside className={styles.sidebar} aria-label="Relationship details">
          {chosen && (
            <>
              <h3>{chosen.name}</h3>
              <p className={styles.id}>{chosen.id}</p>
              <dl>
                <dt>Retained display names</dt>
                <dd>
                  {chosen.previousNames?.length ? (
                    <details>
                      <summary>
                        {chosen.previousNames.length} recent changes
                      </summary>
                      <ul>
                        {chosen.previousNames.map((change, i) => (
                          <li key={`${change.changed}:${i}`}>
                            {change.name} · {date(change.changed)}
                          </li>
                        ))}
                      </ul>
                    </details>
                  ) : (
                    "No retained changes"
                  )}
                  <p className={styles.hint}>
                    Last 20 changes, up to 90 days. Earlier names were not
                    backfilled.
                  </p>
                </dd>
                <dt>Created</dt>
                <dd>{date(chosen.created)}</dd>
                <dt>Account status</dt>
                <dd>
                  {chosen.banned
                    ? "Legacy access ban"
                    : chosen.sanctions
                      ? "Restricted"
                      : "No active sanctions"}
                </dd>
                <dt>Active sanctions (all scopes)</dt>
                <dd>{chosen.sanctions}</dd>
                <dt>Active cases</dt>
                <dd>{chosen.cases ?? 0}</dd>
                <dt>Current warning</dt>
                <dd>{chosen.warning ? "Yes" : "None"}</dd>
              </dl>
              <button
                disabled={busy}
                onClick={() => {
                  setFocus(chosen.id);
                  void load(status, chosen.id, true);
                }}
              >
                Expand account connections
              </button>
              <button
                onClick={() =>
                  setHidden(
                    edges
                      .filter(
                        (e) => e.first === chosen.id || e.second === chosen.id,
                      )
                      .map((e) => (e.first === chosen.id ? e.second : e.first)),
                  )
                }
              >
                Collapse adjacent branches
              </button>
              <button
                onClick={() => {
                  setFirst(chosen.id);
                  setCreateOpen(true);
                }}
              >
                Use as first account
              </button>
            </>
          )}
          {detail && (
            <>
              <h3>Relationship evidence</h3>
              {!!detail.cases?.length && (
                <section>
                  <h4>Associated cases</h4>
                  {detail.cases.map((c) => (
                    <p key={c.id}>
                      {onOpenCase ? (
                        <button onClick={() => onOpenCase(c.id)}>
                          {c.title}
                        </button>
                      ) : (
                        c.title
                      )}{" "}
                      · {label(c.status)}
                    </p>
                  ))}
                </section>
              )}
              {!detail.relationship.evidence && (
                <p>
                  Evidence retention period expired. Add current evidence before
                  a new review.
                </p>
              )}
              <p className={styles.id}>{detail.relationship.id}</p>
              <p>
                {label(detail.relationship.classification)} ·{" "}
                {label(detail.relationship.status)}
              </p>
              <p>
                Recorded {date(detail.relationship.created)}. Reviewed by{" "}
                {detail.relationship.reviewer ?? "Not yet reviewed"}.
              </p>
              <form
                className={styles.form}
                key={`${detail.relationship.id}:${detail.relationship.version}`}
                onSubmit={saveReview}
              >
                <label>
                  Review status
                  <select
                    name="status"
                    defaultValue={detail.relationship.status}
                  >
                    {relationshipStatuses.map((s) => (
                      <option key={s} value={s}>
                        {label(s)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Confidence
                  <select
                    name="confidence"
                    defaultValue={detail.relationship.confidence}
                  >
                    {["low", "medium", "high"].map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Reviewed evidence
                  <textarea
                    name="evidence"
                    required
                    minLength={20}
                    maxLength={1500}
                    defaultValue={detail.relationship.evidence}
                  />
                </label>
                <label>
                  Internal notes
                  <textarea
                    name="notes"
                    maxLength={1500}
                    defaultValue={detail.relationship.notes}
                  />
                </label>
                <label>
                  Review reason
                  <textarea
                    required
                    name="reason"
                    minLength={12}
                    maxLength={1000}
                  />
                </label>
                <label className={styles.check}>
                  <input required type="checkbox" name="acknowledge" />I
                  reviewed the evidence. Suspected relationships are not
                  established facts; sanctions require independent
                  justification.
                </label>
                <button disabled={busy}>Save human review</button>
              </form>
              <h4>Review timeline (latest 50)</h4>
              <ol className={styles.timeline}>
                {detail.history.map((h) => (
                  <li key={h.id}>
                    <strong>{label(h.status)}</strong> · {date(h.created)}
                    <p>{h.reason}</p>
                    <details>
                      <summary>Reviewed evidence / actor</summary>
                      <p>{h.evidence}</p>
                      <p>{h.actor}</p>
                    </details>
                  </li>
                ))}
              </ol>
            </>
          )}
          {!chosen && !detail && (
            <p>
              Select an account or relationship. Evidence is available only to
              authorized administrators; every access is audited.
            </p>
          )}
        </aside>
      </div>
    </div>
  );
}
