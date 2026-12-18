import { MediaLibrary } from "@/components/media/library";
import { loadCatalog } from "@/lib/media/server";
import {
  getApprovedHomeCollections,
  approvedImportedTitles,
} from "@/lib/media/imports";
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
  const entries = await loadCatalog();
  const approved = approvedImportedTitles("tv");
  const collections = settings.enabled ? getApprovedHomeCollections() : null;
  return (
    <MediaLibrary
      entries={entries}
      collections={collections}
      featuredIds={settings.featuredIds}
      enabled={settings.enabled}
      southParkApproved={approved.some(
        (item) =>
          item.title === "South Park" && item.released.startsWith("1997"),
      )}
      initialView={initialView}
      initialKind={initialKind}
    />
  );
}
