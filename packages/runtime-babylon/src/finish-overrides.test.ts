import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { Scene } from "@babylonjs/core/scene";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { expect, it } from "vite-plus/test";
import { finishOverrides } from "./finish-overrides.js";

it("isolates selected render parts and releases only preview materials", () => {
	const engine = new NullEngine(),
		scene = new Scene(engine);
	try {
		const source = new PBRMaterial("source", scene);
		const a = CreateBox("selected", {}, scene),
			b = CreateBox("other", {}, scene);
		a.material = b.material = source;
		const api = finishOverrides(
			scene,
			new Map([
				["wall", [a]],
				["other", [b]],
			]),
		);
		const initial = scene.materials.length;
		const next = {
			...api.read("wall")!,
			metallic: 0.93,
			layers: api.preset("Brass"),
		};
		expect(() => api.apply("unknown", next)).toThrow();
		expect(() => api.apply("wall", { ...next, roughness: 3 })).toThrow();
		api.apply("wall", next);
		expect(a.material).not.toBe(source);
		expect(b.material).toBe(source);
		expect(api.read("wall")).toEqual(next);
		api.apply("wall", { ...next, metallic: 0.5 });
		expect(scene.materials).toHaveLength(initial + 1);
		api.reset("wall");
		expect(a.material).toBe(source);
		expect(scene.materials).toHaveLength(initial);
		api.apply("wall", next);
		api.dispose();
		expect(a.material).toBe(source);
	} finally {
		scene.dispose();
		engine.dispose();
	}
});
