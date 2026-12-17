"use client";
import { useEffect, useState, useRef } from "react";
import { RoomMessageReview } from "./room-message-review";
import { RoomTools } from "./room-tools";
import type { RoomInfo } from "@/lib/player-chat/room-types";
import styles from "./relationship-workspace.module.css";
type RoomRow = {
  cursor: number;
  id: string;
  name: string;
  owner: string;
  ownerName: string | null;
  visibility: string;
  description: string;
  category: string;
  memberLimit: number;
  archived: number;
  members: number;
  reports: number;
};
type AuditEvent = {
  id: number;
  actor: string;
  action: string;
  target: string;
  reason: string;
  created: number;
  result: string;
};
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
  if (!response.ok) throw new Error(data.error || "Workspace request failed.");
  return data;
}
export default function ModerationWorkspace({
  moderatorKey,
  mode,
}: {
  moderatorKey: string;
  mode: "rooms" | "audit";
}) {
  const [query, setQuery] = useState("");
  const [visibility, setVisibility] = useState("");
  const [rooms, setRooms] = useState<RoomRow[]>([]);
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [next, setNext] = useState<number | null>(null);
  const [cursors, setCursors] = useState<number[]>([]);
  const [info, setInfo] = useState<RoomInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");
  const [refresh, setRefresh] = useState(0);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    pending.current = controller;
    setBusy(false);
    api(
      moderatorKey,
      mode === "rooms" ? "admin-rooms" : "admin-audit",
      {},
      undefined,
      controller.signal,
    )
      .then((result) => {
        if (controller.signal.aborted) return;
        setRooms(result.rooms ?? []);
        setEvents(result.events ?? []);
        setNext(result.next);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => {
      controller.abort();
      pending.current?.abort();
      pending.current = null;
    };
  }, [moderatorKey, mode]);
  async function load(before?: number, history: number[] = []) {
    if (busy) return;
    setBusy(true);
    setError("");
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    try {
      const result = await api(
        moderatorKey,
        mode === "rooms" ? "admin-rooms" : "admin-audit",
        { query, visibility, before },
        undefined,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      setRooms(result.rooms ?? []);
      setEvents(result.events ?? []);
      setNext(result.next);
      setCursors(history);
      setFeedback("Workspace updated.");
    } catch (e) {
      if (!controller.signal.aborted) {
        setError((e as Error).message);
        setRooms([]);
        setEvents([]);
        setInfo(null);
      }
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  async function inspect(id: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    try {
      const result = await api(
        moderatorKey,
        "admin-room-inspect",
        {},
        id,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      setInfo(result.info);
      setFeedback("Room inspection opened. This access is audited.");
    } catch (e) {
      if (!controller.signal.aborted) {
        setError((e as Error).message);
        setInfo(null);
      }
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  async function roomAction(op: string, fields: Record<string, unknown> = {}) {
    if (op !== "room-manage")
      throw new Error(
        "This administrator inspector does not change personal room preferences or memberships.",
      );
    const result = await api(
      moderatorKey,
      "admin-room-action",
      { action: fields.action, settings: fields.settings },
      String(fields.room),
    );
    setInfo(result.info);
    setRefresh((r) => r + 1);
    return result as Record<string, unknown>;
  }
  return (
    <div className={styles.workspace}>
      <p className={styles.notice}>
        {mode === "rooms"
          ? "Authorized room review includes private and invite-only rooms. Every inspection is audited. Viewing a room here does not join it or change membership."
          : "Read-only community audit: policy changes, room moderation, relationship reviews and administrative access. Original legacy activity remains available in Activity. Logs cannot be edited here."}
      </p>
      <form
        className={styles.toolbar}
        onSubmit={(e) => {
          e.preventDefault();
          void load();
        }}
      >
        <label>
          {mode === "rooms"
            ? "Room name prefix or exact ID"
            : "Find text in action, actor, target or reason"}
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            maxLength={60}
          />
        </label>
        {mode === "rooms" && (
          <label>
            Room visibility
            <select
              value={visibility}
              onChange={(e) => setVisibility(e.target.value)}
            >
              <option value="">All visibilities</option>
              <option value="public">Public</option>
              <option value="private">Private</option>
              <option value="invite">Invite-only</option>
            </select>
          </label>
        )}
        <button disabled={busy}>Search / refresh</button>
      </form>
      {error && <p role="alert">{error}</p>}
      {feedback && <p role="status">{feedback}</p>}
      {busy && <p role="status">Loading…</p>}
      {mode === "rooms" ? (
        <div className={styles.split}>
          <div>
            <ul className={styles.list} aria-label="Administrative rooms">
              {rooms.map((r) => (
                <li key={r.id} className={styles.notice}>
                  <h3>{r.name}</h3>
                  <p>
                    {r.visibility} · {r.archived ? "Archived" : "Active"} ·{" "}
                    {r.members}/{r.memberLimit} members · {r.reports} pending
                    reports
                  </p>
                  <p>{r.description}</p>
                  <small className={styles.id}>
                    Owner: {r.ownerName ?? r.owner} · {r.id}
                  </small>
                  <button disabled={busy} onClick={() => void inspect(r.id)}>
                    Inspect {r.name}
                  </button>
                </li>
              ))}
            </ul>
            {!rooms.length && !busy && <p>No rooms match these filters.</p>}
          </div>
          <aside
            className={styles.sidebar}
            aria-label="Administrator room inspector"
          >
            {info ? (
              <>
                <h3>{info.room.name}</h3>
                <p>Platform administrator · access and actions are audited</p>
                <RoomMessageReview
                  key={info.room.id + "-messages"}
                  room={info.room.id}
                  request={(action, value) =>
                    api(moderatorKey, action, value, info.room.id)
                  }
                  changed={() => {
                    setRefresh((r) => r + 1);
                    void inspect(info.room.id);
                  }}
                />
                <RoomTools
                  key={info.room.id}
                  room={info.room}
                  inspection={info}
                  userId="key-administrator"
                  version={refresh}
                  request={roomAction}
                  changed={() => void load(cursors.at(-1), cursors)}
                  left={() => setInfo(null)}
                />
              </>
            ) : (
              <p>
                Select a room to review membership, settings, invitations,
                scoped restrictions, reports and moderation history.
              </p>
            )}
          </aside>
        </div>
      ) : (
        <ol className={styles.timeline} aria-label="Community audit events">
          {events.map((e) => (
            <li key={e.id}>
              <h3>{e.action.replaceAll("-", " ")}</h3>
              <p>
                {new Date(e.created).toLocaleString("en-US")} · Event {e.id}
              </p>
              <p>{e.reason}</p>
              <details>
                <summary>Actor, target and recorded state</summary>
                <p className={styles.id}>Actor: {e.actor}</p>
                <p className={styles.id}>Target: {e.target}</p>
                <pre
                  style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}
                >
                  {e.result}
                </pre>
              </details>
            </li>
          ))}
          {!events.length && !busy && (
            <li>No audit events match this filter.</li>
          )}
        </ol>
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
            Newer page
          </button>
        )}
        {next && (
          <button
            disabled={busy}
            onClick={() => void load(next, [...cursors, next])}
          >
            Older page
          </button>
        )}
      </div>
    </div>
  );
}
