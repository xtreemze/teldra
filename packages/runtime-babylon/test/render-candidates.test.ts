import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { Scene } from "@babylonjs/core/scene";
import { describe, expect, it } from "vitest";
import { installBatchedRenderCandidates } from "../src/render-candidates.js";

describe("batched render candidates", () => {
  it("omits only retired representations from render enumeration, in Babylon order", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    try {
      const first = new Mesh("ordinary", scene);
      const folded = new Mesh("folded source", scene);
      folded.setEnabled(false);
      const hidden = new Mesh("hidden layer", scene);
      hidden.setEnabled(false);
      const batch = new Mesh("rendered batch", scene);
      const suppressed = new Set<AbstractMesh>([folded]);
      const invalidate = installBatchedRenderCandidates(scene, mesh => suppressed.has(mesh));
      const ids = () => {
        const { data, length } = scene.getActiveMeshCandidates();
        return data.slice(0, length).map(mesh => mesh.name);
      };
      expect(ids()).toEqual([first.name, hidden.name, batch.name]);
      expect(scene.meshes).toContain(folded);
      const cached = scene.getActiveMeshCandidates();
      expect(scene.getActiveMeshCandidates()).toBe(cached);

      // Layer toggles still go through Babylon; a hidden layer remains a candidate.
      hidden.setEnabled(true);
      expect(ids()).toContain(hidden.name);

      // Mesh updates may retire the original and the corresponding batch while
      // adding a physical replacement and runtime-owned handles in the same frame.
      folded.dispose();
      batch.dispose();
      suppressed.clear();
      invalidate();
      const replacement = new Mesh("replacement", scene);
      const helper = new Mesh("gizmo helper", scene);
      expect(ids()).toEqual(scene.meshes.map(mesh => mesh.name));
      expect(ids()).toContain(replacement.name);
      expect(ids()).toContain(helper.name);
      expect(ids()).not.toContain(folded.name);
      expect(ids()).not.toContain(batch.name);
    } finally { scene.dispose(); engine.dispose(); }
  });

  it("invalidates on same-count mesh replacement and on a change of batch membership", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    try {
      const old = new Mesh("old", scene);
      const original = new Mesh("source", scene);
      original.setEnabled(false);
      const suppressed = new Set<AbstractMesh>([original]);
      const invalidate = installBatchedRenderCandidates(scene, mesh => suppressed.has(mesh));
      expect(scene.getActiveMeshCandidates().data).toEqual([old]);
      old.dispose();
      const replacement = new Mesh("replacement", scene);
      expect(scene.getActiveMeshCandidates().data).toEqual([replacement]);
      suppressed.clear();
      invalidate();
      expect(scene.getActiveMeshCandidates().data).toEqual(scene.meshes);
    } finally { scene.dispose(); engine.dispose(); }
  });
});
