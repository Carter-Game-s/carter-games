"use client";
import { useState } from "react";
import styles from "./relationship-workspace.module.css";
type Message = {
  id: number;
  user: string;
  name: string;
  text: string;
  created: number;
  hiddenAt: number | null;
  hiddenBy: string | null;
};
export function RoomMessageReview({
  room,
  request,
  changed,
}: {
  room: string;
  request: (action: string, value: unknown) => Promise<Record<string, unknown>>;
  changed: () => void;
}) {
  const [reason, setReason] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [selected, setSelected] = useState<number[]>([]);
  const [cursor, setCursor] = useState<number | undefined>();
  const [next, setNext] = useState<number | null>(null);
  const [trail, setTrail] = useState<(number | undefined)[]>([]);
  const [opened, setOpened] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  async function load(before?: number, history: (number | undefined)[] = []) {
    if (busy) return;
    setBusy(true);
    setError("");
    setNote("");
    // Remove old private content before attempting a fresh authorization check.
    setMessages([]);
    setSelected([]);
    setOpened(false);
    try {
      const result = await request("admin-room-messages", { before, reason });
      setMessages(result.messages as Message[]);
      setNext(result.next as number | null);
      setCursor(before);
      setTrail(history);
      setOpened(true);
      setNote("Message review loaded. This access is audited.");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    if (busy || !selected.length || reason.trim().length < 12) return;
    if (
      !window.confirm(
        `Remove ${selected.length} selected room messages? Original evidence and audit records are retained.`,
      )
    )
      return;
    setBusy(true);
    setError("");
    try {
      await request("admin-room-action", {
        action: "delete-messages",
        settings: { messages: selected, reason },
      });
      // Explicitly reauthorize and audit the evidence view after a write.
      const result = await request("admin-room-messages", {
        before: cursor,
        reason,
      });
      setMessages(result.messages as Message[]);
      setNext(result.next as number | null);
      setSelected([]);
      setNote("Selected room messages removed; evidence retained.");
      changed();
    } catch (e) {
      setError((e as Error).message);
      setMessages([]);
      setOpened(false);
      setSelected([]);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className={styles.form} aria-label="Room message review">
      <h4>Message review</h4>
      <p>
        Full administrator review can include private-room content. State the
        reason for access. Removed messages remain labeled evidence.
      </p>
      <label>
        Message review reason
        <textarea
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          minLength={12}
          maxLength={500}
          rows={2}
          disabled={busy}
        />
      </label>
      <div className={styles.actions}>
        <button
          type="button"
          disabled={busy || reason.trim().length < 12}
          onClick={() => void load()}
        >
          Review room messages
        </button>
        {opened && (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setMessages([]);
              setSelected([]);
              setOpened(false);
              setNote("");
            }}
          >
            Close message review
          </button>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      {note && <p role="status">{note}</p>}
      {opened && (
        <>
          <p>{selected.length}/50 selected · Latest 35 messages per page</p>
          <button
            type="button"
            disabled={busy || !selected.length || reason.trim().length < 12}
            onClick={() => void remove()}
          >
            Remove selected room messages
          </button>
          <ol className={styles.timeline} aria-label="Reviewed room messages">
            {messages.map((message) => (
              <li key={message.id}>
                <label className={styles.check} style={{ minHeight: 44 }}>
                  <input
                    type="checkbox"
                    aria-label={`Select reviewed message ${message.id}`}
                    checked={selected.includes(message.id)}
                    disabled={
                      busy ||
                      message.hiddenAt !== null ||
                      (!selected.includes(message.id) && selected.length >= 50)
                    }
                    onChange={(e) =>
                      setSelected((ids) =>
                        e.target.checked
                          ? [...ids, message.id]
                          : ids.filter((id) => id !== message.id),
                      )
                    }
                  />
                  {message.name} · Message {message.id}
                </label>
                <p>
                  {new Date(message.created).toLocaleString("en-US")} · Account{" "}
                  {message.user}
                </p>
                {message.hiddenAt !== null && (
                  <p>
                    <strong>Removed from chat</strong> ·{" "}
                    {new Date(message.hiddenAt).toLocaleString("en-US")} ·
                    Moderator {message.hiddenBy}
                  </p>
                )}
                <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
                  {message.text}
                </p>
              </li>
            ))}
          </ol>
          {!messages.length && <p>No messages in this page.</p>}
          <div className={styles.actions}>
            <button
              type="button"
              disabled={busy || !trail.length || reason.trim().length < 12}
              onClick={() => void load(trail.at(-1), trail.slice(0, -1))}
            >
              Newer room messages
            </button>
            <button
              type="button"
              disabled={busy || next === null || reason.trim().length < 12}
              onClick={() => void load(next!, [...trail, cursor])}
            >
              Older room messages
            </button>
          </div>
        </>
      )}
      <small>Room {room}</small>
    </section>
  );
}
