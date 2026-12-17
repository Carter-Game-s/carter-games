"use client";
import { useEffect, useState, type FormEvent } from "react";
import {
  roomPermissions,
  type PublicRoom,
  type RoomInfo,
} from "@/lib/player-chat/room-types";
import styles from "./player.module.css";
type RequestAction = (
  op: string,
  fields?: Record<string, unknown>,
) => Promise<Record<string, unknown>>;
export function RoomTools({
  room,
  userId,
  version,
  request,
  changed,
  left,
  inspection,
}: {
  room: PublicRoom;
  userId: string;
  version: number;
  request: RequestAction;
  changed: () => void;
  left: () => void;
  inspection?: RoomInfo;
}) {
  const [open, setOpen] = useState(false),
    [info, setInfo] = useState<RoomInfo | null>(inspection ?? null),
    [error, setError] = useState(""),
    [status, setStatus] = useState(""),
    [busy, setBusy] = useState(false),
    [reason, setReason] = useState(""),
    [target, setTarget] = useState(""),
    [invite, setInvite] = useState(""),
    [inviteMinutes, setInviteMinutes] = useState("1440"),
    [inviteUses, setInviteUses] = useState("10"),
    [operation, setOperation] = useState("mute"),
    [bulkOperation, setBulkOperation] = useState("mute"),
    [duration, setDuration] = useState("15"),
    [roomDuration, setRoomDuration] = useState("15"),
    [slowInterval, setSlowInterval] = useState("10"),
    [bulkTargets, setBulkTargets] = useState<string[]>([]),
    [permission, setPermission] = useState<string>("send"),
    [allowed, setAllowed] = useState(true);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    async function load() {
      if (inspection) return inspection;
      const response = await fetch(
        `/api/player-chat?info=${encodeURIComponent(room.id)}`,
        { signal: controller.signal, cache: "no-store" },
      );
      const body = await response.json();
      if (!response.ok)
        throw new Error(body.error || "Room information unavailable.");
      return body.info as RoomInfo;
    }
    void load()
      .then((value) => {
        if (!controller.signal.aborted) setInfo(value);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => controller.abort();
  }, [open, room.id, version, inspection]);
  const can = (value: string) =>
    info?.permissions.includes(value as (typeof roomPermissions)[number]);
  const needsReason = [
    "settings",
    "mute",
    "ban",
    "kick",
    "moderators",
    "invite",
    "manage-invites",
    "pause",
    "slow",
    "reports",
    "delete-messages",
    "pin",
  ].some(can);
  const operations = [
    ...(can("mute") ? ["mute"] : []),
    ...(can("ban") ? ["ban"] : []),
    ...(can("kick") ? ["kick"] : []),
    ...(can("moderators") ? ["moderator", "member"] : []),
    ...(room.owner === userId || inspection ? ["transfer"] : []),
  ];
  const selectedOperation = operations.includes(operation)
    ? operation
    : (operations[0] ?? "");
  const canMakePermanent = room.owner === userId || Boolean(inspection);
  const restrictionMinutes = duration === "permanent" ? null : Number(duration);
  const roomDurationLabel =
    roomDuration === "60"
      ? "1 hour"
      : roomDuration === "360"
        ? "6 hours"
        : roomDuration === "1440"
          ? "1 day"
          : roomDuration === "10080"
            ? "7 days"
            : `${roomDuration} minutes`;
  async function manage(
    action: string,
    settings: Record<string, unknown> = {},
  ) {
    if (busy) return;
    setBusy(true);
    setError("");
    setStatus("");
    try {
      const result = await request("room-manage", {
        room: room.id,
        action,
        settings: { reason, ...settings },
      });
      setInfo(result.info as RoomInfo | null);
      setStatus("Room updated.");
      changed();
      if (action === "delete") left();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function preference(settings: Record<string, unknown>) {
    try {
      await request("room-preference", { room: room.id, settings });
      changed();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function membership() {
    setError("");
    try {
      await request(room.memberRole ? "room-leave" : "room-join", {
        room: room.id,
      });
      changed();
      if (room.memberRole) left();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  function quickModerate(
    action: "mute" | "kick" | "ban",
    id: string,
    name: string,
  ) {
    if (busy || reason.trim().length < 3) return;
    const duration =
      action === "kick" ? "5-minute rejoin restriction" : "15 minutes";
    if (!window.confirm(`${action} ${name} in this room for ${duration}?`))
      return;
    void manage(action, {
      target: id,
      ...(action === "mute" || action === "ban" ? { minutes: 15 } : {}),
    });
  }
  async function bulkModerate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !info || !reason.trim() || bulkTargets.length === 0) return;
    if (
      !window.confirm(
        `Apply ${bulkOperation}${bulkOperation === "kick" ? "" : ` for ${duration === "permanent" ? "permanently" : `${duration} minutes}`}`} to ${bulkTargets.length} selected room members? Each action will be checked and recorded separately.`,
      )
    )
      return;
    setBusy(true);
    setError("");
    let completed = 0;
    const failures: string[] = [];
    try {
      for (const target of bulkTargets) {
        try {
          const result = await request("room-manage", {
            room: room.id,
            action: bulkOperation,
            settings: {
              reason: reason.trim(),
              target,
              ...(bulkOperation === "mute" || bulkOperation === "ban"
                ? { minutes: restrictionMinutes }
                : {}),
            },
          });
          if (result.info) setInfo(result.info as RoomInfo);
          completed++;
        } catch {
          failures.push(target);
        }
      }
      setBulkTargets([]);
      setStatus(
        failures.length
          ? `${completed} actions applied; ${failures.length} failed. Refresh the member list and review permissions.`
          : `${completed} room actions applied and audited.`,
      );
      changed();
    } finally {
      setBusy(false);
    }
  }
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    if (
      info?.room.visibility !== "public" &&
      data.get("visibility") === "public" &&
      !window.confirm(
        "Make this room and its existing messages publicly accessible?",
      )
    )
      return;
    void manage("settings", {
      name: data.get("name"),
      description: data.get("description"),
      rules: data.get("rules"),
      visibility: data.get("visibility"),
      category: data.get("category"),
      icon: data.get("icon"),
      memberLimit: Number(data.get("memberLimit")),
    });
  }
  return (
    <details
      name="community-tools"
      className={styles.roomTools}
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>Room information &amp; controls</summary>
      <div className={styles.roomToolsBody}>
        <p>
          <strong>{room.name}</strong> ·{" "}
          {room.visibility === "invite" ? "Invite-only" : room.visibility}{" "}
          {room.archived ? "· Archived" : ""}
        </p>
        {room.description && <p>{room.description}</p>}
        {room.rules && (
          <p>
            <strong>Room rules</strong> {room.rules}
          </p>
        )}
        {!inspection && (
          <>
            <div className={styles.roomActions}>
              <button
                type="button"
                disabled={busy || room.owner === userId}
                onClick={() => void membership()}
              >
                {room.memberRole ? "Leave room" : "Join room"}
              </button>
              <button
                type="button"
                onClick={() => void preference({ favorite: !room.favorite })}
              >
                {room.favorite ? "Unfavorite" : "Favorite room"}
              </button>
              <button
                type="button"
                onClick={() => void preference({ notify: !room.notify })}
              >
                {room.notify
                  ? "Mute room notifications"
                  : "Enable room notifications"}
              </button>
            </div>
          </>
        )}
        {error && <p role="alert">{error}</p>}
        {status && <p role="status">{status}</p>}
        {!info && <p role="status">Loading room information…</p>}
        {info && (
          <>
            {info.pinned && (
              <p>
                <strong>Pinned · {info.pinned.name}</strong> {info.pinned.text}
              </p>
            )}
            <h3>
              Members · {info.members.length}/{room.memberLimit}
            </h3>
            <ul className={styles.roomMembers}>
              {info.members.map((m) => (
                <li key={m.id}>
                  <span>
                    {m.online ? "●" : "○"} {m.name}
                  </span>
                  <small>{m.role}</small>
                  {m.id !== room.owner &&
                    m.id !== userId &&
                    (can("mute") || can("kick") || can("ban")) && (
                      <div className={styles.roomMemberActions}>
                        {can("mute") && (
                          <button
                            type="button"
                            aria-label={`Mute ${m.name} for 15 minutes`}
                            disabled={busy || reason.trim().length < 3}
                            onClick={() => quickModerate("mute", m.id, m.name)}
                          >
                            Mute 15m
                          </button>
                        )}
                        {can("kick") && (
                          <button
                            type="button"
                            aria-label={`Kick ${m.name}`}
                            disabled={busy || reason.trim().length < 3}
                            onClick={() => quickModerate("kick", m.id, m.name)}
                          >
                            Kick
                          </button>
                        )}
                        {can("ban") && (
                          <button
                            type="button"
                            aria-label={`Ban ${m.name} for 15 minutes`}
                            disabled={busy || reason.trim().length < 3}
                            onClick={() => quickModerate("ban", m.id, m.name)}
                          >
                            Ban 15m
                          </button>
                        )}
                      </div>
                    )}
                </li>
              ))}
            </ul>
            {(can("mute") || can("kick") || can("ban")) && (
              <form
                className={styles.roomModerationBulk}
                onSubmit={bulkModerate}
              >
                <h3>Bulk member moderation</h3>
                <p>
                  Select up to 10 members. The server checks every action
                  against the room and platform permissions; each successful
                  action is recorded independently.
                </p>
                <div className={styles.roomModerationTargets}>
                  {info.members
                    .filter((m) => m.id !== room.owner && m.id !== userId)
                    .map((m) => (
                      <label key={m.id}>
                        <input
                          type="checkbox"
                          checked={bulkTargets.includes(m.id)}
                          disabled={
                            busy ||
                            (!bulkTargets.includes(m.id) &&
                              bulkTargets.length >= 10)
                          }
                          onChange={(event) =>
                            setBulkTargets((current) =>
                              event.target.checked
                                ? [...current, m.id]
                                : current.filter((id) => id !== m.id),
                            )
                          }
                        />
                        {m.name}
                      </label>
                    ))}
                </div>
                <label>
                  Action for selected members
                  <select
                    value={bulkOperation}
                    onChange={(event) => setBulkOperation(event.target.value)}
                  >
                    {can("mute") && (
                      <option value="mute">Mute 15 minutes</option>
                    )}
                    {can("kick") && (
                      <option value="kick">
                        Kick, block rejoin for 5 minutes
                      </option>
                    )}
                    {can("ban") && <option value="ban">Ban 15 minutes</option>}
                  </select>
                </label>
                {bulkOperation !== "kick" && (
                  <label>
                    Restriction duration
                    <select
                      aria-label="Bulk restriction duration"
                      value={duration}
                      onChange={(event) => setDuration(event.target.value)}
                    >
                      <option value="5">5 minutes</option>
                      <option value="15">15 minutes</option>
                      <option value="60">1 hour</option>
                      <option value="360">6 hours</option>
                      <option value="1440">1 day</option>
                      <option value="10080">7 days</option>
                      {canMakePermanent && (
                        <option value="permanent">Permanent</option>
                      )}
                    </select>
                  </label>
                )}
                <button
                  disabled={
                    busy ||
                    bulkTargets.length === 0 ||
                    reason.trim().length < 3 ||
                    !["mute", "kick", "ban"].some(
                      (action) => action === bulkOperation && can(action),
                    )
                  }
                >
                  Apply to {bulkTargets.length || "selected"}
                </button>
              </form>
            )}
            {needsReason && (
              <label>
                Reason for moderation or settings changes
                <input
                  aria-label="Room action reason"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  minLength={3}
                  maxLength={500}
                />
              </label>
            )}
            {can("settings") && (
              <form onSubmit={save}>
                <h3>Room settings</h3>
                <label>
                  Name
                  <input
                    name="name"
                    defaultValue={info.room.name}
                    minLength={3}
                    maxLength={24}
                    required
                  />
                </label>
                <label>
                  Description
                  <input
                    name="description"
                    defaultValue={info.room.description}
                    maxLength={300}
                  />
                </label>
                <label>
                  Rules
                  <textarea
                    name="rules"
                    defaultValue={info.room.rules}
                    maxLength={1500}
                  />
                </label>
                <label>
                  Visibility
                  <select name="visibility" defaultValue={info.room.visibility}>
                    <option value="public">Public</option>
                    {(info.privateRoomsEnabled ||
                      info.room.visibility !== "public") && (
                      <>
                        <option value="private">Private</option>
                        <option value="invite">Invite-only</option>
                      </>
                    )}
                  </select>
                </label>
                <label>
                  Category
                  <select name="category" defaultValue={info.room.category}>
                    {["general", "games", "movies", "music", "study"].map(
                      (v) => (
                        <option key={v}>{v}</option>
                      ),
                    )}
                  </select>
                </label>
                <label>
                  Icon
                  <select name="icon" defaultValue={info.room.icon}>
                    {["chat", "games", "movies", "music", "study"].map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Member limit
                  <input
                    type="number"
                    name="memberLimit"
                    min={2}
                    max={200}
                    defaultValue={info.room.memberLimit}
                  />
                </label>
                <button disabled={busy || reason.trim().length < 3}>
                  Save room settings
                </button>
                {(room.owner === userId || inspection) && (
                  <div className={styles.roomActions}>
                    <button
                      type="button"
                      disabled={busy || reason.trim().length < 3}
                      onClick={() => {
                        if (
                          window.confirm(
                            room.archived
                              ? "Reopen this room?"
                              : "Archive this room and pause posting?",
                          )
                        )
                          void manage(room.archived ? "unarchive" : "archive");
                      }}
                    >
                      {room.archived ? "Reopen room" : "Archive room"}
                    </button>
                    <button
                      type="button"
                      disabled={busy || reason.trim().length < 3}
                      onClick={() => {
                        if (
                          window.confirm(
                            "Delete this room from discovery? Its history and moderation records will be retained.",
                          )
                        )
                          void manage("delete");
                      }}
                    >
                      Delete room
                    </button>
                  </div>
                )}
              </form>
            )}
            {(can("invite") || can("manage-invites")) && (
              <section>
                <h3>Invitations</h3>
                {!inspection && can("invite") && (
                  <>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        setError("");
                        try {
                          const result = await request("room-invite", {
                            room: room.id,
                            settings: {
                              minutes: Number(inviteMinutes),
                              uses: Number(inviteUses),
                            },
                          });
                          setInvite(
                            new URL(
                              `/#roomInvite=${(result.invite as { token: string }).token}`,
                              window.location.origin,
                            ).toString(),
                          );
                          const expiry =
                            inviteMinutes === "60"
                              ? "1 hour"
                              : inviteMinutes === "10080"
                                ? "7 days"
                                : "24 hours";
                          setStatus(
                            `Invitation valid for ${expiry} and ${inviteUses} new members.`,
                          );
                          changed();
                        } catch (e) {
                          setError((e as Error).message);
                        } finally {
                          setBusy(false);
                        }
                      }}
                    >
                      Create invitation
                    </button>
                    <label>
                      Invitation expires after
                      <select
                        aria-label="Invitation expiry"
                        value={inviteMinutes}
                        disabled={busy}
                        onChange={(event) =>
                          setInviteMinutes(event.target.value)
                        }
                      >
                        <option value="60">1 hour</option>
                        <option value="1440">24 hours</option>
                        <option value="10080">7 days</option>
                      </select>
                    </label>
                    <label>
                      Maximum new members
                      <select
                        aria-label="Invitation maximum uses"
                        value={inviteUses}
                        disabled={busy}
                        onChange={(event) => setInviteUses(event.target.value)}
                      >
                        <option value="1">1 member</option>
                        <option value="5">5 members</option>
                        <option value="10">10 members</option>
                        <option value="25">25 members</option>
                      </select>
                    </label>
                    {invite && (
                      <label>
                        Invitation link — share only with intended members
                        <input
                          readOnly
                          value={invite}
                          onFocus={(e) => e.currentTarget.select()}
                        />
                      </label>
                    )}
                  </>
                )}
                {can("manage-invites") &&
                  info.invites.map((i) => (
                    <p key={i.id}>
                      {i.revoked
                        ? "Revoked"
                        : i.uses >= i.max_uses
                          ? "Used up"
                          : i.expires < info.asOf
                            ? "Expired"
                            : "Active"}{" "}
                      · {i.uses}/{i.max_uses} uses ·{" "}
                      {new Date(i.expires).toLocaleString("en-US")}{" "}
                      {!i.revoked &&
                        i.expires >= info.asOf &&
                        i.uses < i.max_uses && (
                          <button
                            type="button"
                            disabled={busy || reason.trim().length < 3}
                            onClick={() =>
                              window.confirm(
                                "Revoke this invitation link? Existing room memberships will remain unchanged.",
                              ) &&
                              void manage("revoke-invite", { invite: i.id })
                            }
                          >
                            Revoke invitation
                          </button>
                        )}
                    </p>
                  ))}
              </section>
            )}
            {(can("mute") ||
              can("ban") ||
              can("kick") ||
              can("moderators")) && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (
                    window.confirm(
                      `Apply ${selectedOperation}${selectedOperation === "mute" || selectedOperation === "ban" ? ` for ${duration === "permanent" ? "permanently" : `${duration} minutes`}` : ""} to the selected member in this room?`,
                    )
                  )
                    void manage(selectedOperation, {
                      target,
                      ...(selectedOperation === "mute" ||
                      selectedOperation === "ban"
                        ? { minutes: restrictionMinutes }
                        : {}),
                    });
                }}
              >
                <h3>Member moderation</h3>
                <label>
                  Member
                  <select
                    value={target}
                    onChange={(e) => setTarget(e.target.value)}
                    required
                  >
                    <option value="">Choose member</option>
                    {info.members
                      .filter((m) => m.id !== room.owner && m.id !== userId)
                      .map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name} · {m.role}
                        </option>
                      ))}
                  </select>
                </label>
                <label>
                  Action
                  <select
                    value={selectedOperation}
                    onChange={(e) => setOperation(e.target.value)}
                  >
                    {can("mute") && (
                      <option value="mute">Mute for 15 minutes</option>
                    )}
                    {can("ban") && (
                      <option value="ban">Ban for 15 minutes</option>
                    )}
                    {can("kick") && (
                      <option value="kick">
                        Kick with 5-minute rejoin restriction
                      </option>
                    )}
                    {can("moderators") && (
                      <>
                        <option value="moderator">Assign room moderator</option>
                        <option value="member">Remove room moderator</option>
                      </>
                    )}
                    {(room.owner === userId || inspection) && (
                      <option value="transfer">Transfer ownership</option>
                    )}
                  </select>
                </label>
                {(selectedOperation === "mute" ||
                  selectedOperation === "ban") && (
                  <label>
                    Restriction duration
                    <select
                      aria-label="Member restriction duration"
                      value={duration}
                      onChange={(event) => setDuration(event.target.value)}
                    >
                      <option value="5">5 minutes</option>
                      <option value="15">15 minutes</option>
                      <option value="60">1 hour</option>
                      <option value="360">6 hours</option>
                      <option value="1440">1 day</option>
                      <option value="10080">7 days</option>
                      {canMakePermanent && (
                        <option value="permanent">Permanent</option>
                      )}
                    </select>
                  </label>
                )}
                <button disabled={busy || !target || reason.trim().length < 3}>
                  Apply room action
                </button>
              </form>
            )}
            {can("moderators") && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (window.confirm("Change this member’s room permission?"))
                    void manage("permission", { target, permission, allowed });
                }}
              >
                <h3>Member permissions</h3>
                <p>
                  Uses the member selected above. Platform restrictions remain
                  authoritative.
                </p>
                <label>
                  Permission
                  <select
                    value={permission}
                    onChange={(e) => setPermission(e.target.value)}
                  >
                    {roomPermissions
                      .filter((p) => can(p))
                      .map((p) => (
                        <option key={p}>{p}</option>
                      ))}
                  </select>
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={allowed}
                    onChange={(e) => setAllowed(e.target.checked)}
                  />
                  Allow this capability
                </label>
                <button disabled={busy || !target || reason.trim().length < 3}>
                  Save permission
                </button>
              </form>
            )}
            {(can("pause") || can("slow")) && (
              <div className={styles.roomActions}>
                <label>
                  Room control duration
                  <select
                    aria-label="Room control duration"
                    value={roomDuration}
                    onChange={(event) => setRoomDuration(event.target.value)}
                  >
                    <option value="5">5 minutes</option>
                    <option value="15">15 minutes</option>
                    <option value="60">1 hour</option>
                    <option value="360">6 hours</option>
                    <option value="1440">1 day</option>
                    <option value="10080">7 days</option>
                  </select>
                </label>
                {can("pause") && (
                  <button
                    type="button"
                    disabled={busy || reason.trim().length < 3}
                    onClick={() => {
                      if (
                        window.confirm(
                          `Pause this room for ${roomDurationLabel}?`,
                        )
                      )
                        void manage("pause", {
                          minutes: Number(roomDuration),
                        });
                    }}
                  >
                    Pause room for {roomDurationLabel}
                  </button>
                )}
                {can("slow") && (
                  <>
                    <label>
                      Slow mode interval
                      <select
                        aria-label="Room slow mode interval"
                        value={slowInterval}
                        onChange={(event) =>
                          setSlowInterval(event.target.value)
                        }
                      >
                        <option value="5">5 seconds</option>
                        <option value="10">10 seconds</option>
                        <option value="30">30 seconds</option>
                        <option value="60">1 minute</option>
                      </select>
                    </label>
                    <button
                      type="button"
                      disabled={busy || reason.trim().length < 3}
                      onClick={() => {
                        if (
                          window.confirm(
                            `Enable ${slowInterval}-second slow mode for ${roomDurationLabel}?`,
                          )
                        )
                          void manage("slow", {
                            minutes: Number(roomDuration),
                            seconds: Number(slowInterval),
                          });
                      }}
                    >
                      Enable {slowInterval}-second slow mode for{" "}
                      {roomDurationLabel}
                    </button>
                  </>
                )}
              </div>
            )}
            {can("history") && (
              <section>
                <h3>Active room restrictions</h3>
                {!info.restrictions.length && (
                  <p>No active room restrictions.</p>
                )}
                {info.restrictions.map((r) => (
                  <article key={r.id}>
                    <p>
                      <strong>{r.kind}</strong>
                      {r.targetName ? ` · ${r.targetName}` : ""} · {r.reason}
                    </p>
                    <p>
                      {r.expires
                        ? `Until ${new Date(r.expires).toLocaleString("en-US")}`
                        : "Until revoked"}
                    </p>
                    {r.revocable ? (
                      <button
                        type="button"
                        disabled={busy || reason.trim().length < 3}
                        onClick={() =>
                          void manage("revoke", { restriction: r.id })
                        }
                      >
                        Revoke room restriction
                      </button>
                    ) : (
                      <p>
                        Requires review by the issuing moderator or a platform
                        administrator.
                      </p>
                    )}
                  </article>
                ))}
                <h3>Recent room moderation</h3>
                {!info.audit.length && <p>No recorded actions.</p>}
                {info.audit.map((event) => (
                  <p key={event.id}>
                    <time dateTime={new Date(event.created).toISOString()}>
                      {new Date(event.created).toLocaleString("en-US")}
                    </time>{" "}
                    · {event.action} · {event.reason}
                  </p>
                ))}
              </section>
            )}
            {can("reports") && (
              <section>
                <h3>Room reports</h3>
                {!info.reports.length && <p>No reports.</p>}
                {info.reports.map((r) => (
                  <article key={r.id}>
                    <p>
                      <strong>{r.status}</strong> · Report {r.id} · Reported
                      {r.targetName ? ` ${r.targetName}` : " account"} ·{" "}
                      {new Date(r.created).toLocaleString("en-US")}
                    </p>
                    <p>{r.reason}</p>
                    <blockquote>{r.text}</blockquote>
                    {r.status === "pending" && (
                      <div className={styles.roomActions}>
                        <button
                          type="button"
                          disabled={busy || reason.trim().length < 3}
                          onClick={() =>
                            void manage("resolve-report", {
                              report: r.id,
                              status: "resolved",
                            })
                          }
                        >
                          Resolve
                        </button>
                        <button
                          type="button"
                          disabled={busy || reason.trim().length < 3}
                          onClick={() =>
                            void manage("resolve-report", {
                              report: r.id,
                              status: "dismissed",
                            })
                          }
                        >
                          Dismiss
                        </button>
                      </div>
                    )}
                  </article>
                ))}
              </section>
            )}
          </>
        )}
      </div>
    </details>
  );
}
