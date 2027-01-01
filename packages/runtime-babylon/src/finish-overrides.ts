import { RawTexture } from "@babylonjs/core/Materials/Textures/rawTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { paintSurface, planarUV } from "./surface-brush.js";
import { readFinish, writeFinish } from "./exchange.js";
import { preset, encode, decode } from "./principled.js";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import type { Scene } from "@babylonjs/core/scene";
import type { FinishData } from "./exchange.js";
import { validLayers } from "./principled.js";

export const finishTools = { readFinish, writeFinish, preset, encode, decode };
// Own only the temporary material. A source may be shared across IFC identities.
export function finishOverrides(
	scene: Scene,
	parts: ReadonlyMap<string, readonly AbstractMesh[]>,
) {
	const drafts = new Map<
		string,
		{
			material: PBRMaterial;
			original: Map<AbstractMesh, AbstractMesh["material"]>;
			value: FinishData;
			texture?: RawTexture;
			recipe?: string;
			cleanups: (() => void)[];
		}
	>();
	function reset(id: string) {
		const d = drafts.get(id);
		if (!d) return;
		for (const [mesh, source] of d.original)
			if (!mesh.isDisposed() && mesh.material === d.material)
				mesh.material = source;
		d.texture?.dispose();
		for (const release of d.cleanups) release();
		d.material.dispose(false, false);
		drafts.delete(id);
	}
	function apply(
		id: string,
		value: FinishData | null,
		tile?: Uint8Array,
		recipe?: string,
	) {
		if (tile && tile.length !== 4096)
			throw Error("Expected a 32 × 32 RGBA tile");
		if (!value) {
			reset(id);
			return;
		}
		const meshes = parts.get(id)?.filter((m) => !m.isDisposed());
		if (
			!meshes?.length ||
			meshes.some((m) => m.getClassName() === "InstancedMesh")
		)
			throw Error("Select an independent rendered object");
		const a = value.layers;
		if (
			!validLayers(a) ||
			value.base.length !== 3 ||
			value.emission.length !== 3 ||
			![
				...value.base,
				...value.emission,
				value.metallic,
				value.roughness,
			].every((n) => Number.isFinite(n) && n >= 0 && n <= 1)
		)
			throw Error("Invalid finish");
		let d = drafts.get(id);
		const projections = tile && !d?.texture ? meshes.map(planarUV) : [];
		if (!d) {
			const material = new PBRMaterial("Studio finish", scene);
			d = {
				material,
				cleanups: [],
				original: new Map(meshes.map((m) => [m, m.material])),
				value,
			};
			drafts.set(id, d);
			for (const mesh of meshes) mesh.material = material;
		}
		const m = d.material;
		if (tile) {
			if (!d.texture) {
				d.texture = RawTexture.CreateRGBATexture(
					tile,
					32,
					32,
					scene,
					false,
					false,
					Texture.NEAREST_SAMPLINGMODE,
				);
				d.texture.gammaSpace = true;
				for (const install of projections)
					if (install) d.cleanups.push(install());
				m.albedoTexture = d.texture;
			} else d.texture.update(tile);
			if (recipe) d.recipe = recipe;
		}
		m.albedoColor = new Color3(...value.base);
		m.metallic = value.metallic;
		m.roughness = value.roughness;
		m.emissiveColor = new Color3(...value.emission).scale(a.emissionStrength);
		m.indexOfRefraction = a.ior;
		m.metallicF0Factor = a.specular;
		m.clearCoat.isEnabled = a.clearcoat > 0;
		m.clearCoat.intensity = a.clearcoat;
		m.clearCoat.roughness = a.coatRoughness;
		m.sheen.isEnabled = a.sheen > 0;
		m.sheen.intensity = a.sheen;
		m.sheen.roughness = a.sheenRoughness;
		m.anisotropy.isEnabled = a.anisotropy > 0;
		m.anisotropy.intensity = a.anisotropy;
		m.subSurface.isRefractionEnabled = a.transmission > 0;
		m.subSurface.refractionIntensity = a.transmission;
		m.subSurface.isTranslucencyEnabled = a.subsurface > 0;
		m.subSurface.translucencyIntensity = a.subsurface;
		d.value = structuredClone(value);
	}
	return {
		...finishTools,
		graph: (id: string) => drafts.get(id)?.recipe,
		brush: (
			id: string,
			paint: (u: number, v: number, begin: boolean) => void,
		) => paintSurface(scene, () => parts.get(id) ?? [], paint),
		apply,
		reset,
		sourceMaterial(
			id: string | undefined,
			mesh: AbstractMesh,
		): AbstractMesh["material"] {
			const draft = id === undefined ? undefined : drafts.get(id);
			if (draft && mesh.material === draft.material && draft.original.has(mesh))
				return draft.original.get(mesh) ?? null;
			return mesh.material;
		},
		read(id: string): FinishData | null {
			const d = drafts.get(id);
			if (d) return structuredClone(d.value);
			const source = parts.get(id)?.[0]?.material;
			if (!(source instanceof PBRMaterial)) return null;
			const clamp = (n: number) => Math.max(0, Math.min(1, n));
			const color = (rgb: Color3) =>
				[clamp(rgb.r), clamp(rgb.g), clamp(rgb.b)] as const;
			return {
				base: color(source.albedoColor),
				metallic: clamp(source.metallic ?? 0),
				roughness: clamp(source.roughness ?? 0.6),
				emission: color(source.emissiveColor),
				layers: {
					...preset("Plaster"),
					ior: Math.max(1, Math.min(2.5, source.indexOfRefraction)),
					clearcoat: source.clearCoat.isEnabled
						? clamp(source.clearCoat.intensity)
						: 0,
					coatRoughness: clamp(source.clearCoat.roughness),
					sheen: source.sheen.isEnabled ? clamp(source.sheen.intensity) : 0,
					anisotropy: source.anisotropy.isEnabled
						? clamp(source.anisotropy.intensity)
						: 0,
				},
			};
		},
		dispose() {
			for (const id of drafts.keys()) reset(id);
		},
	};
}
