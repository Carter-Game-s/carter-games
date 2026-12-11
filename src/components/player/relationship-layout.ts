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
  return { positions, width: 1040, height: Math.max(420, row * 125) };
}
