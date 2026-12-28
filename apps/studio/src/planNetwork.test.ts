import { expect, it } from "vite-plus/test";
import { inspectNetwork } from "./planNetwork";

const wall = (ifcGlobalId: string, ...targets: string[]) => ({
  ifcGlobalId, length: 2,
  connections: targets.map(wallGlobalId => ({ wallGlobalId, end: "end" as const, otherEnd: "start" as const })),
});

it("traces one-sided IFC joins in both directions and isolates other walls", () => {
  const net = inspectNetwork([wall("a", "b"), wall("b", "c"), wall("c"), wall("d")], "c");
  expect([...net.connected]).toEqual(["c", "b", "a"]);
  expect(net.metres).toBe(6);
  expect(net.free.map(p => [p.wall.ifcGlobalId, p.end])).toEqual([
    ["a", "start"], ["c", "end"], ["d", "start"], ["d", "end"],
  ]);
});

it("counts cycles once and ignores missing, self and duplicate links", () => {
  const walls = [wall("a", "b", "b"), wall("b", "a"), wall("d", "d", "missing")];
  expect(inspectNetwork(walls, "a").metres).toBe(4);
  expect(inspectNetwork(walls, null).free).toHaveLength(2);
  expect(inspectNetwork(walls, "missing").connected.size).toBe(0);
});
