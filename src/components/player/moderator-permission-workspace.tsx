"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  moderatorCapabilities,
  type ModeratorCapability,
} from "@/lib/player-chat/moderator-permission-types";
import styles from "./relationship-workspace.module.css";
type Staff = { id: string; name: string; role: string };
type Profile = {
  user: Staff;
  permissions: ModeratorCapability[];
  overrides: {
    permission: string;
    allowed: number;
    actor: string;
    reason: string;
    updated: number;
  }[];
  ready: boolean;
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
  const result = await response.json();
  if (!response.ok)
    throw new Error(result.error || "Permission request failed.");
  return result;
}
export default function ModeratorPermissionWorkspace({
  moderatorKey,
}: {
  moderatorKey: string;
}) {
  const [staff, setStaff] = useState<Staff[]>([]),
    [query, setQuery] = useState(""),
    [next, setNext] = useState<string | null>(null),
    [profile, setProfile] = useState<Profile | null>(null),
    [ready, setReady] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [status, setStatus] = useState("");
  const pending = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    pending.current = controller;
    setBusy(false);
    setProfile(null);
    setStaff([]);
    setReady(false);
    api(
      moderatorKey,
      "moderator-permission-roster",
      {},
      undefined,
      controller.signal,
    )
      .then((result) => {
        if (controller.signal.aborted) return;
        setStaff(result.moderators);
        setNext(result.next);
        setReady(result.ready);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => {
      controller.abort();
      pending.current?.abort();
      pending.current = null;
    };
  }, [moderatorKey]);
  async function perform(work: (signal: AbortSignal) => Promise<void>) {
    if (busy) return;
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError("");
    setStatus("");
    try {
      await work(controller.signal);
    } catch (e) {
      if (!controller.signal.aborted) setError((e as Error).message);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  async function load(before?: string) {
    await perform(async (signal) => {
      const result = await api(
        moderatorKey,
        "moderator-permission-roster",
        { query, before },
        undefined,
        signal,
      );
      if (signal.aborted) return;
      setStaff(result.moderators);
      setNext(result.next);
      setReady(result.ready);
    });
  }
  async function inspect(id: string) {
    await perform(async (signal) => {
      setProfile(null);
      const result = await api(
        moderatorKey,
        "moderator-permission-profile",
        {},
        id,
        signal,
      );
      if (signal.aborted) return;
      setProfile(result);
    });
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!profile) return;
    const data = new FormData(event.currentTarget);
    if (
      !window.confirm(
        "Change this moderator's server-enforced main-chat permissions?",
      )
    )
      return;
    await perform(async (signal) => {
      const result = await api(
        moderatorKey,
        "moderator-permission-set",
        {
          user: profile.user.id,
          permission: data.get("permission"),
          allowed:
            data.get("allowed") === "default"
              ? null
              : data.get("allowed") === "allow",
          reason: data.get("reason"),
        },
        undefined,
        signal,
      );
      if (signal.aborted) return;
      setProfile(result);
      setStatus("Permission saved and enforced on subsequent requests.");
    });
  }
  return (
    <div className={styles.workspace}>
      <p className={styles.notice}>
        Full-administrator controls for existing saved community moderators.
        These grants cover the existing main-chat moderation workspace and its
        public-room clear action. Room-owner/moderator grants remain separate.
        This does not grant administrator, private-room inspection, case,
        relationship-review or site-owner powers. Staff accounts remain
        protected from peer sanctions.
      </p>
      {!ready && (
        <p role="status">
          Permission editing is locked until a capability-enforcing production
          release has been verified. Existing moderation defaults remain
          enforced.
        </p>
      )}
      <form
        className={styles.toolbar}
        onSubmit={(e) => {
          e.preventDefault();
          void load();
        }}
      >
        <label>
          Moderator name prefix or exact ID
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            maxLength={60}
          />
        </label>
        <button disabled={busy}>Search moderators</button>
      </form>
      {error && <p role="alert">{error}</p>}
      {status && <p role="status">{status}</p>}
      {busy && <p role="status">Loading…</p>}
      <div className={styles.split}>
        <div>
          <ul className={styles.list} aria-label="Saved community moderators">
            {staff.map((s) => (
              <li className={styles.notice} key={s.id}>
                <strong>{s.name}</strong>
                <p className={styles.id}>{s.id}</p>
                <button disabled={busy} onClick={() => void inspect(s.id)}>
                  Permissions for {s.name}
                </button>
              </li>
            ))}
          </ul>
          {!staff.length && !busy && (
            <p>
              No saved community moderators match. Promote a saved account in
              Community before assigning these capabilities.
            </p>
          )}
          {next && (
            <button disabled={busy} onClick={() => void load(next)}>
              Next moderators
            </button>
          )}
        </div>
        <aside
          className={styles.sidebar}
          aria-label="Moderator capability details"
        >
          {profile ? (
            <>
              <h3>{profile.user.name}</h3>
              <p className={styles.id}>{profile.user.id}</p>
              <ul className={styles.list}>
                {moderatorCapabilities.map(([cap, label]) => {
                  const override = profile.overrides.find(
                    (r) => r.permission === cap,
                  );
                  return (
                    <li key={cap}>
                      <strong>
                        {profile.permissions.includes(cap)
                          ? "Allowed"
                          : "Denied"}
                      </strong>{" "}
                      · {label}
                      <small className={styles.id}>
                        {" "}
                        {override ? "Individual override" : "Role default"}
                      </small>
                      {override && (
                        <details>
                          <summary>Current override decision</summary>
                          <p>{override.reason}</p>
                          <small>
                            {new Date(override.updated).toLocaleString("en-US")}{" "}
                            · {override.actor}
                          </small>
                        </details>
                      )}
                    </li>
                  );
                })}
              </ul>
              <form className={styles.form} onSubmit={save}>
                <label>
                  Moderator capability
                  <select name="permission" disabled={!profile.ready || busy}>
                    {moderatorCapabilities.map(([cap, label]) => (
                      <option key={cap} value={cap}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Capability decision
                  <select name="allowed" disabled={!profile.ready || busy}>
                    <option value="deny">Deny</option>
                    <option value="allow">Allow</option>
                    <option value="default">Restore role default</option>
                  </select>
                </label>
                <label>
                  Permission change reason
                  <textarea
                    required
                    name="reason"
                    minLength={12}
                    maxLength={500}
                    disabled={!profile.ready || busy}
                  />
                </label>
                <button disabled={!profile.ready || busy}>
                  Save moderator permission
                </button>
              </form>
              <p className={styles.hint}>
                A dashboard denial blocks all administrative requests for that
                moderator. Demotion removes access regardless of stored
                overrides. Existing screens update after Refresh; every request
                is checked against current server state.
              </p>
            </>
          ) : (
            <p>
              Select a moderator to inspect actual capabilities and recorded
              override decisions.
            </p>
          )}
        </aside>
      </div>
    </div>
  );
}
