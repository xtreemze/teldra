// Portable 32 × 32 surface recipe. Edges point strictly backwards in the list.
export const operations = [
  "Grain",
  "Brick",
  "Checks",
  "Rings",
  "Bands",
  "Mix",
  "Multiply",
  "Add",
] as const;
type Operation = (typeof operations)[number];
export type Node = {
  op: Operation;
  scale: number;
  seed: number;
  left: number;
  right: number;
  amount: number;
};
export const node = (op: Operation, index: number): Node => ({
  op,
  scale: 6,
  seed: 1,
  left: Math.max(0, index - 2),
  right: Math.max(0, index - 1),
  amount: 35,
});
export function initialGraph() {
  return {
    version: 1,
    nodes: [node("Brick", 0), node("Grain", 1), node("Mix", 2)],
    output: 2,
    dark: "#744136",
    light: "#e8b879",
    paint: Array<string>(1024).fill(""),
  };
}
export type Graph = ReturnType<typeof initialGraph>;
const blend = (op: Operation) => op === "Mix" || op === "Multiply" || op === "Add";
export function parseGraph(text: string): Graph {
  if (text.length > 32768) throw Error("Graph exceeds 32 KiB");
  const g: Graph = JSON.parse(text);
  const integer = (n: number, min: number, max: number) =>
    Number.isInteger(n) && n >= min && n <= max;
  const colour = (s: string) => typeof s === "string" && /^#[a-f0-9]{6}$/i.test(s);
  if (
    g?.version !== 1 ||
    !Array.isArray(g.nodes) ||
    !integer(g.nodes.length, 1, 12) ||
    !integer(g.output, 0, g.nodes.length - 1) ||
    !g.nodes.every(
      (n, i) =>
        n &&
        operations.includes(n.op) &&
        integer(n.scale, 1, 32) &&
        integer(n.seed, 0, 999) &&
        integer(n.amount, 0, 100) &&
        (!blend(n.op) || i > 0) &&
        integer(n.left, 0, Math.max(0, i - 1)) &&
        integer(n.right, 0, Math.max(0, i - 1)),
    ) ||
    !colour(g.dark) ||
    !colour(g.light) ||
    !Array.isArray(g.paint) ||
    g.paint.length !== 1024 ||
    !g.paint.every((s) => s === "" || colour(s))
  )
    throw Error("Invalid surface graph");
  return g;
}
function pattern(n: Node, x: number, y: number) {
  const s = n.scale;
  switch (n.op) {
    case "Brick":
      return y % s === 0 || (x + (Math.floor(y / s) % 2) * s) % (s * 2) === 0 ? 0 : 1;
    case "Checks":
      return (Math.floor(x / s) + Math.floor(y / s)) % 2;
    case "Bands":
      return 0.5 + 0.5 * Math.sin(((x + y) * Math.PI * 2) / s);
    case "Rings":
      return 0.5 + 0.5 * Math.cos((Math.hypot(x - 15.5, y - 15.5) * Math.PI * 2) / s);
    default: {
      let h =
        Math.imul(n.seed + 1, 374761393) ^
        Math.imul(Math.floor(x / s) + 1, 668265263) ^
        Math.imul(Math.floor(y / s) + 1, 1597334677);
      h = Math.imul(h ^ (h >>> 13), 1274126177);
      return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
    }
  }
}
type Field = {
  signature: string;
  a?: Float32Array | undefined;
  b?: Float32Array | undefined;
  values: Float32Array;
};
export function baker() {
  const cache: Field[] = [];
  const rgba = new Uint8Array(4096);
  let last: Float32Array | undefined,
    ramp = "";
  const previous: string[] = [];
  return (g: Graph) => {
    let nodes = 0,
      changed = 0;
    const visited = new Map<number, Float32Array>();
    function evaluate(id: number): Float32Array {
      const hit = visited.get(id);
      if (hit) return hit;
      const n = g.nodes[id]!,
        combine = blend(n.op);
      const a = combine ? evaluate(n.left) : undefined,
        b = combine ? evaluate(n.right) : undefined;
      const signature = JSON.stringify(n),
        old = cache[id];
      if (old && old.signature === signature && old.a === a && old.b === b) {
        visited.set(id, old.values);
        return old.values;
      }
      const values = new Float32Array(1024);
      for (let i = 0; i < 1024; i++) {
        if (a && b) {
          const x = a[i]!,
            y = b[i]!,
            target = n.op === "Multiply" ? x * y : n.op === "Add" ? Math.min(1, x + y) : y;
          values[i] = x + ((target - x) * n.amount) / 100;
        } else values[i] = pattern(n, i % 32, i >> 5);
      }
      nodes++;
      cache[id] = { signature, a, b, values };
      visited.set(id, values);
      return values;
    }
    const field = evaluate(g.output);
    const full = last !== field || ramp !== g.dark + g.light;
    const rgb = (hex: string) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
    const low = rgb(g.dark),
      high = rgb(g.light);
    for (let i = 0; i < 1024; i++) {
      const paint = g.paint[i]!;
      if (!full && paint === previous[i]) continue;
      previous[i] = paint;
      changed++;
      const ink = paint ? rgb(paint) : undefined;
      for (let j = 0; j < 3; j++)
        rgba[i * 4 + j] = ink?.[j] ?? Math.round(low[j]! + (high[j]! - low[j]!) * field[i]!);
      rgba[i * 4 + 3] = 255;
    }
    last = field;
    ramp = g.dark + g.light;
    return { rgba: rgba.slice(), nodes, changed };
  };
}
