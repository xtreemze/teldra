import type { PlanWall } from "@teldra/projection";

type Node = Pick<PlanWall, "ifcGlobalId" | "length" | "connections">;
type End = "start" | "end";

/** Only explicit joins within the displayed storey count. A free end may be intentional. */
export function inspectNetwork<T extends Node>(walls: readonly T[], selected: string | null) {
  const nodes = new Map(walls.map(wall => [wall.ifcGlobalId, {
    wall, neighbours: new Set<string>(), joined: new Set<End>(),
  }]));
  for (const [id, node] of nodes) {
    for (const link of node.wall.connections) {
      const other = nodes.get(link.wallGlobalId);
      if (!other || other === node) continue;
      node.joined.add(link.end);
      other.joined.add(link.otherEnd);
      node.neighbours.add(link.wallGlobalId);
      other.neighbours.add(id);
    }
  }
  const free: { wall: T; end: End }[] = [];
  for (const { wall, joined } of nodes.values()) {
    for (const end of ["start", "end"] as const) {
      if (!joined.has(end)) free.push({ wall, end });
    }
  }
  const connected = new Set<string>();
  if (selected && nodes.has(selected)) connected.add(selected);
  let metres = 0;
  // Set iteration visits newly appended nodes exactly once, including in cyclic runs.
  for (const id of connected) {
    const node = nodes.get(id)!;
    metres += node.wall.length;
    for (const next of node.neighbours) connected.add(next);
  }
  return { free, connected, metres };
}
