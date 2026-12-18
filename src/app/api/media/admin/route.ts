import { NextResponse } from "next/server";
import { revalidateTag } from "next/cache";
import { db, isAdmin } from "@/lib/player-chat/server";
import { allowRequest, sameOrigin } from "@/lib/proxy/security";
import { tmdbConfigured } from "@/lib/media/tmdb";
import { getEntertainmentSettings } from "@/lib/media/settings";
import { authenticatedPlayer } from "@/lib/player-chat/auth";

export const dynamic = "force-dynamic";
function response(data: unknown, status = 200) {
  return NextResponse.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}
function denied(request: Request) {
  return !isAdmin(request);
}

export async function GET(request: Request) {
  if (denied(request))
    return response({ error: "Administrator authorization required." }, 403);
  const action = new URL(request.url).searchParams.get("action") ?? "settings";
  if (action === "health") {
    if (!tmdbConfigured())
      return response({ tmdb: "not-configured", checkedAt: Date.now() });
    if (!allowRequest("entertainment-provider-health", 10))
      return response({ error: "Health check is rate limited." }, 429);
    try {
      const result = await fetch("https://api.themoviedb.org/3/configuration", {
        headers: {
          Authorization: `Bearer ${process.env.TMDB_API_READ_ACCESS_TOKEN!.trim()}`,
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(6000),
        cache: "no-store",
      });
      return response({
        tmdb: result.ok ? "available" : "error",
        checkedAt: Date.now(),
        status: result.status,
      });
    } catch {
      return response({ tmdb: "unreachable", checkedAt: Date.now() });
    }
  }
  return response(getEntertainmentSettings());
}

export async function PUT(request: Request) {
  if (!sameOrigin(request))
    return response({ error: "Same-origin request required." }, 403);
  if (denied(request))
    return response({ error: "Administrator authorization required." }, 403);
  if (!allowRequest("entertainment-admin-write", 20))
    return response({ error: "Slow down." }, 429);
  const body = await request.text();
  if (body.length > 10_000)
    return response({ error: "Request is too large." }, 413);
  let input: unknown;
  try {
    input = JSON.parse(body);
  } catch {
    return response({ error: "Invalid request." }, 400);
  }
  if (!input || typeof input !== "object")
    return response({ error: "Invalid request." }, 400);
  const data = input as {
    enabled?: unknown;
    featuredIds?: unknown;
    reason?: unknown;
  };
  if (
    typeof data.enabled !== "boolean" ||
    !Array.isArray(data.featuredIds) ||
    data.featuredIds.length > 20 ||
    !data.featuredIds.every(
      (id) => typeof id === "string" && /^tmdb:(movie|tv):\d+$/.test(id),
    )
  )
    return response({ error: "Invalid entertainment configuration." }, 400);
  const reason =
    typeof data.reason === "string"
      ? data.reason.trim().slice(0, 300)
      : "Entertainment configuration updated";
  if (reason.length < 5)
    return response(
      { error: "Please provide a reason of at least five characters." },
      400,
    );
  const actor = authenticatedPlayer(request)?.id ?? "key-administrator";
  const now = Date.now();
  const database = db();
  database
    .prepare(
      "INSERT INTO entertainment_admin_config(key,value,actor,updated) VALUES('enabled',?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,actor=excluded.actor,updated=excluded.updated",
    )
    .run(String(data.enabled), actor, now);
  database
    .prepare(
      "INSERT INTO entertainment_admin_config(key,value,actor,updated) VALUES('featuredIds',?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,actor=excluded.actor,updated=excluded.updated",
    )
    .run(JSON.stringify([...new Set(data.featuredIds)]), actor, now);
  database
    .prepare(
      "INSERT INTO community_audit(actor,action,target,reason,created,result) VALUES(?,?,?,?,?,?)",
    )
    .run(
      actor,
      "entertainment-settings-updated",
      "entertainment",
      reason,
      now,
      JSON.stringify({
        enabled: data.enabled,
        featuredCount: new Set(data.featuredIds).size,
      }),
    );
  revalidateTag("tmdb-metadata", { expire: 0 });
  return response({ saved: true, settings: getEntertainmentSettings() });
}

export async function POST(request: Request) {
  if (!sameOrigin(request))
    return response({ error: "Same-origin request required." }, 403);
  if (denied(request))
    return response({ error: "Administrator authorization required." }, 403);
  if (!allowRequest("entertainment-admin-cache", 4))
    return response({ error: "Cache clearing is rate limited." }, 429);
  let input: { action?: unknown; reason?: unknown };
  try {
    input = (await request.json()) as { action?: unknown; reason?: unknown };
  } catch {
    return response({ error: "Invalid request." }, 400);
  }
  if (
    input.action !== "clear-cache" ||
    typeof input.reason !== "string" ||
    input.reason.trim().length < 5 ||
    input.reason.length > 300
  )
    return response(
      { error: "A valid cache action and audit reason are required." },
      400,
    );
  const actor = authenticatedPlayer(request)?.id ?? "key-administrator";
  const now = Date.now();
  db()
    .prepare(
      "INSERT INTO community_audit(actor,action,target,reason,created,result) VALUES(?,?,?,?,?,?)",
    )
    .run(
      actor,
      "entertainment-cache-cleared",
      "tmdb-metadata",
      input.reason.trim(),
      now,
      JSON.stringify({ cacheTag: "tmdb-metadata" }),
    );
  revalidateTag("tmdb-metadata", { expire: 0 });
  return response({ cleared: true });
}
