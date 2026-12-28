import { createResource, createSignal, Show } from "solid-js";
import type { PlanSource } from "@teldra/projection";
import { PlanView } from "./PlanView";

/** Load the archive's architectural projection only on demand. No editor or history is created. */
export function ProjectPlanReview(props: { read: () => Promise<PlanSource> }) {
  const [requested, setRequested] = createSignal(false);
  const [source, { refetch }] = createResource(requested, () => props.read());
  return <details onToggle={event => { if (event.currentTarget.open) setRequested(true); }}>
    <summary style={{ padding: ".7rem", cursor: "pointer" }}>Inspect floor plans</summary>
    <Show when={!source.error} fallback={<p role="alert">Could not read the IFC floor plans. <button type="button" onClick={() => void refetch()}>Retry</button></p>}>
      <Show when={source()} fallback={<p>Reading IFC…</p>}>{plan =>
        <PlanView host={{ source: plan() }} />
      }</Show>
    </Show>
  </details>;
}
