"use client";

import { useCallback, useEffect, useState } from "react";

type DeploymentStatus = {
  currentCommit?: string;
  latestCommit?: string;
  active?: boolean;
  phase?: string;
  lastSuccess?: string;
  serviceHealth?: boolean;
  disk?: { availableBytes: number; totalBytes: number };
  operation?: {
    action?: string;
    error?: string | null;
    result?: { commit?: string } | null;
  };
  history?: Array<{
    commit: string;
    status: string;
    startedAt?: string;
    finishedAt?: string;
  }>;
  log?: string[];
};

const timestamp = (value?: string) => {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.valueOf())
    ? "—"
    : new Intl.DateTimeFormat("en-US", {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(date);
};

const gib = (value = 0) => `${(value / 1024 ** 3).toFixed(1)} GiB`;

export default function DeploymentWorkspace({
  ownerKey,
}: {
  ownerKey: string;
}) {
  const [status, setStatus] = useState<DeploymentStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const request = useCallback(
    async (action: "status" | "deploy" | "rollback") => {
      setError("");
      const response = await fetch("/api/admin/deployments", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Player-Moderator-Key": ownerKey,
        },
        body: JSON.stringify({ action }),
        cache: "no-store",
      });
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.error || "Deployment request failed.");
      setStatus(data);
      if (action !== "status")
        setMessage(data.message || `Deployment ${action} requested.`);
    },
    [ownerKey],
  );

  useEffect(() => {
    let live = true;
    const refresh = async () => {
      try {
        const response = await fetch("/api/admin/deployments", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Player-Moderator-Key": ownerKey,
          },
          body: JSON.stringify({ action: "status" }),
          cache: "no-store",
        });
        const data = await response.json();
        if (live && response.ok) setStatus(data);
      } catch {
        if (live) setError("Deployment status is unavailable.");
      }
    };
    void refresh();
    const timer = window.setInterval(refresh, 8000);
    return () => {
      live = false;
      window.clearInterval(timer);
    };
  }, [ownerKey]);

  const run = async (action: "deploy" | "rollback") => {
    const prompt =
      action === "deploy"
        ? "Deploy the latest verified master release?"
        : "Roll back to the previous verified release?";
    if (!window.confirm(prompt)) return;
    setBusy(true);
    setMessage("");
    try {
      await request(action);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Request failed.");
    } finally {
      setBusy(false);
    }
  };

  const diskAvailable = status?.disk?.availableBytes;
  const diskTotal = status?.disk?.totalBytes;
  const diskUsedPercent =
    diskAvailable !== undefined && diskTotal
      ? Math.max(0, Math.min(100, 100 - (diskAvailable / diskTotal) * 100))
      : undefined;

  return (
    <section aria-labelledby="deployment-heading">
      <h2 id="deployment-heading">Deployments</h2>
      <p>
        Production releases use the restricted worker. Builds check disk
        headroom before staging a release.
      </p>
      <dl>
        <dt>Current commit</dt>
        <dd>
          <code>{status?.currentCommit ?? "Loading…"}</code>
        </dd>
        <dt>Latest master commit</dt>
        <dd>
          <code>{status?.latestCommit ?? "—"}</code>
        </dd>
        <dt>Status</dt>
        <dd>{status?.active ? status.phase || "In progress" : "Idle"}</dd>
        <dt>Production health</dt>
        <dd>
          {status?.serviceHealth === undefined
            ? "Checking…"
            : status.serviceHealth
              ? "Healthy"
              : "Unhealthy"}
        </dd>
        <dt>Available disk</dt>
        <dd>
          {diskAvailable === undefined
            ? "Checking…"
            : `${gib(diskAvailable)} of ${gib(diskTotal)}`}
        </dd>
        <dt>Disk used</dt>
        <dd>
          {diskUsedPercent === undefined
            ? "—"
            : `${diskUsedPercent.toFixed(0)}%`}
        </dd>
        <dt>Last successful deployment</dt>
        <dd>{timestamp(status?.lastSuccess)}</dd>
      </dl>
      <button
        disabled={
          busy ||
          status?.active ||
          !status?.latestCommit ||
          status.latestCommit === status.currentCommit
        }
        onClick={() => void run("deploy")}
      >
        Deploy latest master
      </button>{" "}
      <button
        disabled={busy || status?.active}
        onClick={() => void run("rollback")}
      >
        Rollback
      </button>{" "}
      <button disabled={busy} onClick={() => void request("status")}>
        Refresh status
      </button>
      {status?.active && (
        <p role="status">
          {status.operation?.action === "rollback"
            ? "Restoring the previous verified release…"
            : "Building and deploying…"}
        </p>
      )}
      {busy && <p role="status">Submitting request…</p>}
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
      {status?.operation?.error && <p role="alert">{status.operation.error}</p>}
      {!!status?.history?.length && (
        <>
          <h3>History</h3>
          <ol>
            {status.history
              .slice()
              .reverse()
              .map((item, i) => (
                <li key={`${item.commit}-${i}`}>
                  <code>{item.commit}</code> — {item.status} ·{" "}
                  {timestamp(item.startedAt)}
                </li>
              ))}
          </ol>
        </>
      )}
      {!!status?.log?.length && (
        <>
          <h3>Worker log</h3>
          <pre
            aria-label="Deployment worker logs"
            style={{ maxHeight: 320, overflow: "auto", whiteSpace: "pre-wrap" }}
          >
            {status.log.join("\n")}
          </pre>
        </>
      )}
    </section>
  );
}
