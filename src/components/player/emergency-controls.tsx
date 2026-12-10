"use client";
import { useState, type FormEvent } from "react";
import type {
  CommunityState,
  CommunityScope,
  CommunityKind,
} from "@/lib/player-chat/policy-types";
export function EmergencyControls({
  state,
  rooms,
  busy,
  apply,
}: {
  state: CommunityState;
  rooms: { id: string; name: string }[];
  busy: boolean;
  apply: (
    action: string,
    target?: string,
    value?: Record<string, unknown> | string,
  ) => Promise<void>;
}) {
  const [scope, setScope] = useState<CommunityScope>("platform");
  const [kind, setKind] = useState<CommunityKind>("pause");
  const [reason, setReason] = useState("");
  const [minutes, setMinutes] = useState("15");
  const [selected, setSelected] = useState<string[]>([]);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (
      !window.confirm(
        `Apply ${kind} to ${scope === "platform" ? "the entire community" : scope === "main" ? "main chat only" : `${selected.length} selected rooms`}?`,
      )
    )
      return;
    await apply("restriction-issue", undefined, {
      kind,
      scope,
      rooms: scope === "rooms" ? selected : [],
      reason,
      minutes: minutes === "" ? null : Number(minutes),
      seconds: 10,
    });
  }
  return (
    <section aria-label="Emergency community controls">
      <h3>Community restrictions</h3>
      <p>
        All-chat pauses include existing and future rooms. Each restriction is
        independent; revoking one preserves the others.
      </p>
      <form onSubmit={submit}>
        <label>
          Action
          <select
            value={kind}
            onChange={(e) => {
              setKind(e.target.value as CommunityKind);
              if (e.target.value === "create") setScope("platform");
            }}
          >
            <option value="pause">Pause messaging</option>
            <option value="create">Disable room creation</option>
            <option value="invite">Disable invitations</option>
            <option value="guest">Restrict guest messaging</option>
            <option value="slow">Slow mode (10 seconds)</option>
          </select>
        </label>
        <label>
          Scope
          <select
            value={scope}
            disabled={kind === "create"}
            onChange={(e) => setScope(e.target.value as CommunityScope)}
          >
            <option value="platform">All chat and rooms</option>
            <option value="main">Main chat only</option>
            <option value="rooms">Selected rooms</option>
          </select>
        </label>
        {scope === "rooms" && (
          <fieldset>
            <legend>Rooms</legend>
            {rooms.map((r) => (
              <label key={r.id}>
                <input
                  type="checkbox"
                  checked={selected.includes(r.id)}
                  onChange={(e) =>
                    setSelected((old) =>
                      e.target.checked
                        ? [...old, r.id]
                        : old.filter((id) => id !== r.id),
                    )
                  }
                />
                {r.name}
              </label>
            ))}
          </fieldset>
        )}
        <label>
          Reason
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            minLength={3}
            maxLength={500}
            required
          />
        </label>
        <label>
          Duration
          <select value={minutes} onChange={(e) => setMinutes(e.target.value)}>
            <option value="15">15 minutes</option>
            <option value="60">1 hour</option>
            <option value="1440">1 day</option>
            <option value="">Until revoked</option>
          </select>
        </label>
        <button
          disabled={
            busy || !reason.trim() || (scope === "rooms" && !selected.length)
          }
        >
          Apply restriction
        </button>
      </form>
      <h4>Active restrictions</h4>
      {!state.restrictions.length && <p>No active community restrictions.</p>}
      {state.restrictions.map((r) => (
        <article key={r.id}>
          <p>
            <strong>
              {r.kind} · {r.scope}
            </strong>{" "}
            {r.rooms.join(", ")} · {r.reason}
          </p>
          <p>
            Issued {new Date(r.created).toLocaleString("en-US")} by {r.actor}.{" "}
            {r.expires
              ? `Expires ${new Date(r.expires).toLocaleString("en-US")}`
              : "Until revoked"}
          </p>
          <button
            disabled={busy}
            onClick={() => {
              const explanation = window.prompt(
                "Reason for revoking this restriction:",
              );
              if (explanation && explanation.trim().length >= 3)
                void apply("restriction-revoke", r.id, explanation);
            }}
          >
            Revoke this restriction
          </button>
        </article>
      ))}
    </section>
  );
}
