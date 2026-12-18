"use client";
import dynamic from "next/dynamic";
const PurgeWorkspace = dynamic(
  () => import("@/components/player/purge-workspace"),
  { loading: () => <p role="status">Loading purge controls…</p> },
);
const WarningHistory = dynamic(
  () => import("@/components/player/warning-history"),
  { loading: () => <p role="status">Loading warning history…</p> },
);
const AdminPlayerRestrictions = dynamic(
  () => import("@/components/player/admin-player-restrictions"),
  { loading: () => <p role="status">Loading restriction history…</p> },
);
const AdminPlayerNameHistory = dynamic(
  () => import("@/components/player/admin-player-name-history"),
  { loading: () => <p role="status">Loading retained name history…</p> },
);
const RelationshipWorkspace = dynamic(
  () => import("@/components/player/relationship-workspace"),
  { loading: () => <p role="status">Loading relationship workspace…</p> },
);
const ModerationWorkspace = dynamic(
  () => import("@/components/player/moderation-workspace"),
  { loading: () => <p role="status">Loading moderation workspace…</p> },
);
const CaseWorkspace = dynamic(
  () => import("@/components/player/case-workspace"),
  { loading: () => <p role="status">Loading case workspace…</p> },
);
const ModeratorPermissionWorkspace = dynamic(
  () => import("@/components/player/moderator-permission-workspace"),
  { loading: () => <p role="status">Loading moderator permissions…</p> },
);
const DeploymentWorkspace = dynamic(
  () => import("@/components/admin/deployment-workspace"),
  { loading: () => <p role="status">Loading deployment controls…</p> },
);
const GameInfrastructureWorkspace = dynamic(
  () => import("@/components/player/game-infrastructure-workspace"),
  { loading: () => <p role="status">Loading game infrastructure…</p> },
);
const EntertainmentWorkspace = dynamic(
  () => import("@/components/admin/entertainment-workspace"),
  { loading: () => <p role="status">Loading entertainment settings…</p> },
);
import {
  moderatorCapabilities,
  permissionForModeratorAction,
} from "@/lib/player-chat/moderator-permission-types";
import { EmergencyControls } from "@/components/player/emergency-controls";
import type { CommunityState } from "@/lib/player-chat/policy-types";
import {
  useState,
  useRef,
  useSyncExternalStore,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  Activity,
  Flag,
  MessageSquare,
  Radio,
  ShieldCheck,
  Globe,
  Users,
  Film,
} from "lucide-react";
import {
  siteFeatures,
  type RoomControls,
  type SiteStatus,
} from "@/lib/player-chat/rules";
import styles from "./moderation.module.css";

type Player = {
  id: string;
  name: string;
  label?: string | null;
  seen?: number;
  mute: number;
  ban: number;
  username?: string | null;
  role?: string;
  moderatorName?: string | null;
  messages?: number;
  recentMessages?: number;
  reports?: number;
  roomMessages?: number;
};
type Overview = {
  asOf: number;
  community?: CommunityState;
  publicRooms?: { id: string; name: string }[];
  viewerRole?: "admin" | "community_moderator";
  viewerPermissions?: string[];
  totals?: { openReports: number; restrictedPlayers: number };
  online: number;
  room: RoomControls;
  site: SiteStatus;
  players: Player[];
  playerStats?: {
    id: string;
    messages: number;
    recentMessages: number;
    reports: number;
    roomMessages: number;
  }[];
  messages: {
    id: number;
    user: string;
    name: string;
    text: string;
    created: number;
    announcement: number;
    hidden: number;
  }[];
  reports: {
    id: number;
    user: string;
    message: number;
    text: string;
    reason: string;
    created: number;
    resolved: number;
    priority: number;
  }[];
  reportsNext?: { resolved: number; priority: number; id: number } | null;
  audit: { action: string; target: string; created: number }[];
  notes: { id: number; user: string; text: string; created: number }[];
  restricted: Player[];
};
type Value = string | number;
const tabs = [
  ["Messages", MessageSquare],
  ["Purge Chat", MessageSquare],
  ["Reports", Flag],
  ["Players", Users],
  ["Emergency", Radio],
  ["Site", Globe],
  ["Activity", Activity],
  ["Community", ShieldCheck],
  ["Relationships", Users],
  ["Rooms", Radio],
  ["Audit Logs", Activity],
  ["Cases", ShieldCheck],
  ["Permissions", ShieldCheck],
  ["Deployments", Activity],
  ["Game Infrastructure", Activity],
  ["Entertainment", Film],
] as const;
type Tab = (typeof tabs)[number][0];
const time = new Intl.DateTimeFormat("en-US", {
  dateStyle: "short",
  timeStyle: "short",
});
const durations = [
  [5, "5 minutes"],
  [15, "15 minutes"],
  [60, "1 hour"],
  [360, "6 hours"],
  [1440, "1 day"],
  [10080, "1 week"],
  ["permanent", "Permanent"],
] as const;

function Card({
  title,
  meta,
  children,
  actions,
}: {
  title: string;
  meta?: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <article className={styles.card}>
      <div className={styles.row}>
        <h3>{title}</h3>
        {meta && <div className={styles.meta}>{meta}</div>}
      </div>
      {children}
      {actions && <div className={styles.actions}>{actions}</div>}
    </article>
  );
}

const subscribeReady = () => () => {};
const clientReady = () => true;
const serverReady = () => false;
export default function ModerationPage() {
  const ready = useSyncExternalStore(subscribeReady, clientReady, serverReady);
  const [key, setKey] = useState("");
  const [caseId, setCaseId] = useState("");
  const [overview, setOverview] = useState<Overview | null>(null);
  const [tab, setTab] = useState<Tab>("Messages");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [selected, setSelected] = useState("");
  const [duration, setDuration] = useState("60");
  const [siteText, setSiteText] = useState("");
  const [tone, setTone] = useState("info");
  const [noticeMinutes, setNoticeMinutes] = useState(60);
  const [pauseMinutes, setPauseMinutes] = useState(15);
  const [announcement, setAnnouncement] = useState("");
  const [privateText, setPrivateText] = useState("");
  const [labelDraft, setLabelDraft] = useState("");
  const [nameDraft, setNameDraft] = useState("");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [accountSearch, setAccountSearch] = useState("");
  const [directoryPlayers, setDirectoryPlayers] = useState<Player[] | null>(
    null,
  );
  const [directoryNext, setDirectoryNext] = useState<{
    seen: number;
    id: string;
  } | null>(null);
  const [directoryBusy, setDirectoryBusy] = useState(false);
  const [directoryError, setDirectoryError] = useState("");
  const directoryRequest = useRef<AbortController | null>(null);
  const directoryRequestId = useRef(0);

  async function request(
    action?: string,
    target?: Value,
    value?: Value | Record<string, unknown>,
    feedback?: string,
  ) {
    if (busy) return;
    setBusy(true);
    setError("");
    setStatus("");
    try {
      const response = await fetch("/api/player-chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Player-Moderator-Key": key.trim(),
        },
        body: JSON.stringify({ op: "admin", action, target, value }),
      });
      const result = await response.json();
      if (!response.ok) {
        if (response.status === 403) signOut();
        throw new Error(result.error || "Moderation request failed.");
      }
      if (
        !overview &&
        result.viewerRole === "community_moderator" &&
        !(result.viewerPermissions ?? []).includes("messages.hide")
      ) {
        const permissions = new Set<string>(result.viewerPermissions ?? []);
        const userAccess = [
          "users.warn",
          "users.note",
          "users.mute",
          "users.unmute",
          "users.label",
        ].some((permission) => permissions.has(permission));
        setTab(
          permissions.has("reports.manage") ||
            permissions.has("reports.priority")
            ? "Reports"
            : userAccess
              ? "Players"
              : permissions.has("messages.clear-public")
                ? "Purge Chat"
                : "Activity",
        );
      }
      if (action === "admin-report-page")
        setOverview((current) =>
          current
            ? {
                ...current,
                reports: [...current.reports, ...(result.reports ?? [])],
                reportsNext: result.next ?? null,
              }
            : current,
        );
      else setOverview(result);
      if (
        action &&
        action !== "admin-report-page" &&
        selected &&
        directoryPlayers !== null
      )
        void searchAccounts();
      setStatus(
        feedback ?? (action ? "Action saved." : "Moderation view updated."),
      );
      if (action === "announce") setAnnouncement("");
      if (action === "warn" || action === "note") setPrivateText("");
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function choose(next: Tab) {
    setTab(next);
    setFilter("all");
    setQuery("");
  }
  function selectPlayer(id: string) {
    const player =
      directoryPlayers?.find((p) => p.id === id) ??
      overview?.players.find((p) => p.id === id);
    setNameDraft(player?.name ?? "");
    setLabelDraft(
      directoryPlayers?.find((p) => p.id === id)?.label ??
        overview?.players.find((p) => p.id === id)?.label ??
        "",
    );
    if (selected !== id) {
      setPrivateText("");
      setDuration("60");
    }
    setSelected(id);
  }
  function signOut() {
    directoryRequest.current?.abort();
    directoryRequest.current = null;
    directoryRequestId.current++;
    setKey("");
    setCaseId("");
    setOverview(null);
    setStatus("");
    setError("");
    selectPlayer("");
    setAnnouncement("");
    setSiteText("");
    setAccountSearch("");
    setDirectoryPlayers(null);
    setDirectoryNext(null);
    setDirectoryError("");
    setDirectoryBusy(false);
    choose("Messages");
  }
  function player(id: string) {
    selectPlayer(id);
    choose("Players");
  }
  async function searchAccounts(before?: { seen: number; id: string }) {
    const term = accountSearch.trim();
    if (overview?.viewerRole !== "admin") return;
    if (term.length < 2 || term.length > 60) {
      setDirectoryError("Search needs 2–60 characters.");
      return;
    }
    directoryRequest.current?.abort();
    const controller = new AbortController();
    directoryRequest.current = controller;
    const requestId = ++directoryRequestId.current;
    setDirectoryBusy(true);
    setDirectoryError("");
    try {
      const response = await fetch("/api/player-chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Player-Moderator-Key": key.trim(),
        },
        body: JSON.stringify({
          op: "admin",
          action: "admin-player-search",
          value: { query: term, ...(before ? { before } : {}) },
        }),
        cache: "no-store",
        signal: controller.signal,
      });
      const result = await response.json();
      if (!response.ok) {
        if (response.status === 403) signOut();
        throw new Error(result.error || "Account search failed.");
      }
      if (requestId !== directoryRequestId.current) return;
      const found = Array.isArray(result.players)
        ? (result.players as Player[])
        : [];
      setDirectoryPlayers((current) => [
        ...new Map(
          (before && current ? [...current, ...found] : found).map((player) => [
            player.id,
            player,
          ]),
        ).values(),
      ]);
      setDirectoryNext(result.next ?? null);
    } catch (caught) {
      if (
        !controller.signal.aborted &&
        requestId === directoryRequestId.current
      )
        setDirectoryError(
          (caught as Error).message || "Account search failed.",
        );
    } finally {
      if (requestId === directoryRequestId.current) setDirectoryBusy(false);
    }
  }
  function changeAccountSearch(value: string) {
    setAccountSearch(value);
    directoryRequest.current?.abort();
    directoryRequest.current = null;
    directoryRequestId.current++;
    setDirectoryPlayers(null);
    setDirectoryNext(null);
    setDirectoryBusy(false);
    setDirectoryError("");
  }
  function canAction(action: string) {
    if (overview?.viewerRole !== "community_moderator") return true;
    const cap = permissionForModeratorAction(action);
    return (
      !!cap &&
      (
        overview.viewerPermissions ??
        moderatorCapabilities.map(([value]) => value)
      ).includes(cap)
    );
  }
  const button = (
    label: string,
    action: string,
    target?: Value,
    value?: Value,
    confirmText?: string,
  ) => (
    <button
      type="button"
      disabled={busy || !canAction(action)}
      title={
        canAction(action)
          ? undefined
          : "Your moderator permissions do not allow this action."
      }
      onClick={() => {
        if (!confirmText || window.confirm(confirmText))
          void request(action, target, value, label + " applied.");
      }}
    >
      {label}
    </button>
  );
  const matches = (...fields: string[]) =>
    fields.join(" ").toLowerCase().includes(query.trim().toLowerCase());
  const recentRoster = overview
    ? [
        ...new Map(
          [...overview.restricted, ...overview.players].map((p) => [p.id, p]),
        ).values(),
      ]
    : [];
  const roster = directoryPlayers ?? recentRoster;
  const chosen = roster.find((p) => p.id === selected);
  const searchedProfile = directoryPlayers?.find((p) => p.id === selected);
  const chosenStats =
    overview?.playerStats?.find((p) => p.id === selected) ??
    (searchedProfile && typeof searchedProfile.messages === "number"
      ? {
          id: searchedProfile.id,
          messages: searchedProfile.messages,
          recentMessages: searchedProfile.recentMessages ?? 0,
          reports: searchedProfile.reports ?? 0,
          roomMessages: searchedProfile.roomMessages ?? 0,
        }
      : undefined);
  const restriction = duration === "permanent" ? duration : Number(duration);
  const openReports =
    overview?.totals?.openReports ??
    overview?.reports.filter((r) => !r.resolved).length ??
    0;

  return (
    <div className={`page ${styles.page}`}>
      <header className={styles.hero}>
        <div className={styles.row}>
          <div className={styles.identity}>
            <span className={styles.shield}>
              <ShieldCheck aria-hidden="true" />
            </span>
            <div>
              <h1>Community moderation</h1>
              <p>
                Manage the room, review reports, and take action on player
                activity.
              </p>
            </div>
          </div>
          {overview && (
            <div className={styles.actions}>
              <button disabled={busy} onClick={() => void request()}>
                Refresh
              </button>
              <button disabled={busy} onClick={signOut}>
                Sign out
              </button>
            </div>
          )}
        </div>
      </header>
      {error && (
        <p className={styles.feedback} role="alert">
          {error}
        </p>
      )}
      {status && (
        <p className={styles.feedback} role="status">
          {status}
        </p>
      )}
      {!overview ? (
        <form
          className={`${styles.card} ${styles.login}`}
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            void request();
          }}
        >
          <h2>Moderator sign-in</h2>
          <label>
            Moderator key
            <input
              type="password"
              disabled={!ready || busy}
              autoComplete="off"
              value={key}
              onChange={(e) => setKey(e.target.value)}
            />
          </label>
          <button className="primary" disabled={!ready || busy || !key.trim()}>
            {busy ? "Signing in…" : "Sign in"}
          </button>
          <button
            type="button"
            disabled={!ready || busy}
            onClick={() => void request()}
          >
            Continue as community moderator
          </button>
          <p className={styles.meta}>
            Sign in to your saved Global Chat account first. This button uses
            that account’s community moderator role.
          </p>
        </form>
      ) : (
        <>
          <div className={styles.metrics}>
            <div>
              <span>Connected</span>
              <strong>{overview.online}</strong>
            </div>
            <div>
              <span>Open reports</span>
              <strong>{openReports}</strong>
            </div>
            <div>
              <span>Active restrictions</span>
              <strong>
                {overview.totals?.restrictedPlayers ??
                  overview.restricted.length}
              </strong>
            </div>
            <div>
              <span>Room status</span>
              <strong>
                {overview.room.locked
                  ? "Paused"
                  : overview.room.slow
                    ? "Slow mode"
                    : "Open"}
              </strong>
            </div>
          </div>
          <nav className={styles.tabs} aria-label="Moderation sections">
            {tabs
              .filter(([name]) => {
                if (overview.viewerRole !== "community_moderator") return true;
                const permissions = new Set(overview.viewerPermissions ?? []);
                if (
                  [
                    "Site",
                    "Emergency",
                    "Community",
                    "Relationships",
                    "Rooms",
                    "Audit Logs",
                    "Cases",
                    "Permissions",
                    "Deployments",
                    "Game Infrastructure",
                    "Entertainment",
                  ].includes(name)
                )
                  return false;
                if (name === "Messages")
                  return permissions.has("messages.hide");
                if (name === "Purge Chat")
                  return permissions.has("messages.clear-public");
                if (name === "Reports")
                  return (
                    permissions.has("reports.manage") ||
                    permissions.has("reports.priority")
                  );
                if (name === "Activity") return permissions.has("audit.view");
                if (name === "Players")
                  return [
                    "users.warn",
                    "users.note",
                    "users.mute",
                    "users.unmute",
                    "users.label",
                  ].some((permission) => permissions.has(permission));
                return true;
              })
              .map(([name, Icon]) => (
                <button
                  type="button"
                  key={name}
                  aria-pressed={tab === name}
                  onClick={() => choose(name)}
                >
                  <Icon aria-hidden="true" size={17} />
                  {name}
                  {name === "Reports" && openReports > 0 && (
                    <span>{openReports}</span>
                  )}
                </button>
              ))}
          </nav>
          <section className={styles.section} aria-label={tab}>
            <div className={styles.row}>
              <h2>{tab}</h2>
              {!(
                [
                  "Purge Chat",
                  "Emergency",
                  "Site",
                  "Relationships",
                  "Rooms",
                  "Audit Logs",
                  "Cases",
                  "Permissions",
                  "Deployments",
                  "Game Infrastructure",
                  "Entertainment",
                ] as string[]
              ).includes(tab) && (
                <div className={styles.actions}>
                  <input
                    aria-label={`Search ${tab.toLowerCase()}`}
                    placeholder={`Search ${tab.toLowerCase()}…`}
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                  {tab === "Messages" && (
                    <select
                      aria-label="Message status"
                      value={filter}
                      onChange={(e) => setFilter(e.target.value)}
                    >
                      <option value="all">All messages</option>
                      <option value="visible">Visible</option>
                      <option value="hidden">Hidden</option>
                      <option value="announcements">Announcements</option>
                    </select>
                  )}
                  {tab === "Reports" && (
                    <select
                      aria-label="Report status"
                      value={filter}
                      onChange={(e) => setFilter(e.target.value)}
                    >
                      <option value="all">All reports</option>
                      <option value="0">Open</option>
                      <option value="1">Resolved</option>
                      <option value="2">Dismissed</option>
                    </select>
                  )}
                  {tab === "Players" && (
                    <select
                      aria-label="Player status"
                      value={filter}
                      onChange={(e) => setFilter(e.target.value)}
                    >
                      <option value="all">All recent players</option>
                      <option value="restricted">Restricted</option>
                    </select>
                  )}
                </div>
              )}
            </div>
            {tab === "Messages" && (
              <>
                {overview.messages
                  .filter(
                    (m) =>
                      matches(m.name, m.text, m.user) &&
                      (filter === "all" ||
                        (filter === "hidden" && m.hidden) ||
                        (filter === "visible" && !m.hidden) ||
                        (filter === "announcements" && m.announcement)),
                  )
                  .map((m) => (
                    <Card
                      key={m.id}
                      title={m.name}
                      meta={
                        <>
                          {m.hidden
                            ? "Hidden · "
                            : m.announcement
                              ? "Announcement · "
                              : ""}
                          {time.format(m.created)}
                        </>
                      }
                      actions={
                        <>
                          {m.hidden
                            ? button("Restore message", "restore", m.id)
                            : button("Hide message", "hide", m.id)}
                          {m.hidden &&
                            button(
                              "Permanently delete",
                              "delete",
                              m.id,
                              undefined,
                              "Permanently delete this message? It can no longer be restored.",
                            )}
                          {!m.hidden &&
                            (overview.room.pinned?.id === m.id
                              ? button("Unpin message", "unpin")
                              : button("Pin message", "pin", m.id))}
                          {!m.announcement && (
                            <button onClick={() => player(m.user)}>
                              Manage player
                            </button>
                          )}
                        </>
                      }
                    >
                      <p>{m.text}</p>
                    </Card>
                  ))}
                {!overview.messages.length && (
                  <p className={styles.meta}>No recent messages.</p>
                )}
              </>
            )}
            {tab === "Reports" && (
              <>
                {overview.reports
                  .filter(
                    (r) =>
                      matches(r.reason, r.text, r.user) &&
                      (filter === "all" || String(r.resolved) === filter),
                  )
                  .map((r) => (
                    <Card
                      key={r.id}
                      title={r.priority ? "Priority · " + r.reason : r.reason}
                      meta={
                        <>
                          {["Open", "Resolved", "Dismissed"][r.resolved]} ·{" "}
                          {time.format(r.created)}
                        </>
                      }
                      actions={
                        <>
                          {button(
                            r.priority ? "Remove priority" : "Mark priority",
                            "priority",
                            r.id,
                            r.priority ? 0 : 1,
                          )}

                          {r.resolved ? (
                            button("Reopen report", "reopen", r.id)
                          ) : (
                            <>
                              {button("Resolve report", "resolve", r.id)}
                              {button("Dismiss report", "dismiss", r.id)}
                            </>
                          )}
                          {overview.messages.some(
                            (m) => m.id === r.message && !m.hidden,
                          ) &&
                            button("Hide reported message", "hide", r.message)}
                          <button onClick={() => player(r.user)}>
                            Manage player
                          </button>
                        </>
                      }
                    >
                      <blockquote>{r.text}</blockquote>
                    </Card>
                  ))}
                {!overview.reports.length && (
                  <p className={styles.meta}>No reports yet.</p>
                )}
                {overview.reportsNext && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void request(
                        "admin-report-page",
                        undefined,
                        overview.reportsNext!,
                        "Older reports loaded.",
                      )
                    }
                  >
                    Load older reports
                  </button>
                )}
              </>
            )}
            {tab === "Players" && (
              <>
                {overview.viewerRole === "admin" && (
                  <Card title="Search all player accounts">
                    <form
                      className={styles.labelForm}
                      onSubmit={(event) => {
                        event.preventDefault();
                        void searchAccounts();
                      }}
                    >
                      <label>
                        Display name, saved username or stable account ID
                        <input
                          value={accountSearch}
                          maxLength={60}
                          autoComplete="off"
                          placeholder="Enter at least 2 characters"
                          onChange={(event) =>
                            changeAccountSearch(event.target.value)
                          }
                        />
                      </label>
                      <button
                        disabled={
                          directoryBusy || accountSearch.trim().length < 2
                        }
                      >
                        {directoryBusy ? "Searching…" : "Search all accounts"}
                      </button>
                      {directoryPlayers !== null && (
                        <button
                          type="button"
                          disabled={directoryBusy}
                          onClick={() => changeAccountSearch("")}
                        >
                          Clear search
                        </button>
                      )}
                    </form>
                    {directoryError && (
                      <p role="alert" className={styles.feedback}>
                        {directoryError}
                      </p>
                    )}
                    {directoryPlayers !== null && (
                      <p className={styles.meta} role="status">
                        {directoryPlayers.length} account
                        {directoryPlayers.length === 1 ? "" : "s"} loaded
                        {directoryNext ? " · more results available" : ""}.
                        Search matches current or retained previous names, saved
                        usernames, labels and stable IDs.
                      </p>
                    )}
                  </Card>
                )}
                <div className={styles.players}>
                  <div className={styles.list}>
                    {roster
                      .filter(
                        (p) =>
                          matches(p.name, p.label ?? "", p.id) &&
                          (filter === "all" ||
                            p.mute > overview.asOf ||
                            p.ban > overview.asOf),
                      )
                      .map((p, index) => (
                        <button
                          key={`${p.id}-${index}`}
                          className={styles.player}
                          aria-pressed={chosen?.id === p.id}
                          onClick={() => selectPlayer(p.id)}
                        >
                          <span>
                            <strong>{p.label || p.name}</strong>
                            {p.label && (
                              <small className={styles.realName}>
                                @{p.name}
                              </small>
                            )}
                            <small className={styles.playerId}>{p.id}</small>
                          </span>
                          <small>
                            {p.ban > overview.asOf
                              ? "Banned"
                              : p.mute > overview.asOf
                                ? "Muted"
                                : "Active"}
                          </small>
                        </button>
                      ))}
                    {!roster.length && (
                      <p className={styles.meta}>
                        {directoryPlayers !== null
                          ? "No accounts match this search."
                          : "No recent players."}
                      </p>
                    )}
                    {directoryNext && (
                      <button
                        disabled={directoryBusy}
                        onClick={() => void searchAccounts(directoryNext)}
                      >
                        {directoryBusy ? "Loading…" : "Load more accounts"}
                      </button>
                    )}
                  </div>
                  {chosen ? (
                    <div className={styles.list}>
                      <Card
                        title={chosen.label || chosen.name}
                        meta={
                          chosen.seen
                            ? "Last seen " + time.format(chosen.seen)
                            : undefined
                        }
                        actions={
                          <>
                            {chosen.mute > overview.asOf
                              ? button("Unmute", "unmute", chosen.id)
                              : button(
                                  "Mute player",
                                  "mute",
                                  chosen.id,
                                  restriction,
                                )}
                            {chosen.ban > overview.asOf
                              ? button("Unban", "unban", chosen.id)
                              : button(
                                  "Ban player",
                                  "ban",
                                  chosen.id,
                                  restriction,
                                  "Ban this player from Global Chat?",
                                )}
                            {button(
                              "Reset display name",
                              "reset-name",
                              chosen.id,
                            )}
                            {button(
                              "Hide all retained messages",
                              "hide-player",
                              chosen.id,
                              undefined,
                              "Hide this player’s retained messages from the room?",
                            )}
                          </>
                        }
                      >
                        <div className={styles.playerIdentity}>
                          <span>
                            Current chat name: <strong>{chosen.name}</strong>
                          </span>
                          <code>{chosen.id}</code>
                        </div>
                        {overview.viewerRole === "admin" && (
                          <form
                            className={styles.labelForm}
                            onSubmit={(e) => {
                              e.preventDefault();
                              if (
                                nameDraft.trim() &&
                                nameDraft.trim() !== chosen.name
                              )
                                void request(
                                  "set-name",
                                  chosen.id,
                                  nameDraft.trim(),
                                  "Public username saved.",
                                );
                            }}
                          >
                            <label>
                              Public username
                              <input
                                value={nameDraft}
                                maxLength={20}
                                autoComplete="off"
                                pattern="[A-Za-z0-9_-]{1,20}"
                                onChange={(e) => setNameDraft(e.target.value)}
                              />
                            </label>
                            <button
                              disabled={
                                busy ||
                                nameDraft.trim().length < 1 ||
                                nameDraft.trim() === chosen.name
                              }
                            >
                              Save username
                            </button>
                          </form>
                        )}
                        <form
                          className={styles.labelForm}
                          onSubmit={(e) => {
                            e.preventDefault();
                            if (labelDraft.trim() && canAction("set-label"))
                              void request(
                                "set-label",
                                chosen.id,
                                labelDraft.trim(),
                                "Saved moderator label.",
                              );
                          }}
                        >
                          <label>
                            Your saved player label
                            <input
                              value={labelDraft}
                              maxLength={32}
                              placeholder="e.g. possible spam alt"
                              onChange={(e) => setLabelDraft(e.target.value)}
                            />
                          </label>
                          <button
                            disabled={
                              busy ||
                              !canAction("set-label") ||
                              labelDraft.trim().length < 2
                            }
                          >
                            Save label
                          </button>
                          {chosen.label && (
                            <button
                              type="button"
                              disabled={busy || !canAction("clear-label")}
                              onClick={() => {
                                setLabelDraft("");
                                void request(
                                  "clear-label",
                                  chosen.id,
                                  undefined,
                                  "Saved label removed.",
                                );
                              }}
                            >
                              Clear label
                            </button>
                          )}
                        </form>
                        <label>
                          Restriction length
                          <select
                            value={duration}
                            onChange={(e) => setDuration(e.target.value)}
                          >
                            {durations.map(([value, label]) => (
                              <option key={value} value={value}>
                                {label}
                              </option>
                            ))}
                          </select>
                        </label>
                      </Card>
                      <Card title="Account activity">
                        {chosenStats ? (
                          <div className={styles.statsGrid}>
                            <div>
                              <strong>{chosenStats.messages}</strong>
                              <span>Retained global messages</span>
                            </div>
                            <div>
                              <strong>{chosenStats.recentMessages}</strong>
                              <span>Last 7 days</span>
                            </div>
                            <div>
                              <strong>{chosenStats.roomMessages}</strong>
                              <span>Public room messages</span>
                            </div>
                            <div>
                              <strong>{chosenStats.reports}</strong>
                              <span>Reports received</span>
                            </div>
                          </div>
                        ) : (
                          <p className={styles.meta}>
                            No activity data available.
                          </p>
                        )}
                        <p className={styles.meta}>
                          Activity counts are context for review, not proof of
                          an alternate account or a rule violation.
                        </p>
                      </Card>
                      <Card
                        title="Warnings and notes"
                        actions={
                          <>
                            <button
                              disabled={
                                busy ||
                                !canAction("warn") ||
                                !privateText.trim()
                              }
                              onClick={() =>
                                void request(
                                  "warn",
                                  chosen.id,
                                  privateText,
                                  "Warning sent.",
                                )
                              }
                            >
                              Send private warning
                            </button>
                            <button
                              disabled={
                                busy ||
                                !canAction("note") ||
                                !privateText.trim()
                              }
                              onClick={() =>
                                void request(
                                  "note",
                                  chosen.id,
                                  privateText,
                                  "Internal note saved.",
                                )
                              }
                            >
                              Save internal note
                            </button>
                            {button(
                              "Clear warning",
                              "clear-warning",
                              chosen.id,
                            )}
                          </>
                        }
                      >
                        <label>
                          Warning or note
                          <textarea
                            rows={3}
                            maxLength={250}
                            value={privateText}
                            onChange={(e) => setPrivateText(e.target.value)}
                          />
                        </label>
                        {canAction("warning-history") &&
                          !(
                            overview.viewerRole === "community_moderator" &&
                            chosen.role === "community_moderator"
                          ) && (
                            <WarningHistory
                              key={`warnings-${chosen.id}`}
                              target={chosen.id}
                              moderatorKey={key}
                              version={overview.audit[0]?.created ?? 0}
                            />
                          )}
                        {overview.viewerRole === "admin" && (
                          <AdminPlayerRestrictions
                            key={`restrictions-${chosen.id}`}
                            target={chosen.id}
                            moderatorKey={key}
                          />
                        )}
                        {overview.viewerRole === "admin" && (
                          <AdminPlayerNameHistory
                            key={`names-${chosen.id}`}
                            target={chosen.id}
                            moderatorKey={key}
                          />
                        )}
                        {overview.notes
                          .filter((n) => n.user === chosen.id)
                          .map((n) => (
                            <p key={n.id}>
                              {n.text} <small>{time.format(n.created)}</small>{" "}
                              {button(
                                "Delete note",
                                "note-delete",
                                n.id,
                                undefined,
                                "Delete this internal note?",
                              )}
                            </p>
                          ))}
                      </Card>
                    </div>
                  ) : (
                    <div className={styles.card}>
                      <p>Choose a player to view actions.</p>
                    </div>
                  )}
                </div>
              </>
            )}
            {tab === "Emergency" && (
              <div className={styles.players}>
                {overview.viewerRole !== "community_moderator" &&
                  overview.community && (
                    <Card title="Emergency controls">
                      <EmergencyControls
                        state={overview.community}
                        rooms={overview.publicRooms ?? []}
                        busy={busy}
                        apply={async (action, target, value) => {
                          await request(
                            action,
                            target,
                            value,
                            "Community policy updated.",
                          );
                        }}
                      />
                    </Card>
                  )}
                <Card
                  title="Main chat controls"
                  actions={
                    <>
                      {overview.room.locked
                        ? button("Resume main chat", "unlock")
                        : button(
                            "Pause main chat only",
                            "lock",
                            undefined,
                            undefined,
                            "Pause main chat only? Rooms will remain available.",
                          )}
                    </>
                  }
                >
                  <p>
                    {overview.room.locked
                      ? "Player posting is paused."
                      : "Players can post."}
                  </p>
                  <label>
                    Slow mode
                    <select
                      disabled={busy}
                      value={overview.room.slow}
                      onChange={(e) =>
                        void request(
                          "slow",
                          undefined,
                          Number(e.target.value),
                          "Slow mode updated.",
                        )
                      }
                    >
                      {[0, 5, 10, 30, 60].map((n) => (
                        <option key={n} value={n}>
                          {n ? `${n} seconds between messages` : "Off"}
                        </option>
                      ))}
                    </select>
                  </label>
                </Card>
                <Card
                  title="Pinned message"
                  actions={
                    overview.room.pinned
                      ? button("Unpin message", "unpin")
                      : undefined
                  }
                >
                  <p>
                    {overview.room.pinned?.text ??
                      "Pin a message from the Messages view to keep it visible in chat."}
                  </p>
                </Card>
                <Card title="System announcement">
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void request(
                        "announce",
                        undefined,
                        announcement,
                        "Announcement posted.",
                      );
                    }}
                  >
                    <label>
                      Announcement
                      <textarea
                        value={announcement}
                        rows={3}
                        maxLength={500}
                        onChange={(e) => setAnnouncement(e.target.value)}
                      />
                    </label>
                    <button
                      className="primary"
                      disabled={busy || !announcement.trim()}
                    >
                      Post announcement
                    </button>
                  </form>
                </Card>
              </div>
            )}
            {tab === "Site" && (
              <div className={styles.players}>
                <Card
                  title="Site-wide notice"
                  meta={
                    overview.site.notice
                      ? time.format(overview.site.notice.until)
                      : "Inactive"
                  }
                  actions={
                    overview.site.notice
                      ? button("Remove notice", "site-clear")
                      : undefined
                  }
                >
                  {overview.site.notice && (
                    <blockquote>{overview.site.notice.text}</blockquote>
                  )}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void request(
                        "site-notice",
                        undefined,
                        { text: siteText, tone, minutes: noticeMinutes },
                        "Site notice published.",
                      );
                    }}
                  >
                    <label>
                      Notice text
                      <textarea
                        maxLength={240}
                        rows={3}
                        value={siteText}
                        onChange={(e) => setSiteText(e.target.value)}
                      />
                    </label>
                    <label>
                      Notice style
                      <select
                        value={tone}
                        onChange={(e) => setTone(e.target.value)}
                      >
                        <option value="info">Information</option>
                        <option value="warning">Warning</option>
                      </select>
                    </label>
                    <label>
                      Notice duration
                      <select
                        value={noticeMinutes}
                        onChange={(e) =>
                          setNoticeMinutes(Number(e.target.value))
                        }
                      >
                        <option value={15}>15 minutes</option>
                        <option value={60}>1 hour</option>
                        <option value={360}>6 hours</option>
                        <option value={1440}>1 day</option>
                      </select>
                    </label>
                    <button
                      className="primary"
                      disabled={busy || !siteText.trim()}
                    >
                      Publish notice
                    </button>
                  </form>
                </Card>
                <div className={styles.list}>
                  <Card title="Feature availability">
                    <p>
                      Pauses affect all players and expire automatically. The
                      moderator console stays available.
                    </p>
                    <label>
                      Pause length
                      <select
                        value={pauseMinutes}
                        onChange={(e) =>
                          setPauseMinutes(Number(e.target.value))
                        }
                      >
                        <option value={5}>5 minutes</option>
                        <option value={15}>15 minutes</option>
                        <option value={60}>1 hour</option>
                        <option value={360}>6 hours</option>
                      </select>
                    </label>
                  </Card>
                  {(
                    Object.entries(siteFeatures) as [
                      keyof typeof siteFeatures,
                      string,
                    ][]
                  ).map(([id, label]) => {
                    const until = overview.site.pauses[id];
                    return (
                      <Card
                        key={id}
                        title={label}
                        meta={
                          until
                            ? `Paused until ${time.format(until)}`
                            : "Available"
                        }
                        actions={
                          until
                            ? button("Resume " + label, "site-resume", id)
                            : button(
                                "Pause " + label,
                                "site-pause",
                                id,
                                pauseMinutes,
                                `Pause ${label} for all players?`,
                              )
                        }
                      />
                    );
                  })}
                </div>
              </div>
            )}
            {tab === "Community" &&
              overview.viewerRole !== "community_moderator" && (
                <div className={styles.list}>
                  <Card
                    title="Community moderators"
                    meta="Registered accounts only"
                  >
                    <p>
                      Community moderators can review reports, hide messages,
                      mute players, save labels and clear public-room history.
                      They cannot ban players, change site settings, manage
                      other moderators or use owner controls.
                    </p>
                    {roster
                      .filter((p) => p.username)
                      .map((p, index) => (
                        <div className={styles.row} key={`${p.id}-${index}`}>
                          <div>
                            <strong>{p.moderatorName || p.username}</strong>
                            <p className={styles.meta}>
                              @{p.username} ·{" "}
                              {p.role === "community_moderator"
                                ? "Community moderator"
                                : "Player account"}
                            </p>
                          </div>
                          {button(
                            p.role === "community_moderator"
                              ? "Remove moderator"
                              : "Promote",
                            "community-role",
                            p.id,
                            p.role === "community_moderator"
                              ? "player"
                              : "community_moderator",
                            p.role === "community_moderator"
                              ? "Remove this community moderator?"
                              : "Promote this account to community moderator?",
                          )}
                        </div>
                      ))}
                    {!roster.some((p) => p.username) && (
                      <p className={styles.meta}>
                        No registered accounts have appeared in the recent
                        player list yet.
                      </p>
                    )}
                  </Card>
                </div>
              )}
            {tab === "Purge Chat" && (
              <PurgeWorkspace
                moderatorKey={key}
                isAdmin={overview.viewerRole !== "community_moderator"}
              />
            )}
            {tab === "Relationships" &&
              overview.viewerRole !== "community_moderator" && (
                <RelationshipWorkspace
                  moderatorKey={key}
                  onOpenCase={(id) => {
                    setCaseId(id);
                    choose("Cases");
                  }}
                />
              )}
            {(tab === "Rooms" || tab === "Audit Logs") &&
              overview.viewerRole !== "community_moderator" && (
                <ModerationWorkspace
                  key={tab}
                  moderatorKey={key}
                  mode={tab === "Rooms" ? "rooms" : "audit"}
                />
              )}
            {tab === "Cases" &&
              overview.viewerRole !== "community_moderator" && (
                <CaseWorkspace moderatorKey={key} initialCaseId={caseId} />
              )}
            {tab === "Permissions" &&
              overview.viewerRole !== "community_moderator" && (
                <ModeratorPermissionWorkspace moderatorKey={key} />
              )}
            {tab === "Deployments" &&
              overview.viewerRole !== "community_moderator" && (
                <DeploymentWorkspace ownerKey={key} />
              )}
            {tab === "Game Infrastructure" &&
              overview.viewerRole !== "community_moderator" && (
                <GameInfrastructureWorkspace moderatorKey={key} />
              )}
            {tab === "Entertainment" &&
              overview.viewerRole !== "community_moderator" && (
                <EntertainmentWorkspace adminKey={key} />
              )}
            {tab === "Activity" && (
              <>
                {overview.audit
                  .filter((a) => matches(a.action, a.target))
                  .map((a, i) => (
                    <Card
                      key={`${a.created}-${i}`}
                      title={a.action.replaceAll("-", " ")}
                      meta={time.format(a.created)}
                    >
                      <p>
                        {roster.find((p) => p.id === a.target)?.name ??
                          a.target}
                      </p>
                    </Card>
                  ))}
                {!overview.audit.length && (
                  <p className={styles.meta}>No moderation activity yet.</p>
                )}
              </>
            )}
          </section>
        </>
      )}
    </div>
  );
}
