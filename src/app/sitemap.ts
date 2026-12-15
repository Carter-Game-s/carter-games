import type { MetadataRoute } from "next";
import { SITE_ORIGIN } from "@/lib/site/urls";
import { allGames } from "@/games/registry";
import { loadCatalog } from "@/lib/media/server";
export const dynamic = "force-dynamic";
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const paths = [
    "/",
    "/games",
    "/movies",
    "/soundboard",
    "/chat",
    ...allGames.map((g) => "/games/" + encodeURIComponent(g.metadata.slug)),
    ...(await loadCatalog()).map((m) => "/movies/" + encodeURIComponent(m.id)),
  ];
  return [...new Set(paths)].map((path) => ({
    url: new URL(path, SITE_ORIGIN).href,
  }));
}
