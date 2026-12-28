import {createEffect, createSignal, For, onCleanup, onMount, Show} from "solid-js";
import {validateIfcWallGeometry, type IfcWallOperation, type IfcWallGeometry} from "@teldra/application";
import type {StudioProjectController} from "./StudioProjectController";
import type {TwinViewportHandle} from "./TwinViewport";
import {newIfcGlobalId, explainRefusal} from "./planEditing";
import "./ViewportWall.css";

type Session = Awaited<ReturnType<StudioProjectController["prepareWalls"]>>;
type Point = readonly [number, number];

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
  const [review, setReview] = createSignal<{op:IfcWallOperation; shapes:IfcWallGeometry[]}>();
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
    try { shapes.forEach(w => validateIfcWallGeometry(w)); } catch { return; }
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
      setReview({op, shapes:changes.map(c => (c.after ?? c.before)!)});
    } catch (e) { fail(e); }
  };
  return <dialog class="wall-tool" ref={dialog} aria-label="3D wall editor"
    onCancel={e => {e.preventDefault(); props.close();}}>
    <div class="wall-tool__plane" data-testid="wall-plane" onClick={place} />
    <section>
      <strong>{props.existing ? "Edit wall" : "New wall"}</strong>
      <Show when={session()} fallback={!error() && "Reading IFC…"}>{data => <>
        <Show when={!review()} fallback={<p>Review {review()?.shapes.length} affected wall(s). {mode()==="remove" ? "Delete the highlighted wall?" : "Apply to the IFC model?"}</p>}>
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
