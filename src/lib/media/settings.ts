import { db } from "@/lib/player-chat/server";

export type EntertainmentSettings = { enabled: boolean; featuredIds: string[] };
export function getEntertainmentSettings(): EntertainmentSettings {
  let rows: { key: string; value: string }[];
  try {
    rows = db()
      .prepare(
        "SELECT key,value FROM entertainment_admin_config WHERE key IN ('enabled','featuredIds')",
      )
      .all() as { key: string; value: string }[];
  } catch {
    return { enabled: true, featuredIds: [] };
  }
  const values = new Map(rows.map((row) => [row.key, row.value]));
  let featuredIds: string[] = [];
  try {
    const parsed = JSON.parse(values.get("featuredIds") ?? "[]");
    if (Array.isArray(parsed))
      featuredIds = parsed
        .filter(
          (item): item is string =>
            typeof item === "string" && /^tmdb:(movie|tv):\d+$/.test(item),
        )
        .slice(0, 20);
  } catch {
    /* use defaults */
  }
  return { enabled: values.get("enabled") !== "false", featuredIds };
}
