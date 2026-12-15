import type { Metadata } from "next";
export const SITE_ORIGIN = "https://play.thecarter.xyz";
export const LEGACY_ORIGIN = "https://play.pageflare.net";
export function pageMetadata(path: string, title?: string): Metadata {
  const url = new URL(path, SITE_ORIGIN).href;
  return {
    ...(title ? { title } : {}),
    alternates: { canonical: url },
    openGraph: {
      siteName: "GetMoreMath2.0",
      title: title || "GetMoreMath2.0 · Browse & play",
      url,
      description:
        "Play browser games, watch movies, and connect with other players.",
    },
  };
}
