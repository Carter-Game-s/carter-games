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
  sync?: { enabled: boolean; state: string; lastSuccessAt: string | null };
};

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
      } catch (caught) {
        if (!signal?.aborted)
          setError((caught as Error).message || "Loader status unavailable.");
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [moderatorKey],
  );

  useEffect(() => {
    const controller = new AbortController();
    void refresh(controller.signal);
    return () => controller.abort();
  }, [refresh]);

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
                        <p className={styles.diagnostic}>
                          Loader entry <code>{game.slug}</code> is {game.state}.{" "}
                          {game.source === "Published"
                            ? "This game is served from the Carter Games published catalog."
                            : "This game is served from its pinned imported source."}{" "}
                          The per-game integrity repair action remains in the
                          loader control room.
                        </p>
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
            The loader’s existing authenticated control room remains
            authoritative for cache repair, retries, and synchronization
            controls. This section is read-only so the website does not
            duplicate or weaken the loader’s independent CSRF-protected admin
            session.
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
