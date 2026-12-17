"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  CircleAlert,
  Database,
  RefreshCw,
  Search,
} from "lucide-react";
import styles from "./game-infrastructure-workspace.module.css";

type Game = { slug: string; title: string; source: string; state: string };
type Stats = {
  service: string;
  online: boolean;
  ready: boolean;
  state: string;
  completed: number;
  total: number;
  failed: number;
  updatedAt: string | null;
  startedAt: string;
  uptimeSeconds: number;
  activeTransfers: number;
  memoryBytes: number;
  cacheBytes: number;
  cachedFiles: number;
  diskFreeBytes: number | null;
  diskTotalBytes: number | null;
  games: Game[];
  sync?: {
    enabled: boolean;
    paused?: boolean;
    state: string;
    lastSuccessAt: string | null;
  };
};
type Control = {
  connected: boolean;
  expiresAt: number;
  operation: {
    running?: boolean;
    state?: string;
    label?: string;
    startedAt?: string;
    finishedAt?: string | null;
  } | null;
} | null;

function bytes(value: number | null | undefined) {
  if (value == null) return "Unavailable";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value.toFixed(unit ? 1 : 0)} ${units[unit]}`;
}

export default function GameInfrastructureWorkspace({
  moderatorKey,
}: {
  moderatorKey: string;
}) {
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [selected, setSelected] = useState("");
  const [control, setControl] = useState<Control>(null);
  const [password, setPassword] = useState("");
  const [controlBusy, setControlBusy] = useState(false);
  const [controlMessage, setControlMessage] = useState("");
  const [controlError, setControlError] = useState("");
  const [controlAction, setControlAction] = useState("");
  const refresh = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError("");
      try {
        const response = await fetch("/api/player-chat", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Player-Moderator-Key": moderatorKey,
          },
          body: JSON.stringify({
            op: "admin",
            action: "game-infrastructure-status",
          }),
          cache: "no-store",
          signal,
        });
        const result = await response.json();
        if (!response.ok)
          throw new Error(result.error || "Loader status unavailable.");
        setStats(result.stats as Stats);
        setControl(result.control as Control);
      } catch (caught) {
        if (!signal?.aborted)
          setError((caught as Error).message || "Loader status unavailable.");
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [moderatorKey],
  );

  const sendControl = useCallback(
    async (
      action: string,
      slug?: string,
      secret?: string,
      requestedControl?: string,
    ) => {
      setControlBusy(true);
      setControlError("");
      setControlMessage("");
      try {
        const response = await fetch("/api/player-chat", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Player-Moderator-Key": moderatorKey,
          },
          body: JSON.stringify({
            op: "admin",
            action,
            ...(slug ? { control: "repair", slug } : {}),
            ...(secret !== undefined ? { password: secret } : {}),
            ...(action === "game-infrastructure-control" && !slug
              ? { control: requestedControl ?? controlAction }
              : {}),
          }),
          cache: "no-store",
        });
        const result = await response.json();
        if (!response.ok)
          throw new Error(result.error || "Preloader operation failed.");
        setControlMessage(
          action === "game-infrastructure-connect"
            ? "Connected to the preloader control room."
            : action === "game-infrastructure-disconnect"
              ? "Disconnected from the preloader control room."
              : "Operation accepted. Progress will appear below.",
        );
        await refresh();
      } catch (caught) {
        setControlError(
          (caught as Error).message || "Preloader operation failed.",
        );
      } finally {
        setControlBusy(false);
        if (secret !== undefined) setPassword("");
      }
    },
    [controlAction, moderatorKey, refresh],
  );

  useEffect(() => {
    const controller = new AbortController();
    void refresh(controller.signal);
    return () => controller.abort();
  }, [refresh]);

  useEffect(() => {
    if (!control?.operation?.running) return;
    let pending = false;
    const updateIfVisible = async () => {
      if (document.visibilityState !== "visible" || pending) return;
      pending = true;
      try {
        await refresh();
      } finally {
        pending = false;
      }
    };
    const timer = window.setInterval(() => void updateIfVisible(), 5000);
    document.addEventListener("visibilitychange", updateIfVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", updateIfVisible);
    };
  }, [control?.operation?.running, refresh]);

  const games = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    return (stats?.games ?? []).filter(
      (game) =>
        (!needle ||
          `${game.title} ${game.slug}`.toLocaleLowerCase().includes(needle)) &&
        (filter === "all" || game.state === filter),
    );
  }, [stats, query, filter]);

  return (
    <div className={styles.workspace}>
      <header className={styles.heading}>
        <div>
          <p className={styles.eyebrow}>GAME DELIVERY</p>
          <h3>Preloader health and availability</h3>
          <p>
            Live status from the private asset loader. Updates are fetched on
            demand.
          </p>
        </div>
        <button type="button" onClick={() => void refresh()} disabled={loading}>
          <RefreshCw size={16} aria-hidden="true" />
          {loading ? "Refreshing…" : "Refresh"}
        </button>
      </header>

      {error && (
        <p className={styles.error} role="alert">
          <CircleAlert size={17} />
          {error}
        </p>
      )}
      {stats && (
        <>
          <section
            className={styles.adminControls}
            aria-labelledby="preloader-controls"
          >
            <div className={styles.controlHeading}>
              <div>
                <h4 id="preloader-controls">Preloader controls</h4>
                <p>
                  Uses the existing control-room credential. The password is
                  sent once over HTTPS and is never retained by this page.
                </p>
              </div>
              <span
                className={`${styles.badge} ${control?.connected ? styles.ready : ""}`}
              >
                {control?.connected
                  ? "Control session connected"
                  : "Read-only status"}
              </span>
            </div>
            {!control?.connected ? (
              <form
                className={styles.connectForm}
                onSubmit={(event) => {
                  event.preventDefault();
                  const submitted = password;
                  setPassword("");
                  void sendControl(
                    "game-infrastructure-connect",
                    undefined,
                    submitted,
                  );
                }}
              >
                <label htmlFor="preloader-password">
                  Control-room password
                </label>
                <input
                  id="preloader-password"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  maxLength={256}
                  required
                />
                <button type="submit" disabled={controlBusy || !password}>
                  {controlBusy ? "Connecting…" : "Connect controls"}
                </button>
              </form>
            ) : (
              <div className={styles.controlActions}>
                <button
                  type="button"
                  disabled={controlBusy}
                  onClick={() => {
                    if (
                      window.confirm(
                        "Verify or retry cached assets for all games?",
                      )
                    ) {
                      setControlAction("retry-all");
                      void sendControl(
                        "game-infrastructure-control",
                        undefined,
                        undefined,
                        "retry-all",
                      );
                    }
                  }}
                >
                  Verify / retry all games
                </button>
                {stats.sync?.enabled ? (
                  <>
                    <button
                      type="button"
                      disabled={controlBusy}
                      onClick={() => {
                        setControlAction("sync");
                        void sendControl(
                          "game-infrastructure-control",
                          undefined,
                          undefined,
                          "sync",
                        );
                      }}
                    >
                      Sync published catalog
                    </button>
                    {stats.sync.paused ? (
                      <button
                        type="button"
                        disabled={controlBusy}
                        onClick={() => {
                          setControlAction("resume");
                          void sendControl(
                            "game-infrastructure-control",
                            undefined,
                            undefined,
                            "resume",
                          );
                        }}
                      >
                        Resume catalog sync
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={controlBusy}
                        onClick={() => {
                          setControlAction("pause");
                          void sendControl(
                            "game-infrastructure-control",
                            undefined,
                            undefined,
                            "pause",
                          );
                        }}
                      >
                        Pause catalog sync
                      </button>
                    )}
                  </>
                ) : (
                  <p className={styles.controlsNote}>
                    Catalog synchronization is not configured in the loader.
                  </p>
                )}
                <button
                  type="button"
                  disabled={controlBusy}
                  onClick={() =>
                    void sendControl("game-infrastructure-disconnect")
                  }
                >
                  Disconnect controls
                </button>
              </div>
            )}
            {control?.operation && (
              <p className={styles.operation} role="status">
                {control.operation.running
                  ? "In progress"
                  : control.operation.state || "Idle"}
                {control.operation.label ? ` · ${control.operation.label}` : ""}
                {control.operation.startedAt
                  ? ` · Started ${new Date(control.operation.startedAt).toLocaleString("en-US")}`
                  : ""}
              </p>
            )}
            {controlError && (
              <p className={styles.error} role="alert">
                {controlError}
              </p>
            )}
            {controlMessage && (
              <p className={styles.success} role="status">
                {controlMessage}
              </p>
            )}
          </section>
          <div className={styles.summary}>
            <div className={styles.state}>
              <span
                className={`${styles.dot} ${stats.ready ? styles.healthy : styles.degraded}`}
              />
              <div>
                <strong>
                  {stats.ready
                    ? "All games ready"
                    : stats.online
                      ? "Loader needs attention"
                      : "Loader offline"}
                </strong>
                <small>
                  {stats.completed} of {stats.total} verified · {stats.failed}{" "}
                  failed
                </small>
              </div>
            </div>
            <span className={styles.updated}>
              Updated{" "}
              {stats.updatedAt
                ? new Date(stats.updatedAt).toLocaleString("en-US")
                : "not yet"}
            </span>
          </div>
          <dl className={styles.metrics}>
            <div>
              <dt>
                <Database size={15} /> Cache
              </dt>
              <dd>
                {stats.cachedFiles}/{stats.total} · {bytes(stats.cacheBytes)}
              </dd>
            </div>
            <div>
              <dt>
                <Activity size={15} /> Transfers
              </dt>
              <dd>{stats.activeTransfers} active</dd>
            </div>
            <div>
              <dt>Loader memory</dt>
              <dd>{bytes(stats.memoryBytes)}</dd>
            </div>
            <div>
              <dt>Free disk</dt>
              <dd>
                {bytes(stats.diskFreeBytes)}
                {stats.diskTotalBytes
                  ? ` / ${bytes(stats.diskTotalBytes)}`
                  : ""}
              </dd>
            </div>
            <div>
              <dt>Catalog sync</dt>
              <dd>{stats.sync?.enabled ? stats.sync.state : "Disabled"}</dd>
            </div>
            <div>
              <dt>Last sync</dt>
              <dd>
                {stats.sync?.lastSuccessAt
                  ? new Date(stats.sync.lastSuccessAt).toLocaleString("en-US")
                  : "No successful check"}
              </dd>
            </div>
          </dl>
          <div className={styles.libraryHead}>
            <div>
              <h4>Game availability</h4>
              <p>{games.length} shown · status is reported by the loader</p>
            </div>
            <div className={styles.controls}>
              <label>
                <Search size={16} aria-hidden="true" />
                <input
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search games"
                  aria-label="Search games"
                />
              </label>
              <select
                aria-label="Filter games by loader status"
                value={filter}
                onChange={(event) => setFilter(event.target.value)}
              >
                <option value="all">All statuses</option>
                <option value="ready">Ready</option>
                <option value="pending">Pending</option>
                <option value="failed">Failed</option>
              </select>
            </div>
          </div>
          <div className={styles.tableWrap}>
            <table>
              <thead>
                <tr>
                  <th>Game</th>
                  <th>Source</th>
                  <th>Status</th>
                  <th>Diagnostics</th>
                </tr>
              </thead>
              <tbody>
                {games.map((game) => (
                  <tr key={game.slug}>
                    <td>
                      {game.title}
                      <small>{game.slug}</small>
                    </td>
                    <td>{game.source}</td>
                    <td>
                      <span
                        className={`${styles.badge} ${styles[game.state] ?? ""}`}
                      >
                        {game.state}
                      </span>
                    </td>
                    <td>
                      <button
                        className={styles.detailButton}
                        type="button"
                        aria-expanded={selected === game.slug}
                        onClick={() =>
                          setSelected(selected === game.slug ? "" : game.slug)
                        }
                      >
                        {selected === game.slug ? "Hide" : "Inspect"}
                      </button>
                      {selected === game.slug && (
                        <div className={styles.diagnostic}>
                          <p>
                            Loader entry <code>{game.slug}</code> is{" "}
                            {game.state}.{" "}
                            {game.source === "Published"
                              ? "Served from the Carter Games published catalog."
                              : "Served from its pinned imported source."}
                          </p>
                          {control?.connected && (
                            <button
                              className={styles.detailButton}
                              type="button"
                              disabled={controlBusy}
                              onClick={() => {
                                if (
                                  window.confirm(
                                    `Verify and repair the cached assets for ${game.title}?`,
                                  )
                                ) {
                                  setControlAction("repair");
                                  void sendControl(
                                    "game-infrastructure-control",
                                    game.slug,
                                    undefined,
                                    "repair",
                                  );
                                }
                              }}
                            >
                              Verify / repair this game
                            </button>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!games.length && (
              <p className={styles.empty}>
                No games match this search and status filter.
              </p>
            )}
          </div>
          <p className={styles.note}>
            Control actions are executed by the loader’s existing CSRF-protected
            control room. Session credentials remain server-side and expire
            after one hour; status remains available without connecting.
          </p>
        </>
      )}
      {!stats && loading && (
        <p role="status" className={styles.empty}>
          Reading loader status…
        </p>
      )}
    </div>
  );
}
