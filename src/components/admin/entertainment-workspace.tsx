"use client";
import Image from "next/image";
import { useEffect, useState } from "react";
import type { TmdbTitle } from "@/lib/media/tmdb";

type Settings = { enabled: boolean; featuredIds: string[] };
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
          Search TMDB titles and select up to five. Featured metadata does not
          grant playback rights.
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
