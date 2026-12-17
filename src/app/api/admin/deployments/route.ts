import { createConnection } from "node:net";
import { allowRequest, sameOrigin } from "@/lib/proxy/security";
import { db, isAdmin } from "@/lib/player-chat/server";
import { authenticatedPlayer } from "@/lib/player-chat/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const controlSocket = "/run/carter-games-deployer/control.sock";
const actions = new Set(["status", "deploy", "rollback"]);

function address(request: Request) {
  return (
    request.headers.get("x-real-ip") ??
    request.headers.get("x-forwarded-for")?.split(",", 1)[0]?.trim() ??
    "unknown"
  );
}

async function run(action: string): Promise<unknown> {
  return await new Promise((resolve, reject) => {
    const socket = createConnection(controlSocket);
    let response = "";
    const timer = setTimeout(() => {
      socket.destroy(new Error("Deployment worker timed out."));
    }, 20_000);
    socket.setEncoding("utf8");
    socket.on("connect", () => socket.end(JSON.stringify({ action }) + "\n"));
    socket.on("data", (chunk: string) => {
      response += chunk;
      if (response.length > 256 * 1024)
        socket.destroy(
          new Error("Deployment worker response exceeded the size limit."),
        );
    });
    socket.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    socket.on("close", () => {
      clearTimeout(timer);
      try {
        const result: unknown = JSON.parse(response.trim());
        if (!result || typeof result !== "object" || Array.isArray(result))
          throw new Error(
            "Deployment worker returned an invalid status document.",
          );
        resolve(result);
      } catch (error) {
        reject(error);
      }
    });
  });
}

export async function POST(request: Request) {
  if (!sameOrigin(request))
    return Response.json(
      { error: "Cross-origin request rejected." },
      { status: 403 },
    );
  if (!isAdmin(request))
    return Response.json(
      { error: "Full administrator authorization required." },
      { status: 403 },
    );

  let action = "";
  try {
    const body: unknown = await request.json();
    if (body && typeof body === "object" && !Array.isArray(body))
      action = String((body as Record<string, unknown>).action ?? "");
  } catch {
    return Response.json({ error: "Invalid request body." }, { status: 400 });
  }
  if (!actions.has(action))
    return Response.json(
      { error: "Unknown deployment action." },
      { status: 400 },
    );

  const actor = authenticatedPlayer(request)?.id ?? "key-administrator";
  const ip = address(request);
  if (!allowRequest(`deployment-status:${ip}`, action === "status" ? 90 : 12))
    return Response.json(
      { error: "Slow down and try again shortly." },
      { status: 429 },
    );

  try {
    if (action !== "status") {
      db()
        .prepare(
          "INSERT INTO community_audit(actor,action,target,reason,created,result) VALUES(?,?, 'production', ?, ?, ?)",
        )
        .run(
          actor,
          `deployment-${action}-requested`,
          "Owner initiated a restricted production deployment operation.",
          Date.now(),
          JSON.stringify({ action }),
        );
    }
    const result = await run(action);
    return Response.json(result, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Worker unavailable.";
    const busy = /already|busy|active|running|lock/i.test(message);
    return Response.json(
      {
        error: busy
          ? "A deployment operation is already in progress."
          : "Deployment worker is unavailable.",
      },
      { status: busy ? 409 : 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
