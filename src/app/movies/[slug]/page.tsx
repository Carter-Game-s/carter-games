import { pageMetadata } from "@/lib/site/urls";
import Link from "next/link";
import { notFound } from "next/navigation";
import { MediaDetail } from "@/components/media/detail";
import { loadCatalog } from "@/lib/media/server";
import { getTitleDetails, tmdbConfigured } from "@/lib/media/tmdb";
import { TmdbDetail } from "@/components/media/tmdb-detail";
import type { Title } from "@/components/media/tmdb-detail";
import styles from "@/components/media/media.module.css";
import { getEntertainmentSettings } from "@/lib/media/settings";
import {
  detailFromApprovedImport,
  filterDetailToApprovedTitles,
  getApprovedImportedTitle,
} from "@/lib/media/imports";
export const dynamic = "force-dynamic";
export default async function MoviePage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ season?: string; episode?: string }>;
}) {
  const { slug } = await params;
  if (!getEntertainmentSettings().enabled) notFound();
  const tmdbMatch = /^tmdb-(movie|tv)-(\d{1,10})$/.exec(slug);
  if (tmdbMatch) {
    const [, kind, id] = tmdbMatch;
    const mediaKind = kind as "movie" | "tv";
    const approved = getApprovedImportedTitle(mediaKind, Number(id));
    if (!approved) notFound();
    let initial: Record<string, unknown> = detailFromApprovedImport(approved);
    try {
      if (tmdbConfigured())
        initial = filterDetailToApprovedTitles(
          await getTitleDetails(mediaKind, Number(id)),
        );
    } catch {
      // Approved records retain a useful details page if TMDB is unavailable.
    }
    return (
      <TmdbDetail
        key={slug}
        kind={mediaKind}
        id={Number(id)}
        initial={initial as unknown as Title}
      />
    );
  }
  const entry = (await loadCatalog()).find((item) => item.id === slug);
  if (!entry) notFound();
  const { season, episode } = await searchParams;
  return (
    <main className={styles.entertainment}>
      <nav className={styles.nav} aria-label="Entertainment navigation">
        <Link className={styles.brand} href="/movies">
          CARTER <span>ENTERTAINMENT</span>
        </Link>
        <div className={styles.navLinks}>
          <Link href="/movies">Home</Link>
          <Link href="/movies?kind=movie">Movies</Link>
          <Link href="/movies?kind=tv">TV Shows</Link>
          <Link href="/movies?view=discover">Discover</Link>
          <Link href="/movies?view=watchlist">My List</Link>
        </div>
      </nav>
      <div className={styles.content}>
        <Link className={styles.back} href="/movies">
          ← Movies &amp; TV
        </Link>
        <MediaDetail
          key={`${entry.id}/${season}/${episode}`}
          entry={entry}
          requestedSeason={Number(season)}
          requestedEpisode={Number(episode)}
        />
      </div>
    </main>
  );
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const tmdbMatch = /^tmdb-(movie|tv)-(\d{1,10})$/.exec(slug);
  if (tmdbMatch) {
    const mediaKind = tmdbMatch[1] as "movie" | "tv";
    const approved = getApprovedImportedTitle(mediaKind, Number(tmdbMatch[2]));
    if (!approved) notFound();
    let title = approved.title;
    let description =
      approved.description ||
      "Browse legal viewing options and entertainment details.";
    let poster = approved.poster ?? undefined;
    if (tmdbConfigured()) {
      try {
        const detail = await getTitleDetails(mediaKind, Number(tmdbMatch[2]));
        const text = tmdbMatch[1] === "tv" ? detail.name : detail.title;
        if (typeof text === "string") title = text;
        if (typeof detail.overview === "string")
          description = detail.overview.slice(0, 300);
        if (
          typeof detail.poster_path === "string" &&
          !detail.poster_path.startsWith("//") &&
          !detail.poster_path.includes("..") &&
          /^\/[\w./-]+$/.test(detail.poster_path)
        )
          poster = `https://image.tmdb.org/t/p/w500${detail.poster_path}`;
      } catch {
        /* use safe generic metadata when upstream is unavailable */
      }
    }
    return {
      ...pageMetadata(`/movies/${encodeURIComponent(slug)}`, title),
      description,
      openGraph: {
        ...pageMetadata(`/movies/${encodeURIComponent(slug)}`, title).openGraph,
        description,
        ...(poster ? { images: [poster] } : {}),
      },
    };
  }
  const entry = (await loadCatalog()).find((item) => item.id === slug);
  return entry
    ? pageMetadata("/movies/" + encodeURIComponent(slug), entry.title)
    : {};
}
