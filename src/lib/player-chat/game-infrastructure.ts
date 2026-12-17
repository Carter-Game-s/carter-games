import { createHash } from "node:crypto";
import { packGames } from "@/lib/offline-games/assets";
import { db } from "./server";

const origin = "http://127.0.0.1:8083";
type LoaderSession = {
  cookie: string;
  csrf: string;
  expiresAt: number;
};
const sessions = new Map<string, LoaderSession>();

function sessionId(actor: string) {
  return createHash("sha256").update(actor).digest("hex");
}

function validStats(value: unknown): value is {
  csrf: string;
  stats: Record<string, unknown>;
  admin: { operation?: Record<string, unknown> };
} {
  return (
    !!value &&
    typeof value === "object" &&
    typeof (value as { csrf?: unknown }).csrf === "string" &&
    !!(value as { stats?: unknown }).stats &&
    typeof (value as { stats?: unknown }).stats === "object" &&
    !!(value as { admin?: unknown }).admin &&
    typeof (value as { admin?: unknown }).admin === "object"
  );
}

async function loaderRequest(path: string, init?: RequestInit) {
  return fetch(new URL(path, origin), {
    ...init,
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(path.endsWith("/stats") ? 3000 : 8000),
  });
}

async function readAdminStats(session: LoaderSession) {
  const response = await loaderRequest("/admin/stats", {
    headers: { Cookie: session.cookie },
  });
  if (!response.ok) return null;
  const length = Number(response.headers.get("content-length") ?? 0);
  if (length > 1_000_000) return null;
  const text = await response.text();
  if (text.length > 1_000_000) return null;
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  return validStats(value) ? value : null;
}

export async function connectPreloaderAdmin(actor: string, password: unknown) {
  if (
    typeof password !== "string" ||
    password.length < 1 ||
    password.length > 256
  )
    throw new Error("Enter the existing preloader control-room password.");
  const key = sessionId(actor);
  const current = sessions.get(key);
  if (current && current.expiresAt > Date.now()) {
    const data = await readAdminStats(current);
    if (data) {
      current.csrf = data.csrf;
      return { connected: true, expiresAt: current.expiresAt };
    }
    sessions.delete(key);
  }

  const response = await loaderRequest("/admin/login", {
    method: "POST",
    headers: {
      Origin: origin,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ password }),
  });
  if (!response.ok)
    throw new Error(
      response.status === 401
        ? "Preloader password was rejected. Check it and try again."
        : "Preloader control room is unavailable.",
    );
  const cookieHeader =
    typeof response.headers.getSetCookie === "function"
      ? response.headers.getSetCookie().join(",")
      : (response.headers.get("set-cookie") ?? "");
  const cookieValue = /(?:^|[,;\s])carter_admin=([a-f0-9]{64})(?:;|$)/.exec(
    cookieHeader,
  )?.[1];
  if (!cookieValue)
    throw new Error("Preloader sign-in did not create a session.");
  const next: LoaderSession = {
    cookie: `carter_admin=${cookieValue}`,
    csrf: "",
    expiresAt: Date.now() + 60 * 60 * 1000,
  };
  const stats = await readAdminStats(next);
  if (!stats || !stats.csrf) {
    sessions.delete(key);
    throw new Error("Preloader sign-in could not verify the control session.");
  }
  next.csrf = stats.csrf;
  sessions.set(key, next);
  return { connected: true, expiresAt: next.expiresAt };
}

export async function preloaderAdminProgress(actor: string) {
  const key = sessionId(actor);
  const session = sessions.get(key);
  if (!session) return null;
  if (session.expiresAt <= Date.now()) {
    sessions.delete(key);
    return null;
  }
  const data = await readAdminStats(session);
  if (!data) {
    sessions.delete(key);
    return null;
  }
  session.csrf = data.csrf;
  return {
    connected: true,
    expiresAt: session.expiresAt,
    operation: data.admin.operation ?? null,
  };
}

export async function controlPreloader(
  actor: string,
  action: unknown,
  slug?: unknown,
) {
  const paths: Record<string, string> = {
    "retry-all": "/admin/retry",
    sync: "/admin/sync",
    pause: "/admin/pause",
    resume: "/admin/resume",
    disconnect: "/admin/logout",
  };
  if (action === "repair") {
    if (typeof slug !== "string" || !Object.hasOwn(packGames, slug))
      throw new Error("Select a game in the verified catalog.");
  } else if (typeof action !== "string" || !Object.hasOwn(paths, action)) {
    throw new Error("Unsupported preloader control action.");
  }

  const key = sessionId(actor);
  const session = sessions.get(key);
  if (!session || session.expiresAt <= Date.now()) {
    sessions.delete(key);
    throw new Error("Reconnect to the preloader control room first.");
  }
  const endpoint =
    action === "repair" ? "/admin/repair" : paths[action as string];
  db()
    .prepare(
      "INSERT INTO community_audit(actor,action,target,reason,created,result) VALUES(?,?,?,?,?,?)",
    )
    .run(
      actor,
      "game-infrastructure-" + action,
      action === "repair" ? String(slug) : "preloader",
      "Authorized game infrastructure control",
      Date.now(),
      JSON.stringify({ requested: true }),
    );
  const response = await loaderRequest(endpoint, {
    method: "POST",
    headers: {
      Origin: origin,
      Cookie: session.cookie,
      "X-CSRF-Token": session.csrf,
      "Content-Type": "application/json",
    },
    ...(action === "repair"
      ? { body: JSON.stringify({ slug }) }
      : { body: "{}" }),
  });
  if (action === "disconnect") sessions.delete(key);
  if (response.status === 401 || response.status === 403) {
    sessions.delete(key);
    throw new Error("Preloader session expired. Connect again to continue.");
  }
  if (!response.ok) {
    let message = "Preloader operation could not be started.";
    try {
      const body = await response.json();
      if (typeof body.error === "string") message = body.error.slice(0, 180);
    } catch {}
    throw new Error(message);
  }
  return { accepted: true, action, ...(action === "repair" ? { slug } : {}) };
}
