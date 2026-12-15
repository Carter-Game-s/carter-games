import { pageMetadata } from "@/lib/site/urls";
import { notFound } from "next/navigation";
import { gameRuntime } from "@/lib/offline-games/runtime";
import manifest from "@/lib/offline-games/manifest.json";
import { allGames, getGameBySlug } from "@/games/registry";
import { GamePlayer } from "@/components/games/game-player";
export function generateStaticParams() {
  return allGames
    .filter((game) => game.metadata.featured)
    .map(({ metadata }) => ({ slug: metadata.slug }));
}

export default async function GamePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  if (!getGameBySlug(slug)) notFound();
  const packed = Object.hasOwn(manifest.games, slug);
  const runtime = packed ? await gameRuntime() : undefined;
  return (
    <GamePlayer
      key={slug}
      slug={slug}
      packed={packed}
      runtimeRevision={runtime?.revision}
    />
  );
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const game = getGameBySlug(slug);
  return game
    ? pageMetadata("/games/" + encodeURIComponent(slug), game.metadata.title)
    : {};
}
