import { packGames } from "@/lib/offline-games/assets";
import { readFiveNightsAsset } from "@/lib/offline-games/prepare";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const allowedAssets = new Set([
  "data",
  "wasm",
  "video",
  "framework",
  "loader",
  "services",
]);

export async function GET(
  request: Request,
  { params }: { params: Promise<{ slug: string; asset: string }> },
) {
  const { slug, asset } = await params;
  if (slug !== "pack-five-nights-at-epsteins")
    return new Response("Asset not found.", { status: 404 });
  if (!allowedAssets.has(asset))
    return new Response("Asset not found.", { status: 404 });
  const game = packGames[slug];
  if (new URL(request.url).searchParams.get("v") !== game.blob)
    return new Response("Asset version not found.", { status: 404 });

  const etag = `"${game.blob}-${asset}"`;
  const headers = {
    "Content-Type": "application/gzip",
    "Cache-Control": "public, max-age=31536000, immutable",
    "Access-Control-Allow-Origin": "*",
    "Cross-Origin-Resource-Policy": "cross-origin",
    "X-Content-Type-Options": "nosniff",
    ETag: etag,
  };
  const body = await readFiveNightsAsset(asset, game.blob);
  if (!body) return new Response("Asset not found.", { status: 404 });
  return new Response(body, { headers });
}
