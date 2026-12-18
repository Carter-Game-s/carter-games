import { MediaLibrary } from "@/components/media/library";
import { loadCatalog } from "@/lib/media/server";
import { getHomeCollections, tmdbConfigured } from "@/lib/media/tmdb";
import { getEntertainmentSettings } from "@/lib/media/settings";
export const dynamic = "force-dynamic";
export default async function MoviesPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; kind?: string }>;
}) {
  const search = await searchParams;
  const initialView = ["discover", "genres", "watchlist", "history"].includes(
    search.view ?? "",
  )
    ? search.view!
    : "all";
  const initialKind =
    search.kind === "movie" || search.kind === "tv" ? search.kind : "all";
  const settings = getEntertainmentSettings();
  const [entries, collections] = await Promise.all([
    loadCatalog(),
    settings.enabled && tmdbConfigured()
      ? getHomeCollections().catch(() => null)
      : Promise.resolve(null),
  ]);
  return (
    <MediaLibrary
      entries={entries}
      collections={collections}
      featuredIds={settings.featuredIds}
      enabled={settings.enabled}
      initialView={initialView}
      initialKind={initialKind}
    />
  );
}
