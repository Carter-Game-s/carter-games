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
  const [queueTotal, setQueueTotal] = useState(0);
  const [queueLoading, setQueueLoading] = useState(true);
  const [queueRevision, setQueueRevision] = useState(0);
  const [importQuery, setImportQuery] = useState("");
  const [importKind, setImportKind] = useState("all");
  const [importPage, setImportPage] = useState(1);
  const [importPages, setImportPages] = useState(1);
  const [importResults, setImportResults] = useState<SearchResult[]>([]);
  const [importLoading, setImportLoading] = useState(false);
  const [importError, setImportError] = useState("");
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
  function refreshQueue(status = queueStatus) {
    setQueueStatus(status);
    setQueuePage(1);
    setSelectedImports([]);
    setQueueRevision((value) => value + 1);
  }
  useEffect(() => {
    const controller = new AbortController();
    setQueueLoading(true);
    const timer = setTimeout(() => {
      void fetch(`/api/media/admin/imports?status=${queueStatus}&page=${queuePage}&q=${encodeURIComponent(queueQuery)}`, { headers, signal: controller.signal })
        .then(async (response) => {
          const data = await response.json() as { error?: string; titles?: ImportRecord[]; hasMore?: boolean; total?: number };
          if (!response.ok || !data.titles) throw new Error(data.error ?? "Queue unavailable.");
          if (!controller.signal.aborted) {
            setImports(data.titles);
            setHasMore(Boolean(data.hasMore));
            setQueueTotal(data.total ?? data.titles.length);
          }
        })
        .catch((error: unknown) => {
          if (!controller.signal.aborted) {
            setImports([]);
            setHasMore(false);
            setQueueTotal(0);
            setNotice(error instanceof Error ? error.message : "Queue unavailable.");
          }
        })
        .finally(() => { if (!controller.signal.aborted) setQueueLoading(false); });
    }, 200);
    return () => { clearTimeout(timer); controller.abort(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queueStatus, queuePage, queueQuery, queueRevision]);
  useEffect(() => {
    const controller = new AbortController();
    const q = importQuery.trim();
    setImportResults([]);
    setImportError("");
    setImportLoading(q.length >= 2);
    if (q.length < 2) { setImportPages(1); return; }
    const timer = setTimeout(() => {
      void fetch(`/api/media/admin/imports?action=search&q=${encodeURIComponent(q)}&kind=${importKind}&page=${importPage}`, { headers, signal: controller.signal })
        .then(async (response) => {
          const data = await response.json() as { error?: string; results?: SearchResult[]; totalPages?: number };
          if (!response.ok || !data.results) throw new Error(data.error ?? "Search failed.");
          if (!controller.signal.aborted) {
            setImportResults(data.results);
            setImportPages(data.totalPages ?? 1);
          }
        })
        .catch((error: unknown) => { if (!controller.signal.aborted) setImportError(error instanceof Error ? error.message : "Search failed."); })
        .finally(() => { if (!controller.signal.aborted) setImportLoading(false); });
    }, 300);
    return () => { clearTimeout(timer); controller.abort(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [importQuery, importKind, importPage, queueRevision]);
  async function importTitle(item: SearchResult) {
    setBusy(true);
    setNotice("");
    try {
      const response = await fetch("/api/media/admin/imports", {
        method: "POST", headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({ action: "import-title", kind: item.kind, id: item.id }),
      });
      const data = await response.json() as { error?: string; importStatus?: ImportRecord["status"]; queued?: number };
      if (!response.ok || !data.importStatus) throw new Error(data.error ?? "Import failed.");
      setNotice(data.queued ? `${item.title} added to pending approvals.` : `${item.title} is already ${data.importStatus}.`);
      setQueueQuery("");
      refreshQueue("pending");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Import failed.");
    } finally { setBusy(false); }
  }
  async function selectAllImports() {
    setBusy(true);
    try {
      const response = await fetch(`/api/media/admin/imports?action=select-all&q=${encodeURIComponent(queueQuery)}`, { headers });
      const data = await response.json() as { error?: string; ids?: string[] };
      if (!response.ok || !data.ids) throw new Error(data.error ?? "Selection failed.");
      setSelectedImports(data.ids);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Selection failed.");
    } finally { setBusy(false); }
  }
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
      setQueueQuery("");
      refreshQueue("pending");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "TMDB import failed.");
    } finally {
      setBusy(false);
    }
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
      refreshQueue();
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
        <div className="mt-4 rounded border p-3">
          <h4 className="font-semibold">Search TMDB for new titles</h4>
          <div className="flex flex-wrap gap-2">
            <input aria-label="Search all TMDB titles" placeholder="Search any movie or TV show" value={importQuery} maxLength={100} disabled={busy}
              onChange={(event) => { setImportQuery(event.target.value); setImportPage(1); }} />
            <select aria-label="TMDB media type" value={importKind} disabled={busy}
              onChange={(event) => { setImportKind(event.target.value); setImportPage(1); }}>
              <option value="all">Movies &amp; TV</option><option value="movie">Movies</option><option value="tv">TV shows</option>
            </select>
          </div>
          {importLoading && <p role="status">Searching TMDB…</p>}
          {importError && <p role="alert">{importError}</p>}
          {!importLoading && !importError && importQuery.trim().length >= 2 && importResults.length === 0 && <p>No titles found on this page.</p>}
          <ul className="mt-2 max-h-96 space-y-2 overflow-auto">
            {importResults.map((item) => (
              <li key={`${item.kind}:${item.id}`} className="flex items-center gap-3 border-t py-2">
                {item.poster && <Image src={item.poster} alt="" width={48} height={72} unoptimized />}
                <div className="min-w-0 flex-1">
                  <strong>{item.title}</strong>
                  <p className="text-sm">{item.released.slice(0, 4) || "Unknown year"} · {item.kind === "tv" ? "TV show" : "Movie"}</p>
                </div>
                <button type="button" disabled={busy || !!item.importStatus} onClick={() => void importTitle(item)}>
                  {item.importStatus ? `Already ${item.importStatus}` : "Add to queue"}
                </button>
              </li>
            ))}
          </ul>
          {importQuery.trim().length >= 2 && <div className="flex gap-2">
            <button type="button" disabled={busy || importLoading || importPage === 1} onClick={() => setImportPage((page) => page - 1)}>Previous results</button>
            <span>Page {importPage} of {importPages}</span>
            <button type="button" disabled={busy || importLoading || importPage >= importPages} onClick={() => setImportPage((page) => page + 1)}>Next results</button>
          </div>}
        </div>
        <label className="mt-4 block">Search imported titles
          <input aria-label="Search imported titles" value={queueQuery} maxLength={100} disabled={busy}
            onChange={(event) => { setQueueQuery(event.target.value); setQueuePage(1); setSelectedImports([]); setQueueLoading(true); }}
            placeholder="Filter the approval queue by title" className="mt-1 w-full" />
        </label>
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
              onClick={() => { setQueueLoading(true); refreshQueue(status); }}
            >
              {status[0].toUpperCase() + status.slice(1)}
            </button>
          ))}
          {queueStatus === "pending" && (
            <button
              type="button"
              disabled={busy || queueLoading || selectedImports.length === 0}
              onClick={() => void reviewImports(selectedImports, "approved")}
            >
              Approve selected ({selectedImports.length})
            </button>
          )}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button type="button" disabled={busy || queueLoading || queuePage === 1} onClick={() => { setQueueLoading(true); setQueuePage((page) => page - 1); }}>Previous</button>
          <span>Page {queuePage} · {queueTotal} matching titles</span>
          <button type="button" disabled={busy || queueLoading || !hasMore} onClick={() => { setQueueLoading(true); setQueuePage((page) => page + 1); }}>Next</button>
          {queueStatus === "pending" && <>
            <button type="button" disabled={busy || queueLoading || !queueTotal} onClick={() => void selectAllImports()}>Select all {queueTotal} matching titles</button>
            <button type="button" disabled={busy || queueLoading || !imports.length} onClick={() => setSelectedImports((current) => [...new Set([...current, ...imports.map((item) => `tmdb:${item.kind}:${item.id}`)])].slice(0, 5000))}>Select page</button>
            <button type="button" disabled={busy || !selectedImports.length} onClick={() => setSelectedImports([])}>Clear selection</button>
          </>}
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
          {queueLoading && <li role="status">Loading queue…</li>}
          {!queueLoading && imports.map((item) => {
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
                    checked={selectedImports.includes(id)}
                    disabled={busy}
                    onChange={(event) =>
                      setSelectedImports((current) =>
                        event.target.checked
                          ? [...new Set([...current, id])].slice(0, 5000)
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
          {!queueLoading && imports.length === 0 && (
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
