import { isMeshInteractable } from "./view-controls.js";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { Scene } from "@babylonjs/core/scene";

// Only the display mesh gets UVs. Project its two widest local axes when
// the source has none, including untextured IFC boxes.
export function planarUV(mesh: AbstractMesh) {
	if (mesh.isVerticesDataPresent("uv")) return;
	const xyz = mesh.getVerticesData("position");
	if (!(mesh instanceof Mesh) || !xyz?.length) throw Error("No paintable mesh");
	const { minimum, maximum } = mesh.getBoundingInfo().boundingBox;
	const low = minimum.asArray(),
		size = maximum.subtract(minimum).asArray();
	const axes = [0, 1, 2].sort((a, b) => size[b]! - size[a]!);
	const uv = new Float32Array((xyz.length / 3) * 2);
	for (let i = 0; i < xyz.length / 3; i++)
		for (let j = 0; j < 2; j++) {
			const axis = axes[j]!;
			uv[2 * i + j] = (xyz[3 * i + axis]! - low[axis]!) / (size[axis] || 1);
		}
	return () => {
		mesh.makeGeometryUnique();
		mesh.setVerticesData("uv", uv);
		return () => {
			if (!mesh.isDisposed() && mesh.getVerticesData("uv") === uv)
				mesh.removeVerticesData("uv");
		};
	};
}

export function paintSurface(
	scene: Scene,
	selected: () => readonly AbstractMesh[],
	paint: (u: number, v: number, begin: boolean) => void,
) {
	const canvas = scene.getEngine().getRenderingCanvas();
	if (!canvas) throw Error("No viewport");
	const abort = new AbortController();
	let pointer: number | undefined,
		last: AbstractMesh | null = null,
		x = 0,
		y = 0;
	function dab(e: PointerEvent) {
		const box = canvas!.getBoundingClientRect();
		// Project onto the selected object only, even when a neighbouring
		// partition overlaps it from this camera angle.
		const targets = selected();
		const hit = scene.pick(
			e.clientX - box.left,
			e.clientY - box.top,
			(candidate) =>
				targets.includes(candidate) && isMeshInteractable(candidate),
			false,
			scene.cameraToUseForPointers ?? undefined,
		);
		const mesh = hit?.pickedMesh;
		const uv = hit?.getTextureCoordinates();
		if (!mesh || !uv) {
			last = null;
			return;
		}
		const u = uv.x - Math.floor(uv.x),
			v = uv.y - Math.floor(uv.y);
		paint(
			u,
			v,
			mesh !== last || Math.abs(u - x) > 0.5 || Math.abs(v - y) > 0.5,
		);
		last = mesh;
		x = u;
		y = v;
	}
	const opt = { capture: true, signal: abort.signal };
	window.addEventListener(
		"pointerdown",
		(e) => {
			if (e.target !== canvas || !e.isPrimary || e.button !== 0) return;
			pointer = e.pointerId;
			last = null;
			canvas.setPointerCapture(pointer);
			e.preventDefault();
			e.stopImmediatePropagation();
			dab(e);
		},
		opt,
	);
	canvas.addEventListener(
		"pointermove",
		(e) => {
			if (pointer !== e.pointerId) return;
			e.stopImmediatePropagation();
			dab(e);
		},
		opt,
	);
	const end = (e: PointerEvent) => {
		if (e.pointerId === pointer) {
			pointer = undefined;
			last = null;
			e.stopImmediatePropagation();
		}
	};
	canvas.addEventListener("pointerup", end, opt);
	canvas.addEventListener("pointercancel", end, opt);
	canvas.addEventListener("click", (e) => e.stopImmediatePropagation(), opt);
	return () => abort.abort();
}
