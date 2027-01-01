import { expect, it } from "vite-plus/test";
import { baker, initialGraph, parseGraph } from "./surface-graph";

it("reuses unchanged branches, repaints locally and matches a full bake", () => {
  const g = initialGraph(),
    bake = baker();
  const first = bake(g);
  expect(first.nodes).toBe(3);
  expect(bake(g).changed).toBe(0);
  g.nodes[0]!.scale = 9;
  expect(bake(g).nodes).toBe(2);
  g.paint[4] = "#ff0000";
  const edited = bake(g);
  expect(edited.nodes).toBe(0);
  expect(edited.changed).toBe(1);
  expect(edited.rgba.slice(16, 20)).toEqual(Uint8Array.of(255, 0, 0, 255));
  expect(edited.rgba).toEqual(baker()(g).rgba);
  expect(parseGraph(JSON.stringify(g))).toEqual(g);
});
it("rejects cycles and malformed paint", () => {
  const g = initialGraph();
  g.nodes[2]!.right = 2;
  expect(() => parseGraph(JSON.stringify(g))).toThrow();
  expect(() => parseGraph(JSON.stringify({ ...initialGraph(), paint: ["junk"] }))).toThrow();
});
