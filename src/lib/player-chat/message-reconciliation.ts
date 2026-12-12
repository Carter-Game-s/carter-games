import type { PlayerMessage } from "./rules";

// Keep arrivals during the request, drop stale known IDs, and let the server
// replace existing rows. Tombstones also protect against in-flight HTTP pages.
export function reconcileRoomMessages(
  current: PlayerMessage[],
  incoming: PlayerMessage[],
  known: number[],
  visible: number[],
  hidden: ReadonlySet<number>,
) {
  const checked = new Set(known),
    allowed = new Set(visible);
  return [
    ...new Map(
      [
        ...current.filter(
          (item) => !checked.has(item.id) || allowed.has(item.id),
        ),
        ...incoming,
      ]
        .filter((item) => !hidden.has(item.id))
        .map((item) => [item.id, item]),
    ).values(),
  ]
    .sort((a, b) => a.id - b.id)
    .slice(-220);
}
