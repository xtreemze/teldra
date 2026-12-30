import {createEffect, createSignal, For, onCleanup, onMount, Show} from "solid-js";
import {validateIfcWallGeometry, type IfcWallOperation, type IfcWallGeometry, type IfcWallChange} from "@teldra/application";
import type {StudioProjectController} from "./StudioProjectController";
import type {TwinViewportHandle} from "./TwinViewport";
import {newIfcGlobalId, explainRefusal} from "./planEditing";
import "./ViewportWall.css";

type Session = Awaited<ReturnType<StudioProjectController["prepareWalls"]>>;
type Point = readonly [number, number];

/** The reviewed wall overlay leaves the validated through-cuts clear. All pieces use the wall's local frame. */
function previewWall(change: IfcWallChange): IfcWallGeometry[] {
  const shape = change.after ?? change.before;
  if (!shape) return [];
  const openings = change.hostedOpenings ?? [];
  if (!openings.length) return [shape];
  const dx = shape.end[0] - shape.start[0], dy = shape.end[1] - shape.start[1];
  const length = Math.hypot(dx, dy);
  const point = (offset: number): Point => [shape.start[0] + dx * offset / length, shape.start[1] + dy * offset / length];
  const edges = [...new Set([0, ...openings.flatMap(o => [o.startOffset, o.endOffset]), length])].sort((a, b) => a - b);
  const pieces: IfcWallGeometry[] = [];
  for (let i = 1; i < edges.length; i++) {
    const left = edges[i - 1]!, right = edges[i]!;
    if (right - left <= 1e-8) continue;
    const gaps = openings.filter(o => o.startOffset < right && o.endOffset > left).sort((a, b) => a.sill - b.sill);
    let z = 0;
    for (const gap of [...gaps, { sill: shape.height, head: shape.height }]) {
      if (gap.sill - z > 1e-8) {
        pieces.push({ ...shape, start: point(left), end: point(right), elevation: shape.elevation + z, height: gap.sill - z });
      }
      z = gap.head;
    }
  }
  return pieces;
}

export function ViewportWall(props: {
  controller: StudioProjectController;
  viewport: TwinViewportHandle;
  existing: string | null;
  close: () => void;
  committed: (id:string|null) => void;
}) {
  let dialog!: HTMLDialogElement;
  const [session, setSession] = createSignal<Session>();
  const [storey, setStorey] = createSignal("");
  const [mode, setMode] = createSignal<"start"|"end"|"move"|"remove">(props.existing ? "end" : "start");
  const [start, setStart] = createSignal<Point>();
  const [end, setEnd] = createSignal<Point>();
  const [height, setHeight] = createSignal(2.6);
  const [width, setWidth] = createSignal(0.15);
  const [elevation, setElevation] = createSignal(0);
  const [snap, setSnap] = createSignal(true);
  const [error, setError] = createSignal("");
  const [review, setReview] = createSignal<{op:IfcWallOperation; shapes:IfcWallGeometry[]; walls:number; openings:number}>();
  const guid = props.existing ?? newIfcGlobalId(new Set(props.controller.twin.building.refs.map(r => r.ifcGlobalId)));
  const shape = (): IfcWallGeometry | undefined => {
    const a = start(), b = end();
    if (!a || !b) return;
    return {start:a, end:b, height:height(), thickness:width(), elevation:elevation()};
  };
  const reset = () => { setReview(undefined); setError(""); };
  const fail = (e:unknown) => setError(explainRefusal(e).message);
  onMount(() => {
    dialog.showModal();
    let disposed = false;
    onCleanup(() => { disposed = true; dialog.close(); });
    void props.controller.prepareWalls().then(data => {
      if (disposed) return;
      if (props.existing) {
        const w = data.read(guid);
        setStart(w.start); setEnd(w.end); setWidth(w.thickness); setHeight(w.height); setElevation(w.elevation);
      } else {
        const level = data.storeys[0];
        if (!level) throw new Error("No IFC storey available.");
        setStorey(level.globalId); setElevation(level.elevation);
      }
      setSession(data);
    }).catch(fail);
  });
  createEffect(() => {
    const g = shape(), a = start();
    if (!a) return;
    const shapes = review()?.shapes ?? (g ? [g] : [{
      start:[a[0]-0.05,a[1]] as Point, end:[a[0]+0.05,a[1]] as Point,
      thickness:0.1, height:0.4, elevation:elevation(),
    }]);
    // Review shapes are cut from walls already validated by the IFC planner.
    if (!review()) {
      try { shapes.forEach(w => validateIfcWallGeometry(w)); } catch { return; }
    }
    onCleanup(props.viewport.wallPreview(shapes, mode()==="remove"));
  });
  const place = (event:MouseEvent) => {
    if (!session() || mode()==="remove" || review()) return;
    reset();
    const raw = props.viewport.wallPoint(event.clientX,event.clientY,elevation());
    if (!raw) { setError("Choose a point on the storey plane. Use Top view if needed."); return; }
    const p:Point = snap() ? [Math.round(raw[0]*20)/20, Math.round(raw[1]*20)/20] : raw;
    const a = start(), b = end();
    if (mode()==="move" && a && b) {
      setEnd([b[0]+p[0]-a[0], b[1]+p[1]-a[1]]);
      setStart(p);
    } else if (mode()==="start") {
      setStart(p);
      if (!b) setMode("end");
    } else setEnd(p);
  };
  const confirm = () => {
    setError("");
    try {
      const data = session()!, pending = review();
      if (pending) {
        const id = props.controller.applyWall(pending.op,data.revision);
        props.committed(id);
        return;
      }
      const geometry = shape()!;
      if (mode() !== "remove") validateIfcWallGeometry(geometry);
      const op:IfcWallOperation = mode()==="remove" ? {kind:"remove",globalId:guid}
        : props.existing ? {kind:"update",globalId:guid,geometry}
        : {kind:"create",globalId:guid,geometry,storeyGlobalId:storey(),name:"Wall " + guid.slice(-6)};
      const changes = data.preview(op);
      if (!changes.length) { setError("Move the wall or change its dimensions before review."); return; }
      setReview({
        op, shapes: changes.flatMap(previewWall), walls: changes.length,
        openings: changes.reduce((total, change) => total + (change.hostedOpenings?.length ?? 0), 0),
      });
    } catch (e) { fail(e); }
  };
  return <dialog class="wall-tool" ref={dialog} aria-label="3D wall editor"
    onCancel={e => {e.preventDefault(); props.close();}}>
    <div class="wall-tool__plane" data-testid="wall-plane" onClick={place} />
    <section>
      <strong>{props.existing ? "Edit wall" : "New wall"}</strong>
      <Show when={session()} fallback={!error() && "Reading IFC…"}>{data => <>
        <Show when={!review()} fallback={<div role="status">
          <p>Review {review()?.walls} affected wall(s). {mode()==="remove" ? "Delete the highlighted wall?" : "Apply to the IFC model?"}</p>
          <Show when={review()?.openings}>{count => <p>{count()} hosted {count() === 1 ? "opening will stay with its wall" : "openings will stay with their walls"}.</p>}</Show>
        </div>}>
          <div>
            <For each={["start","end","move","remove"] as const}>{tool =>
              <Show when={tool !== "remove" || props.existing}>
                <button type="button" disabled={tool==="move" ? !end() : tool==="end" && !start()}
                  aria-pressed={mode()===tool} onClick={() => {reset(); setMode(tool);}}>
                  {{start:"Start",end:"End",move:"Move",remove:"Delete"}[tool]}
                </button>
              </Show>}
            </For>
          </div>
          <Show when={mode()!=="remove"}>
            <p>Tap the {mode()==="move" ? "new start to move the wall" : mode()+" point"} on the floor.</p>
            <div>
              <Show when={!props.existing}>
                <select aria-label="Wall storey" value={storey()} onChange={e => {
                  const level = data().storeys[e.currentTarget.selectedIndex]!;
                  setStorey(level.globalId); setElevation(level.elevation); reset();
                }}>
                  <For each={data().storeys}>{level => <option value={level.globalId}>{level.name}</option>}</For>
                </select>
              </Show>
              <label><input type="checkbox" checked={snap()} onChange={e=>setSnap(e.currentTarget.checked)} /> 5 cm grid</label>
            </div>
            <div>
              <label>Height (m)<input type="number" step="0.05" min="0.01" value={height()} onInput={e=>{reset();setHeight(e.currentTarget.valueAsNumber);}} /></label>
              <label>Thickness (m)<input type="number" min="0.01" step="0.01" value={width()} onInput={e=>{reset();setWidth(e.currentTarget.valueAsNumber);}} /></label>
            </div>
          </Show>
        </Show>
        <Show when={shape()}>{g => <output>Length {Math.hypot(g().end[0]-g().start[0],g().end[1]-g().start[1]).toFixed(3)} m</output>}</Show>
      </>}</Show>
      <Show when={error()}><p role="alert">{error()}</p></Show>
      <footer>
        <button type="button" onClick={props.close}>Cancel</button>
        <Show when={review()}><button type="button" onClick={reset}>Back</button></Show>
        <button type="button" disabled={!session() || !shape()} onClick={confirm}>
          {!review() ? "Review" : mode()==="remove" ? "Delete wall" : "Apply wall"}
        </button>
      </footer>
    </section>
  </dialog>;
}
