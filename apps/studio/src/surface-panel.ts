import { decode, encode, type Layers, light, type RGB, shade } from "./graph-light";
import {
  baker,
  type Graph,
  initialGraph,
  type Node,
  node,
  operations,
  parseGraph,
} from "./surface-graph";

type Finish = { layers: Layers; metallic: number; roughness: number; emission: RGB };
type Brush = (u: number, v: number, begin: boolean) => void;
export function surfacePanel(
  host: HTMLElement,
  options: {
    label: string;
    finish: () => Finish;
    apply: (tile: Uint8Array, recipe: string) => void;
    source?: string | undefined;
    attach?: ((paint: Brush) => () => void) | undefined;
  },
) {
  const wrap = document.createElement("details");
  wrap.className = "surfaceGraph";
  const title = document.createElement("summary");
  title.textContent = "Surface graph";
  const body = document.createElement("div");
  wrap.append(title, body);
  host.append(wrap);
  const root = body.attachShadow({ mode: "open" });
  root.innerHTML = `<style>
 :host{display:block;width:100%;min-width:0;font:14px/1.35 system-ui;color:inherit}
 *{box-sizing:border-box}section{display:grid;gap:8px;padding:8px 0}
 .row{display:flex;flex-wrap:wrap;gap:5px;align-items:center}
 .pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px}
 button,input,select{min-width:0;max-width:100%;min-height:44px;font:inherit;cursor:pointer}
 button,select,input[type=number]{background:#25283b;color:#f6eed9;border:1px solid #656778;border-radius:6px;padding:5px 8px}
 button:disabled{opacity:.55;cursor:default}
 button[aria-pressed=true],#apply{background:#a2d9bf;color:#172131}
 label{display:grid;gap:2px;min-width:0}input{width:100%;margin:0;accent-color:#5caa93}
 canvas{display:block;touch-action:none;width:100%;height:auto;image-rendering:pixelated;cursor:crosshair;border-radius:5px}
 #surface{max-width:220px;justify-self:center}#nodes{display:grid;gap:6px}
 .node{padding:7px;border:1px solid #7778;border-radius:6px;display:grid;gap:4px}
 .node select{width:100%}output,small{font-size:13px;overflow-wrap:anywhere}
 :focus-visible{outline:2px solid currentColor;outline-offset:2px}
 </style>
 <section>
 <div id="nodes"></div>
 <div class="row"><button id="pattern">+ Pattern</button><button id="mix">+ Blend</button><button id="remove">Remove last</button></div>
 <label>Output node<select id="output"></select></label>
 <div class="pair"><label>Low colour<input type="color" id="dark"></label><label>High colour<input type="color" id="light"></label></div>
 <strong>Paint over the graph</strong>
 <canvas id="surface" width="32" height="32" aria-label="Paint surface" tabindex="0"></canvas>
 <small>Drag to paint. Arrow keys move the brush. Space paints.</small>
 <div class="pair"><label>Brush colour<input type="color" id="ink" value="#59b5a0"></label><label>Radius (px)<input type="number" id="size" min="0" max="8" value="1"></label></div>
 <div class="row"><button id="erase" aria-pressed="false">Erase</button><button id="clear">Clear paint</button></div>
 <strong>Compare light angles</strong>
 <div class="pair"><label>Light A<canvas width="32" height="32" id="a"></canvas><input id="left" type="range" min="-160" max="160" value="-30"></label>
 <label>Light B<canvas width="32" height="32" id="b"></canvas><input id="right" type="range" min="-160" max="160" value="76"></label></div>
 <output id="stats"></output>
 <div class="row"><button id="undo">Undo graph</button><button id="redo">Redo graph</button></div>
 <button id="apply"></button>
 <div class="row"><button id="save">Save graph</button><button id="load">Open graph</button><input type="file" id="file" accept=".json" hidden></div>
 <output id="status" role="status"></output>
 </section>`;
  const get = <T extends HTMLElement = HTMLElement>(id: string) => root.querySelector<T>("#" + id)!;
  const input = (id: string) => get<HTMLInputElement>(id);
  const button = (id: string) => get<HTMLButtonElement>(id);
  for (const b of root.querySelectorAll("button")) b.type = "button";
  for (const event of ["pointerdown", "input", "change", "keydown"])
    root.addEventListener(event, (e) => e.stopPropagation());
  const bake = baker(),
    past: string[] = [],
    future: string[] = [];
  let g = options.source ? parseGraph(options.source) : initialGraph();
  let tile = new Uint8Array(4096);
  const status = get("status"),
    canvas = get<HTMLCanvasElement>("surface");
  function checkpoint() {
    past.push(JSON.stringify(g));
    if (past.length > 50) past.shift();
    future.length = 0;
    status.textContent = "";
  }
  function compare() {
    if (!wrap.open) return;
    const m = options.finish();
    for (const [id, angle] of [
      ["a", "left"],
      ["b", "right"],
    ] as const) {
      const radians = (input(angle).valueAsNumber * Math.PI) / 180,
        rig = light(Math.sin(radians), 0.45, Math.cos(radians));
      const ctx = get<HTMLCanvasElement>(id).getContext("2d")!;
      const img = ctx.createImageData(32, 32);
      for (let i = 0; i < 4096; i += 4) {
        const rgb = shade(
          [decode(tile[i]! / 255), decode(tile[i + 1]! / 255), decode(tile[i + 2]! / 255)],
          m.layers,
          m.metallic,
          m.roughness,
          1,
          [0, 0, 1],
          m.emission,
          rig,
        );
        for (let j = 0; j < 3; j++) img.data[i + j] = encode(rgb[j]!) * 255;
        img.data[i + 3] = 255;
      }
      ctx.putImageData(img, 0, 0);
    }
  }
  function render() {
    const result = bake(g);
    tile = result.rgba;
    canvas.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(tile), 32, 32), 0, 0);
    get("stats").textContent =
      result.nodes + " nodes rebuilt · " + result.changed + " / 1024 pixels updated";
    button("undo").disabled = !past.length;
    button("redo").disabled = !future.length;
    compare();
    if (stop && !apply()) release();
  }
  function rebuild() {
    const list = get("nodes"),
      out = get<HTMLSelectElement>("output");
    list.replaceChildren();
    out.replaceChildren();
    g.nodes.forEach((n, i) => {
      const name = i + 1 + " · " + n.op;
      out.add(new Option(name, String(i)));
      const row = document.createElement("div");
      row.className = "node";
      list.append(row);
      function label(text: string, el: HTMLElement) {
        const l = document.createElement("label");
        l.append(text, el);
        row.append(l);
      }
      const op = document.createElement("select");
      for (const v of operations.slice(0, i ? undefined : 5)) op.add(new Option(v, v));
      op.value = n.op;
      label("Node " + (i + 1), op);
      op.onchange = () => {
        checkpoint();
        n.op = op.value as Node["op"];
        rebuild();
      };
      const slider = (key: "seed" | "amount" | "scale", text: string, min: number, max: number) => {
        const r = document.createElement("input");
        r.type = "range";
        r.min = String(min);
        r.max = String(max);
        r.value = String(n[key]);
        const read = document.createElement("output");
        read.textContent = r.value;
        label(text, r);
        r.parentElement!.append(read);
        let active = false;
        r.oninput = () => {
          if (!active) checkpoint();
          active = true;
          n[key] = r.valueAsNumber;
          read.textContent = r.value;
          render();
        };
        r.onchange = r.onblur = () => {
          active = false;
        };
      };
      if (n.op === "Mix" || n.op === "Add" || n.op === "Multiply") {
        for (const side of ["left", "right"] as const) {
          const field = document.createElement("select");
          for (let j = 0; j < i; j++)
            field.add(new Option(j + 1 + " · " + g.nodes[j]!.op, String(j)));
          field.value = String(n[side]);
          label(side === "left" ? "Input A" : "Input B", field);
          field.onchange = () => {
            checkpoint();
            n[side] = +field.value;
            render();
          };
        }
        slider("amount", "Blend %", 0, 100);
      } else {
        slider("scale", "Scale", 1, 32);
        if (n.op === "Grain") slider("seed", "Seed", 0, 999);
      }
    });
    out.value = String(g.output);
    out.onchange = () => {
      checkpoint();
      g.output = +out.value;
      render();
    };
    for (const key of ["dark", "light"] as const) {
      const c = input(key);
      c.value = g[key];
      c.onchange = () => {
        checkpoint();
        g[key] = c.value;
        render();
      };
    }
    button("mix").disabled = button("pattern").disabled = g.nodes.length >= 12;
    button("remove").disabled = g.nodes.length === 1;
    render();
  }
  for (const id of ["mix", "pattern"])
    button(id).onclick = () => {
      checkpoint();
      g.nodes.push(node(id === "mix" ? "Mix" : "Grain", g.nodes.length));
      g.output = g.nodes.length - 1;
      rebuild();
    };
  button("remove").onclick = () => {
    checkpoint();
    g.nodes.pop();
    g.output = Math.min(g.output, g.nodes.length - 1);
    rebuild();
  };
  function travel(from: string[], to: string[]) {
    const text = from.pop();
    if (!text) return;
    to.push(JSON.stringify(g));
    g = parseGraph(text);
    status.textContent = "";
    rebuild();
  }
  button("undo").onclick = () => travel(past, future);
  button("redo").onclick = () => travel(future, past);
  button("clear").onclick = () => {
    checkpoint();
    g.paint.fill("");
    render();
  };
  const erase = button("erase");
  erase.onclick = () =>
    erase.setAttribute("aria-pressed", String(erase.getAttribute("aria-pressed") !== "true"));
  let px = 16,
    py = 16;
  function stroke(x: number, y: number, begin: boolean) {
    if (begin) checkpoint();
    const radius = Math.min(8, Math.max(0, Math.round(input("size").valueAsNumber || 0)));
    const ink = erase.getAttribute("aria-pressed") === "true" ? "" : input("ink").value;
    const steps = begin ? 1 : Math.max(1, Math.abs(px - x), Math.abs(py - y));
    for (let i = 1; i <= steps; i++) {
      const a = Math.round(px + ((x - px) * i) / steps),
        b = Math.round(py + ((y - py) * i) / steps);
      for (let u = -radius; u <= radius; u++)
        for (let v = -radius; v <= radius; v++)
          if (
            u * u + v * v <= radius * radius &&
            a + u >= 0 &&
            a + u < 32 &&
            b + v >= 0 &&
            b + v < 32
          )
            g.paint[(b + v) * 32 + a + u] = ink;
    }
    px = x;
    py = y;
    render();
  }
  const coord = (v: number) => Math.max(0, Math.min(31, Math.floor(v * 32)));
  for (const surface of root.querySelectorAll("canvas")) {
    const draw = (e: PointerEvent, start: boolean) => {
      const r = surface.getBoundingClientRect();
      stroke(coord((e.clientX - r.left) / r.width), coord((e.clientY - r.top) / r.height), start);
    };
    surface.onpointerdown = (e) => {
      if (!e.isPrimary || e.button !== 0) return;
      surface.setPointerCapture(e.pointerId);
      draw(e, true);
    };
    surface.onpointermove = (e) => {
      if (e.isPrimary && surface.hasPointerCapture(e.pointerId)) draw(e, false);
    };
  }
  canvas.onkeydown = (e) => {
    if (e.key === " ") stroke(px, py, true);
    else if (e.key === "ArrowLeft") px = Math.max(0, px - 1);
    else if (e.key === "ArrowRight") px = Math.min(31, px + 1);
    else if (e.key === "ArrowUp") py = Math.max(0, py - 1);
    else if (e.key === "ArrowDown") py = Math.min(31, py + 1);
    else return;
    e.preventDefault();
    status.textContent = "Brush " + (px + 1) + ", " + (py + 1);
  };
  input("left").oninput = input("right").oninput = compare;
  button("apply").textContent = options.label;
  function apply() {
    try {
      options.apply(tile.slice(), JSON.stringify(g));
      status.textContent = "Applied 32 × 32 surface";
      return true;
    } catch (e) {
      status.textContent = String(e);
      return false;
    }
  }
  button("apply").onclick = apply;
  button("save").onclick = () => {
    const link = document.createElement("a");
    link.download = "surface.graph.json";
    link.href = URL.createObjectURL(new Blob([JSON.stringify(g)], { type: "application/json" }));
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 3000);
  };
  button("load").onclick = () => input("file").click();
  input("file").onchange = async () => {
    const file = input("file").files?.[0];
    input("file").value = "";
    if (!file) return;
    try {
      if (file.size > 32768) throw Error("Graph exceeds 32 KiB");
      const next: Graph = parseGraph(await file.text());
      checkpoint();
      g = next;
      rebuild();
    } catch (e) {
      status.textContent = String(e);
    }
  };
  let stop: (() => void) | undefined;
  const brush = document.createElement("button");
  brush.type = "button";
  const release = () => {
    stop?.();
    stop = undefined;
    brush.textContent = "Paint on object";
    brush.setAttribute("aria-pressed", "false");
  };
  if (options.attach) {
    button("apply").after(brush);
    release();
    brush.onclick = () => {
      if (stop) {
        release();
        return;
      }
      if (!apply()) return;
      stop = options.attach?.((u, v, begin) => {
        stroke(coord(u), coord(v), begin);
      });
      brush.textContent = "Stop painting";
      brush.setAttribute("aria-pressed", "true");
    };
  }
  let ready = false;
  wrap.ontoggle = () => {
    if (!wrap.open) release();
    else if (!ready) {
      ready = true;
      rebuild();
    } else compare();
  };
  return { compare, release };
}
