"use client";
import { useState } from "react";
import styles from "./relationship-workspace.module.css";

export default function PurgeWorkspace({
  moderatorKey,
  isAdmin,
}: {
  moderatorKey: string;
  isAdmin: boolean;
}) {
  const [scope, setScope] = useState("main"),
    [room, setRoom] = useState(""),
    [user, setUser] = useState("");
  const [from, setFrom] = useState(""),
    [to, setTo] = useState(""),
    [limit, setLimit] = useState(""),
    [reason, setReason] = useState("");
  const [preview, setPreview] = useState<{
      count: number;
      snapshot: string;
      signature: string;
    } | null>(null),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState("");
  const fields = {
    scope,
    ...(scope === "room" ? { room: room.trim() } : {}),
    ...(user.trim() ? { user: user.trim() } : {}),
    ...(from ? { from: new Date(from).getTime() } : {}),
    ...(to ? { to: new Date(to).getTime() } : {}),
    ...(limit ? { limit: Number(limit) } : {}),
    reason: reason.trim(),
  };
  const signature = JSON.stringify(fields);
  async function send(apply: boolean) {
    if (busy) return;
    if (
      apply &&
      (!preview ||
        preview.signature !== signature ||
        !window.confirm(
          `Purge ${preview.count} matching messages? This action removes them from chat.`,
        ))
    )
      return;
    setBusy(true);
    setNotice("");
    try {
      const response = await fetch("/api/player-chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Player-Moderator-Key": moderatorKey.trim(),
        },
        body: JSON.stringify({
          op: "admin",
          action: apply ? "purge-apply" : "purge-preview",
          value: {
            ...fields,
            ...(apply ? { confirm: true, snapshot: preview?.snapshot } : {}),
          },
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Purge request failed.");
      if (apply) {
        setPreview(null);
        setNotice(`Purged ${data.count} messages.`);
      } else {
        if (typeof data.snapshot !== "string")
          throw new Error("Invalid preview response.");
        setPreview({ count: data.count, snapshot: data.snapshot, signature });
        setNotice(
          `Preview: ${data.count} messages match. If matching messages change, preview again.`,
        );
      }
    } catch (e) {
      setPreview(null);
      setNotice((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className={styles.form}>
      <p>
        Preview matching messages before purging. Specify a stable player ID to
        restrict the action to one user. Moderators can select public rooms;
        private rooms and all-room purges require administrator access.
      </p>
      <label>
        Scope
        <select value={scope} onChange={(e) => setScope(e.target.value)}>
          <option value="main">Main chat</option>
          <option value="room">One room</option>
          {isAdmin && <option value="rooms">All rooms</option>}
        </select>
      </label>
      {scope === "room" && (
        <label>
          Room ID
          <input value={room} onChange={(e) => setRoom(e.target.value)} />
        </label>
      )}
      <label>
        Player ID (optional)
        <input value={user} onChange={(e) => setUser(e.target.value)} />
      </label>
      <label>
        From (local time, optional)
        <input
          type="datetime-local"
          value={from}
          onChange={(e) => setFrom(e.target.value)}
        />
      </label>
      <label>
        To (local time, optional)
        <input
          type="datetime-local"
          value={to}
          onChange={(e) => setTo(e.target.value)}
        />
      </label>
      <label>
        Last messages (optional, 1–5000)
        <input
          type="number"
          min="1"
          max="5000"
          value={limit}
          onChange={(e) => setLimit(e.target.value)}
        />
      </label>
      <label>
        Reason (at least 12 characters)
        <textarea
          maxLength={500}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </label>
      <button type="button" disabled={busy} onClick={() => void send(false)}>
        Preview purge
      </button>
      <button
        type="button"
        disabled={
          busy ||
          !preview ||
          preview.signature !== signature ||
          !preview.count ||
          reason.trim().length < 12
        }
        onClick={() => void send(true)}
      >
        Confirm purge
      </button>
      <p role="status">{notice}</p>
    </div>
  );
}
