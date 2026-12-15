import { MediaLibrary } from "@/components/media/library";
import { loadCatalog } from "@/lib/media/server";
export const dynamic = "force-dynamic";
export default async function MoviesPage() {
  return <MediaLibrary entries={await loadCatalog()} />;
}
