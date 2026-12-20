"use client";
import Image from "next/image";
import { useEffect, useState } from "react";
import type { TmdbTitle } from "@/lib/media/tmdb";

type Settings = { enabled: boolean; featuredIds: string[] };
type ImportRecord = TmdbTitle & {
  status: "pending" | "approved" | "rejected";
  addedAt: number;
};
type SearchResult = TmdbTitle & { importStatus: ImportRecord["status"] | null };
type Health =
  "not-checked" | "available" | "not-configured" | "error" | "unreachable";
export default function EntertainmentWorkspace({
  adminKey,
}: {
  adminKey: string;
}) {
  const [settings, setSettings] = useState<Settings>({
    enabled: true,
    featuredIds: [],
  });
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<TmdbTitle[]>([]);
  const [health, setHealth] = useState<Health>("not-checked");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [reason, setReason] = useState("");
  const [queueStatus, setQueueStatus] =
    useState<ImportRecord["status"]>("pending");
  const [imports, setImports] = useState<ImportRecord[]>([]);
  const [queuePage, setQueuePage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [queueQuery, setQueueQuery] = useState("");
  const [queueInput, setQueueInput] = useState("");
  const [queueTotal, setQueueTotal] = useState(0);
  const [queueLoading, setQueueLoading] = useState(true);
  const [allSelected, setAllSelected] = useState<number | null>(null);
  const [tmdbQuery, setTmdbQuery] = useState("");
  const [tmdbKind, setTmdbKind] = useState("all");
  const [tmdbResults, setTmdbResults] = useState<SearchResult[]>([]);
  const [tmdbPage, setTmdbPage] = useState(1);
  const [tmdbPages, setTmdbPages] = useState(1);
  const [searched, setSearched] = useState<{ query: string; kind: string } | null>(null);
  const [selectedImports, setSelectedImports] = useState<string[]>([]);
  const [reviewReason, setReviewReason] = useState("");
  const headers = { "X-Player-Moderator-Key": adminKey };
  useEffect(() => {
    let active = true;
    void fetch("/api/media/admin", { headers })
      .then(async (response) => {
        if (!response.ok)
          throw new Error("Could not load entertainment settings.");
        return response.json() as Promise<Settings>;
      })
      .then((data) => {
        if (active) setSettings(data);
      })
      .catch((error: unknown) => {
        if (active)
          setNotice(
            error instanceof Error ? error.message : "Could not load settings.",
          );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
    // Administrator key is stable for the mounted workspace.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  async function requestImports(status: ImportRecord["status"], page: number, query: string) {
    const response = await fetch(`/api/media/admin/imports?status=${status}&page=${page}&q=${encodeURIComponent(query)}`, { headers });
    const data = await response.json() as { error?: string; titles?: ImportRecord[]; hasMore?: boolean; total?: number };
    if (!response.ok || !data.titles) throw new Error(data.error ?? "Could not load the approval queue.");
    return { titles: data.titles, hasMore: Boolean(data.hasMore), total: data.total ?? 0 };
  }

  async function loadImports(status = queueStatus, page = queuePage, query = queueQuery) {
    const data = await requestImports(status, page, query);
    setImports(data.titles);
    setHasMore(data.hasMore);
    setQueueTotal(data.total);
    setSelectedImports([]);
    setAllSelected(null);
  }

  useEffect(() => {
    let active = true;
    setQueueLoading(true);
    void requestImports(queueStatus, queuePage, queueQuery)
      .then((data) => {
        if (!active) return;
        setImports(data.titles);
        setHasMore(data.hasMore);
        setQueueTotal(data.total);
        setSelectedImports([]);
      })
      .catch((error: unknown) => {
        if (active) {
          setNotice(error instanceof Error ? error.message : "Queue unavailable.");
          setImports([]);
          setQueueTotal(0);
          setHasMore(false);
          setAllSelected(null);
        }
      })
      .finally(() => { if (active) setQueueLoading(false); });
    return () => { active = false; };
    // Administrator key is stable for the mounted workspace.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queueStatus, queuePage, queueQuery]);
  useEffect(() => {
    const value = query.trim();
    if (value.length < 2) {
      setResults([]);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void fetch(`/api/media?action=search&q=${encodeURIComponent(value)}`, {
        signal: controller.signal,
      })
        .then(async (response) => {
          if (!response.ok) throw new Error("TMDB search unavailable");
          return response.json();
        })
        .then((data: { results?: TmdbTitle[] }) =>
          setResults(data.results ?? []),
        )
        .catch(() => {
          if (!controller.signal.aborted) setResults([]);
        });
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);
  async function checkHealth() {
    setBusy(true);
    setNotice("");
    try {
      const response = await fetch("/api/media/admin?action=health", {
        headers,
      });
      const data = (await response.json()) as { tmdb?: Health };
      setHealth(data.tmdb ?? "error");
    } catch {
      setHealth("unreachable");
    } finally {
      setBusy(false);
    }
  }
  async function save(next: Settings) {
    if (reason.trim().length < 5) {
      setNotice("Add a reason before saving changes.");
      return;
    }
    setBusy(true);
    setNotice("");
    try {
      const response = await fetch("/api/media/admin", {
        method: "PUT",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({ ...next, reason }),
      });
      const data = (await response.json()) as {
        error?: string;
        settings?: Settings;
      };
      if (!response.ok || !data.settings)
        throw new Error(data.error ?? "Settings were not saved.");
      setSettings(data.settings);
      setReason("");
      setNotice("Entertainment settings saved and audited.");
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : "Settings were not saved.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function clearCache() {
    if (reason.trim().length < 5) {
      setNotice("Add a reason before clearing the metadata cache.");
      return;
    }
    if (
      !window.confirm(
        "Clear cached TMDB metadata? New requests will refresh from TMDB.",
      )
    )
      return;
    setBusy(true);
    setNotice("");
    try {
      const response = await fetch("/api/media/admin", {
        method: "POST",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({ action: "clear-cache", reason }),
      });
      const data = (await response.json()) as {
        error?: string;
        cleared?: boolean;
      };
      if (!response.ok || !data.cleared)
        throw new Error(data.error ?? "Cache could not be cleared.");
      setReason("");
      setNotice("TMDB metadata cache cleared and audited.");
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : "Cache could not be cleared.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function fetchImports(action: "fetch-popular-all" | "fetch-south-park") {
    setBusy(true);
    setNotice("");
    try {
      const response = await fetch("/api/media/admin/imports", {
        method: "POST",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = (await response.json()) as {
        error?: string;
        queued?: number;
        received?: number;
      };
      if (!response.ok) throw new Error(data.error ?? "TMDB import failed.");
      setNotice(
        `${action === "fetch-popular-all" ? "Popular movies and TV fetch" : "South Park match"} complete: ${data.queued ?? 0} pending title${data.queued === 1 ? "" : "s"} added (${data.received ?? 0} returned). Existing approvals and rejections were preserved.`,
      );
      await loadImports("pending", 1, "");
      setQueueQuery("");
      setQueueInput("");
      setQueueStatus("pending");
      setQueuePage(1);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "TMDB import failed.");
    } finally {
      setBusy(false);
    }
  }
  async function searchTmdb(page = 1, query = tmdbQuery.trim(), kind = tmdbKind) {
    if (query.length < 2) return;
    setBusy(true);
    setNotice("");
    try {
      const response = await fetch(`/api/media/admin/imports?action=search-tmdb&q=${encodeURIComponent(query)}&kind=${encodeURIComponent(kind)}&page=${page}`, { headers });
      const data = await response.json() as { results?: SearchResult[]; error?: string; page?: number; totalPages?: number };
      if (!response.ok || !data.results) throw new Error(data.error ?? "TMDB search failed.");
      setTmdbResults(data.results);
      setTmdbPage(data.page ?? page);
      setTmdbPages(data.totalPages ?? 1);
      setSearched({ query, kind });
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "TMDB search failed.");
    } finally { setBusy(false); }
  }

  async function importTitle(item: SearchResult) {
    setBusy(true);
    setNotice("");
    try {
      const response = await fetch("/api/media/admin/imports", {
        method: "POST",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({ action: "import-title", id: `tmdb:${item.kind}:${item.id}` }),
      });
      const data = await response.json() as { error?: string; status?: ImportRecord["status"] };
      const status = data.status;
      if (!response.ok || !status) throw new Error(data.error ?? "Import failed.");
      setTmdbResults((results) => results.map((result) => result.id === item.id && result.kind === item.kind ? { ...result, importStatus: status } : result));
      setNotice(`${item.title}: ${status === "pending" ? "added to approval queue" : status}.`);
      await loadImports("pending", 1, "");
      setQueueStatus("pending");
      setQueuePage(1);
      setQueueQuery("");
      setQueueInput("");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Import failed.");
    } finally { setBusy(false); }
  }

  async function approveAll() {
    if (!allSelected || queueStatus !== "pending" || queueLoading) return;
    if (!window.confirm(`Approve all ${allSelected} ${queueQuery ? "matching" : "pending"} titles across every page?`)) return;
    setBusy(true);
    setNotice("");
    try {
      const response = await fetch("/api/media/admin/imports", {
        method: "POST",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({ action: "review-all", status: "approved", query: queueQuery, expectedCount: allSelected, reason: reviewReason }),
      });
      const data = await response.json() as { error?: string; changed?: number };
      if (!response.ok) throw new Error(data.error ?? "Bulk approval failed.");
      setNotice(`${data.changed ?? 0} titles approved.`);
      setReviewReason("");
      setTmdbResults([]);
      setSearched(null);
      await loadImports("pending", 1);
      setQueuePage(1);
    } catch (error) {
      setAllSelected(null);
      setNotice(error instanceof Error ? error.message : "Bulk approval failed.");
    } finally { setBusy(false); }
  }

  async function reviewImports(ids: string[], status: "approved" | "rejected") {
    if (!ids.length) return;
    if (
      status === "rejected" &&
      !window.confirm(
        `Reject ${ids.length} selected title${ids.length === 1 ? "" : "s"}? Rejected titles will be skipped on future imports.`,
      )
    )
      return;
    setBusy(true);
    setNotice("");
    try {
      const response = await fetch("/api/media/admin/imports", {
        method: "POST",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({
          action: "review",
          ids,
          status,
          reason: reviewReason,
        }),
      });
      const data = (await response.json()) as {
        error?: string;
        changed?: number;
      };
      if (!response.ok) throw new Error(data.error ?? "Review failed.");
      setNotice(
        `${data.changed ?? 0} title${data.changed === 1 ? "" : "s"} ${status}.`,
      );
      setReviewReason("");
      setTmdbResults((results) => results.map((item) => ids.includes(`tmdb:${item.kind}:${item.id}`) ? { ...item, importStatus: status } : item));
      await loadImports(queueStatus, 1);
      setQueuePage(1);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Review failed.");
    } finally {
      setBusy(false);
    }
  }
  const healthLabel =
    health === "available"
      ? "Available"
      : health === "not-configured"
        ? "Token not configured"
        : health === "error"
          ? "Provider returned an error"
          : health === "unreachable"
            ? "Provider unreachable"
            : "Not checked";
  return (
    <section className="space-y-5" aria-label="Entertainment administration">
      {notice && <p role="status">{notice}</p>}
      <div className="rounded border p-4">
        <h3 className="font-semibold">TMDB approval queue</h3>
        <p className="text-sm opacity-75">
          Fetch candidate metadata, inspect artwork and approve only the titles
          you want public. Imports never create playback sources.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void fetchImports("fetch-popular-all")}
          >
            Import popular movies & TV (up to 400)
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void fetchImports("fetch-south-park")}
          >
            Queue South Park (1997)
          </button>
        </div>
        <div className="mt-4 border-t pt-4">
          <h4 className="font-semibold">Search TMDB and import missing titles</h4>
          <form className="mt-2 flex flex-wrap gap-2" onSubmit={(event) => { event.preventDefault(); void searchTmdb(); }}>
            <input aria-label="Search all TMDB titles" value={tmdbQuery} onChange={(event) => setTmdbQuery(event.target.value)} placeholder="Movie or TV show title" maxLength={100} />
            <select aria-label="TMDB media type" value={tmdbKind} onChange={(event) => setTmdbKind(event.target.value)}>
              <option value="all">Movies and TV</option><option value="movie">Movies</option><option value="tv">TV shows</option>
            </select>
            <button type="submit" disabled={busy || tmdbQuery.trim().length < 2}>Search TMDB</button>
          </form>
          {searched && (
            <div className="mt-3 space-y-2">
              <p>Results for “{searched.query}” · Page {tmdbPage} of {tmdbPages}</p>
              {tmdbResults.length === 0 && <p>No matching titles.</p>}
              {tmdbResults.map((item) => (
                <div key={`${item.kind}:${item.id}`} className="flex items-center gap-3 border-t py-2">
                  {item.poster && <Image src={item.poster} alt="" width={42} height={63} unoptimized />}
                  <div className="flex-1"><strong>{item.title}</strong><p className="text-sm">{item.released.slice(0, 4)} · {item.kind === "tv" ? "TV show" : "Movie"}</p></div>
                  <button type="button" disabled={busy || item.importStatus !== null} onClick={() => void importTitle(item)}>
                    {item.importStatus ? item.importStatus[0].toUpperCase() + item.importStatus.slice(1) : "Import"}
                  </button>
                </div>
              ))}
              <div className="flex gap-2">
                <button type="button" disabled={busy || tmdbPage <= 1} onClick={() => void searchTmdb(tmdbPage - 1, searched.query, searched.kind)}>Previous results</button>
                <button type="button" disabled={busy || tmdbPage >= tmdbPages} onClick={() => void searchTmdb(tmdbPage + 1, searched.query, searched.kind)}>Next results</button>
              </div>
            </div>
          )}
        </div>
        <form className="mt-4 flex flex-wrap gap-2" onSubmit={(event) => {
          event.preventDefault(); setQueueQuery(queueInput.trim()); setQueuePage(1); setSelectedImports([]); setAllSelected(null);
        }}>
          <input aria-label="Search imported titles" placeholder="Search imported titles" value={queueInput} maxLength={100} onChange={(event) => setQueueInput(event.target.value)} />
          <button type="submit" disabled={busy || queueLoading}>Search queue</button>
          <button type="button" disabled={busy || queueLoading} onClick={() => { setQueueInput(""); setQueueQuery(""); setQueuePage(1); setAllSelected(null); setSelectedImports([]); }}>Clear search</button>
        </form>
        <div
          className="mt-4 flex flex-wrap items-center gap-2"
          role="tablist"
          aria-label="Import review status"
        >
          {(["pending", "approved", "rejected"] as const).map((status) => (
            <button
              key={status}
              type="button"
              role="tab"
              aria-selected={queueStatus === status}
              disabled={busy}
              onClick={() => { setQueueStatus(status); setQueuePage(1); setSelectedImports([]); setAllSelected(null); }}
            >
              {status[0].toUpperCase() + status.slice(1)}
            </button>
          ))}
          {queueStatus === "pending" && (
            <button
              type="button"
              disabled={busy || queueLoading || (allSelected === null && selectedImports.length === 0)}
              onClick={() => allSelected !== null ? void approveAll() : void reviewImports(selectedImports, "approved")}
            >
              Approve selected ({allSelected ?? selectedImports.length})
            </button>
          )}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button type="button" disabled={busy || queuePage === 1} onClick={() => setQueuePage((page) => page - 1)}>Previous</button>
          <span>Page {queuePage} · {queueTotal} matching titles</span>
          <button type="button" disabled={busy || !hasMore} onClick={() => setQueuePage((page) => page + 1)}>Next</button>
          {queueStatus === "pending" && queueTotal > 0 && (
            <>
              <button type="button" disabled={busy || queueLoading || allSelected !== null} onClick={() => setSelectedImports(imports.map((item) => `tmdb:${item.kind}:${item.id}`))}>Select page</button>
              <button type="button" disabled={busy || queueLoading} onClick={() => { setAllSelected(queueTotal); setSelectedImports([]); }}>Select all ({queueTotal})</button>
              <button type="button" disabled={busy || queueLoading || (allSelected === null && !selectedImports.length)} onClick={() => { setAllSelected(null); setSelectedImports([]); }}>Clear selection</button>
            </>
          )}
        </div>
        <label className="mt-3 block text-sm">
          Review reason
          <input
            value={reviewReason}
            onChange={(event) => setReviewReason(event.target.value)}
            maxLength={300}
            placeholder="Optional reviewer note"
            className="mt-1 w-full"
          />
        </label>
        <ul className="mt-4 space-y-3">
          {imports.map((item) => {
            const id = `tmdb:${item.kind}:${item.id}`;
            return (
              <li
                key={id}
                className="flex flex-wrap items-start gap-3 border-t py-3"
              >
                {queueStatus === "pending" && (
                  <input
                    type="checkbox"
                    aria-label={`Select ${item.title}`}
                    checked={allSelected !== null || selectedImports.includes(id)}
                    disabled={busy || queueLoading || allSelected !== null}
                    onChange={(event) =>
                      setSelectedImports((current) =>
                        event.target.checked
                          ? [...current, id].slice(0, 60)
                          : current.filter((value) => value !== id),
                      )
                    }
                  />
                )}
                {item.poster ? (
                  <Image
                    src={item.poster}
                    alt={`${item.title} poster`}
                    width={72}
                    height={108}
                    unoptimized
                  />
                ) : (
                  <div className="grid h-[108px] w-[72px] place-items-center border text-xs">
                    No poster
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-2">
                    <strong>{item.title}</strong>
                    <span>
                      {item.released.slice(0, 4) || "Year unavailable"} ·{" "}
                      {item.kind === "tv" ? "TV show" : "Movie"}
                    </span>
                    {queueStatus !== "pending" && <span>· {queueStatus}</span>}
                  </div>
                  <p className="mt-1 text-sm opacity-75">
                    {item.description || "Overview unavailable."}
                  </p>
                  {queueStatus === "pending" && (
                    <div className="mt-2 flex gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void reviewImports([id], "approved")}
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void reviewImports([id], "rejected")}
                      >
                        Reject
                      </button>
                    </div>
                  )}
                </div>
              </li>
            );
          })}
          {imports.length === 0 && (
            <li className="py-4 text-sm opacity-70">
              No {queueStatus} imports.
            </li>
          )}
        </ul>
      </div>
      <div className="rounded border p-4">
        <h3 className="font-semibold">Section availability</h3>
        <p className="text-sm opacity-75">
          Turn off Movies &amp; TV for visitors without affecting games or other
          site features.
        </p>
        <label className="mt-3 flex items-center gap-2">
          <input
            type="checkbox"
            checked={settings.enabled}
            disabled={loading || busy}
            onChange={(event) =>
              setSettings({ ...settings, enabled: event.target.checked })
            }
          />{" "}
          Entertainment enabled
        </label>
      </div>
      <div className="rounded border p-4">
        <h3 className="font-semibold">Metadata provider</h3>
        <p className="text-sm opacity-75">
          TMDB status: <strong>{healthLabel}</strong>
        </p>
        <p className="text-sm opacity-75">
          API tokens are read from the private server environment. They are
          never displayed here.
        </p>
        <button
          type="button"
          disabled={busy}
          onClick={() => void checkHealth()}
        >
          Check TMDB connection
        </button>
        <button
          type="button"
          disabled={busy || reason.trim().length < 5}
          onClick={() => void clearCache()}
        >
          Clear metadata cache
        </button>
        <p className="mt-2 text-xs opacity-70">
          TMDB health checks do not verify content rights. VidLink is disabled
          because its public documentation does not establish licensing.
        </p>
      </div>
      <div className="rounded border p-4">
        <h3 className="font-semibold">Featured titles</h3>
        <p className="text-sm opacity-75">
          Select up to five approved titles to feature. Metadata approval does
          not grant playback rights.
        </p>
        <input
          aria-label="Find featured titles"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search movies and series"
          className="mt-3 w-full"
        />
        <div className="mt-3 flex flex-wrap gap-2">
          {settings.featuredIds.map((id) => (
            <button
              key={id}
              type="button"
              disabled={busy}
              onClick={() =>
                setSettings({
                  ...settings,
                  featuredIds: settings.featuredIds.filter(
                    (value) => value !== id,
                  ),
                })
              }
            >
              {id} ×
            </button>
          ))}
        </div>
        {results.length > 0 && (
          <ul className="mt-3 max-h-64 space-y-2 overflow-auto">
            {results.map((item) => {
              const id = `tmdb:${item.kind}:${item.id}`;
              const selected = settings.featuredIds.includes(id);
              return (
                <li key={id}>
                  <button
                    type="button"
                    disabled={
                      busy || (!selected && settings.featuredIds.length >= 5)
                    }
                    onClick={() =>
                      setSettings({
                        ...settings,
                        featuredIds: selected
                          ? settings.featuredIds.filter((value) => value !== id)
                          : [...settings.featuredIds, id],
                      })
                    }
                    className="flex w-full items-center gap-3 text-left"
                  >
                    {item.poster && (
                      <Image
                        src={item.poster}
                        alt=""
                        width={36}
                        height={54}
                        unoptimized
                      />
                    )}
                    <span>
                      {item.title} · {item.released.slice(0, 4)} · {item.kind}
                    </span>
                    <span>{selected ? "Featured" : "Add"}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <label className="block">
        Audit reason
        <input
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          maxLength={300}
          placeholder="Why are you changing entertainment settings?"
          className="mt-1 w-full"
        />
      </label>
      <button
        type="button"
        disabled={loading || busy || reason.trim().length < 5}
        onClick={() => void save(settings)}
      >
        Save entertainment settings
      </button>
    </section>
  );
}
