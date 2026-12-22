import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { Scene } from "@babylonjs/core/scene";

/**
 * Skip source meshes that are permanently disabled while a merged batch stands
 * in for them. The canonical meshes remain in Scene.meshes for edit and picking
 * metadata; Babylon still owns frustum culling, visibility, and submission.
 */
export function installBatchedRenderCandidates(
  scene: Scene,
  isSuppressedBatchSource: (mesh: AbstractMesh) => boolean,
): () => void {
  const defaultCandidates = scene.getActiveMeshCandidates.bind(scene);
  let snapshot: ReturnType<Scene["getActiveMeshCandidates"]> | undefined;
  let previousArray: AbstractMesh[] | undefined;
  let previousLength = -1;
  const invalidate = () => { snapshot = undefined; };
  scene.onNewMeshAddedObservable.add(invalidate);
  scene.onMeshRemovedObservable.add(invalidate);

  scene.getActiveMeshCandidates = () => {
    const current = defaultCandidates();
    // An add can be visible in the list before Babylon publishes its observable.
    if (!snapshot || current.data !== previousArray || current.length !== previousLength) {
      const data: AbstractMesh[] = [];
      for (let i = 0; i < current.length; i++) {
        const mesh = current.data[i]!;
        if (!isSuppressedBatchSource(mesh)) data.push(mesh);
      }
      snapshot = { data, length: data.length };
      previousArray = current.data;
      previousLength = current.length;
    }
    return snapshot;
  };
  return invalidate;
}
