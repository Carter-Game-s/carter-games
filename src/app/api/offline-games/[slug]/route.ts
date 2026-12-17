import { gameRuntime } from "@/lib/offline-games/runtime";
import { hotGame, rememberGame } from "@/lib/offline-games/hot-cache";
import { loadGame, packGames } from "@/lib/offline-games/assets";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "private, no-store",
  Vary: "Accept-Encoding",
  "Content-Security-Policy":
    "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob: data:; style-src 'unsafe-inline' blob: data:; img-src blob: data:; font-src blob: data:; media-src blob: data:; connect-src blob: data:; worker-src blob: data:; frame-src blob: data:; object-src 'none'; base-uri 'none'; form-action 'none'; sandbox allow-scripts allow-pointer-lock",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
};
const inFlight = new Map<string, Promise<Blob>>();
const deliveryRevision = "3";

function preparePackedGame(slug: string, data: Uint8Array<ArrayBufferLike>) {
  if (slug !== "pack-2048") return data;

  // The upstream single-file 2048 page references a stylesheet that is not
  // included in its pinned HTML blob. Remove only that missing optional font
  // import so the game uses its existing system-font fallback offline.
  const html = Buffer.from(data).toString("utf8");
  return Buffer.from(
    html.replace(
      /@import\s+url\(["']?fonts\/clear-sans\.css["']?\)\s*;?/gi,
      "",
    ),
  );
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;
  if (!Object.hasOwn(packGames, slug))
    return new Response("Game not found.", { status: 404, headers });
  try {
    const { prefix, revision } = await gameRuntime();
    const key = `html-v${deliveryRevision}-${packGames[slug].blob}-${revision}`;
    const etag = `"${key}"`;
    const responseHeaders = {
      ...headers,
      ETag: etag,
      "Cache-Control": "private, max-age=300",
    };
    if (
      request.headers
        .get("if-none-match")
        ?.split(/,\s*/)
        .some((tag) => tag === "*" || tag.replace(/^W\//, "") === etag)
    )
      return new Response(null, { status: 304, headers: responseHeaders });
    let body = hotGame(key);
    if (!body) {
      let pending = inFlight.get(key);
      if (!pending) {
        if (inFlight.size >= 3)
          return new Response(
            '<!doctype html><title>Game service busy</title><p>Other games are loading. Please try again shortly.</p><script>parent.postMessage({type:"orbit-game-busy"},"*")</script>',
            { status: 503, headers: { ...headers, "Retry-After": "2" } },
          );
        pending = loadGame(slug)
          .then((data) => {
            const html = new Blob([
              prefix,
              preparePackedGame(slug, data) as Uint8Array<ArrayBuffer>,
            ]);
            rememberGame(key, html);
            return html;
          })
          .finally(() => inFlight.delete(key));
        inFlight.set(key, pending);
      }
      body = await pending;
    }
    return new Response(body, { headers: responseHeaders });
  } catch (error) {
    console.error(
      "Offline game unavailable:",
      slug,
      error instanceof Error ? error.message : "download error",
    );
    return new Response(
      '<!doctype html><html><title>Game unavailable</title><p>The game could not download or load. Use Reload game to try again.</p><script>parent.postMessage({type:"orbit-game-error"},"*")</script></html>',
      { status: 503, headers },
    );
  }
}
