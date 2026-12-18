import { db } from "@/lib/player-chat/server";

export type EntertainmentPreferences = {
  watchlist: string[];
  history: string[];
  watchedEpisodes: string[];
  progress: Record<string, number>;
};
const empty: EntertainmentPreferences = {
  watchlist: [],
  history: [],
  watchedEpisodes: [],
  progress: {},
};
function safeList(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length <= 500 &&
    value.every(
      (item) =>
        typeof item === "string" &&
        item.length <= 100 &&
        /^[a-z0-9:_-]+$/i.test(item),
    )
  );
}
function safeProgress(value: unknown): value is Record<string, number> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const entries = Object.entries(value);
  return (
    entries.length <= 500 &&
    entries.every(
      ([key, seconds]) =>
        /^[a-z0-9_-]+(?:\/\d{1,5}\/\d{1,5})?$/i.test(key) &&
        typeof seconds === "number" &&
        Number.isInteger(seconds) &&
        seconds >= 0 &&
        seconds <= 86_400,
    )
  );
}
export function validEntertainmentPreferences(
  value: unknown,
): value is EntertainmentPreferences {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<EntertainmentPreferences>;
  return (
    safeList(item.watchlist) &&
    safeList(item.history) &&
    safeList(item.watchedEpisodes) &&
    safeProgress(item.progress)
  );
}
export function readEntertainmentPreferences(
  user: string,
): EntertainmentPreferences {
  const row = db()
    .prepare(
      "SELECT watchlist,history,watched_episodes,progress FROM entertainment_preferences WHERE user=?",
    )
    .get(user) as
    | {
        watchlist: string;
        history: string;
        watched_episodes: string;
        progress: string;
      }
    | undefined;
  if (!row) return empty;
  try {
    const parsed: unknown = {
      watchlist: JSON.parse(row.watchlist),
      history: JSON.parse(row.history),
      watchedEpisodes: JSON.parse(row.watched_episodes),
      progress: JSON.parse(row.progress),
    };
    return validEntertainmentPreferences(parsed) ? parsed : empty;
  } catch {
    return empty;
  }
}
export function saveEntertainmentPreferences(
  user: string,
  preferences: EntertainmentPreferences,
) {
  db()
    .prepare(
      `INSERT INTO entertainment_preferences(user,watchlist,history,watched_episodes,progress,updated) VALUES(?,?,?,?,?,?)
       ON CONFLICT(user) DO UPDATE SET watchlist=excluded.watchlist,history=excluded.history,watched_episodes=excluded.watched_episodes,progress=excluded.progress,updated=excluded.updated`,
    )
    .run(
      user,
      JSON.stringify([...new Set(preferences.watchlist)]),
      JSON.stringify([...new Set(preferences.history)].slice(0, 500)),
      JSON.stringify([...new Set(preferences.watchedEpisodes)]),
      JSON.stringify(preferences.progress),
      Date.now(),
    );
}
