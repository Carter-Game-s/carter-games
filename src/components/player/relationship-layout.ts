import type {
  Relationship,
  RelationshipAccount,
} from "@/lib/player-chat/relationship-types";
export function relationshipLayout(
  nodes: RelationshipAccount[],
  edges: Relationship[],
) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const adjacent = new Map(nodes.map((n) => [n.id, [] as string[]]));
  for (const edge of edges) {
    adjacent.get(edge.first)?.push(edge.second);
    adjacent.get(edge.second)?.push(edge.first);
  }
  const visited = new Set<string>();
  const positions = new Map<string, { x: number; y: number }>();
  let row = 0;
  // Layer each connected component. Layers are navigation, not claims about account ownership.
  for (const root of nodes) {
    if (visited.has(root.id)) continue;
    let layer = [root.id];
    visited.add(root.id);
    while (layer.length) {
      const next: string[] = [];
      for (let i = 0; i < layer.length; i++) {
        const id = layer[i];
        positions.set(id, {
          x: 40 + (i % 4) * 245,
          y: 40 + (row + Math.floor(i / 4)) * 125,
        });
        for (const neighbor of adjacent.get(id) ?? [])
          if (byId.has(neighbor) && !visited.has(neighbor)) {
            visited.add(neighbor);
            next.push(neighbor);
          }
      }
      row += Math.ceil(layer.length / 4);
      layer = next;
    }
    row++;
  }
  return {
    positions,
    width: Math.max(300, ...[...positions.values()].map((p) => p.x + 250)),
    height: Math.max(420, row * 125),
  };
}

export function relationshipPath(
  a: { x: number; y: number },
  b: { x: number; y: number },
) {
  if (a.y === b.y) {
    const right = b.x > a.x,
      start = { x: a.x + (right ? 210 : 0), y: a.y + 45 },
      end = { x: b.x + (right ? 0 : 210), y: b.y + 45 };
    const middle = (start.x + end.x) / 2;
    return `M${start.x},${start.y} C${middle},${start.y - 24} ${middle},${end.y - 24} ${end.x},${end.y}`;
  }
  const [top, bottom] = a.y < b.y ? [a, b] : [b, a],
    start = { x: top.x + 105, y: top.y + 90 },
    end = { x: bottom.x + 105, y: bottom.y },
    middle = (start.y + end.y) / 2;
  return `M${start.x},${start.y} C${start.x + 24},${middle} ${end.x + 24},${middle} ${end.x},${end.y}`;
}
