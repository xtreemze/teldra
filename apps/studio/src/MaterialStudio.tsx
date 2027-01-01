import { Portal } from "solid-js/web";
import { surfacePanel } from "./surface-panel";
import { onMount, createEffect, createSignal, For, onCleanup } from "solid-js";
import type { finishOverrides } from "@teldra/runtime-babylon";
import "./MaterialStudio.css";

export function MaterialStudio(props: {
	id: string;
	api: Pick<
		ReturnType<typeof finishOverrides>,
		| "apply"
		| "read"
		| "preset"
		| "encode"
		| "decode"
		| "readFinish"
		| "writeFinish"
	> &
		Partial<Pick<ReturnType<typeof finishOverrides>, "graph" | "brush">>;
}) {
	const api = props.api;
	const blank = () => ({
		base: [0.5, 0.42, 0.3] as const,
		roughness: 0.6,
		metallic: 0,
		emission: [0, 0, 0] as const,
		layers: api.preset("Plaster"),
	});
	type Finish = ReturnType<typeof api.readFinish>;
	const [draft, setDraft] = createSignal<Finish>(api.read(props.id) ?? blank());
	const [status, setStatus] = createSignal("");
	const [painting, setPainting] = createSignal(false);
	let alive = true;
	let host!: HTMLDivElement;
	let panel: ReturnType<typeof surfacePanel> | undefined;
	onMount(() => {
		panel = surfacePanel(host, {
			label: "Apply texture to object",
			source: api.graph?.(props.id),
			finish: draft,
			apply: (tile, recipe) => {
				const next: Finish = { ...draft(), base: [1, 1, 1] };
				api.apply(props.id, next, tile, recipe);
				setDraft(next);
				setStatus(
					"Texture applied to the selected object. Save graph to keep the surface.",
				);
			},
			attach: api.brush
				? (paint) => {
						const detach = api.brush!(props.id, paint);
						setPainting(true);
						return () => {
							detach();
							setPainting(false);
						};
					}
				: undefined,
		});
	});
	createEffect(() => {
		draft();
		panel?.compare();
	});
	onCleanup(() => {
		alive = false;
		panel?.release();
	});
	function apply(next: Finish | null) {
		try {
			if (!next) panel?.release();
			api.apply(props.id, next);
			setDraft(next ?? api.read(props.id) ?? blank());
			setStatus(next ? "Viewport finish applied" : "Source restored");
		} catch (error) {
			setStatus(String(error));
		}
	}
	function download(format: "mtlx" | "usda") {
		const link = document.createElement("a");
		link.href = URL.createObjectURL(
			new Blob([api.writeFinish(draft(), format)], { type: "text/plain" }),
		);
		link.download = "finish." + format;
		link.click();
		setTimeout(() => URL.revokeObjectURL(link.href), 1000);
	}
	const color = (key: "base" | "emission") => (
		<label>
			{key === "base" ? "Base colour" : "Emission"}
			<input
				type="color"
				value={
					"#" +
					draft()
						[key].map((v) =>
							Math.round(api.encode(v) * 255)
								.toString(16)
								.padStart(2, "0"),
						)
						.join("")
				}
				onInput={(e) => {
					const hex = e.currentTarget.value;
					const channel = (i: number) =>
						api.decode(parseInt(hex.slice(i, i + 2), 16) / 255);
					apply({ ...draft(), [key]: [channel(1), channel(3), channel(5)] });
				}}
			/>
		</label>
	);
	function slider(
		key: "metallic" | "roughness" | keyof Finish["layers"],
		label: string,
		min = 0,
		max = 1,
	) {
		const value = () =>
			key === "metallic" || key === "roughness"
				? draft()[key]
				: draft().layers[key];
		return (
			<label>
				{label}
				<input
					type="range"
					min={min}
					max={max}
					step="0.01"
					value={value()}
					onInput={(e) => {
						const v = e.currentTarget.valueAsNumber;
						apply(
							key === "metallic" || key === "roughness"
								? { ...draft(), [key]: v }
								: { ...draft(), layers: { ...draft().layers, [key]: v } },
						);
					}}
				/>
				<output>{value().toFixed(2)}</output>
			</label>
		);
	}
	return (
		<details
			class="finish-studio"
			onToggle={(e) => {
				if (!e.currentTarget.open) panel?.release();
			}}
		>
			<summary>Material Studio</summary>
			<p>
				Viewport only. Save graphs separately from finish files. The brush
				projects through other objects onto the selection. IFC stays unchanged.
			</p>
			<label>
				Preset
				<select
					onChange={(e) => {
						const name = e.currentTarget.value;
						if (!name) return;
						apply({
							...draft(),
							layers: api.preset(name),
							metallic: name === "Brass" ? 0.93 : 0,
							roughness:
								name === "Glass"
									? 0.13
									: name === "Brass"
										? 0.27
										: name === "Satin"
											? 0.34
											: 0.68,
						});
						e.currentTarget.value = "";
					}}
				>
					<option value="">Choose finish</option>
					<For
						each={[
							"Wood",
							"Glass",
							"Brass",
							"Paint",
							"Linen",
							"Satin",
							"Leather",
							"Plaster",
						]}
					>
						{(name) => <option>{name}</option>}
					</For>
				</select>
			</label>
			<div
				ref={host}
				class="surface-host"
				classList={{ painting: painting() }}
			/>
			{painting() && (
				<Portal>
					<button
						type="button"
						class="finish-stop"
						onClick={() => panel?.release()}
					>
						Finish painting
					</button>
				</Portal>
			)}
			{color("base")}
			{slider("roughness", "Roughness")}
			{slider("metallic", "Metallic")}
			<details>
				<summary>Surface layers</summary>
				{slider("specular", "Specular")}
				{slider("ior", "IOR", 1, 2.5)}
				{slider("anisotropy", "Anisotropy")}
				{slider("clearcoat", "Clearcoat")}
				{slider("coatRoughness", "Coat roughness")}
				{slider("sheen", "Sheen")}
				{slider("sheenRoughness", "Sheen roughness")}
				{slider("transmission", "Transmission")}
				{slider("subsurface", "Translucency")}
				{color("emission")}
				{slider("emissionStrength", "Strength", 0, 16)}
			</details>
			<label>
				Import
				<input
					type="file"
					accept=".mtlx,.usda"
					onChange={async (e) => {
						const input = e.currentTarget,
							f = input.files?.[0];
						input.value = "";
						if (!f) return;
						try {
							if (f.size > 262144)
								throw Error("Choose a single finish under 256 KiB");
							const text = await f.text();
							if (alive) apply(api.readFinish(text));
						} catch (err) {
							if (alive) setStatus(String(err));
						}
					}}
				/>
			</label>
			<div>
				<button type="button" onClick={() => download("mtlx")}>
					MaterialX
				</button>
				<button type="button" onClick={() => download("usda")}>
					USD
				</button>
				<button type="button" onClick={() => apply(null)}>
					Restore source
				</button>
			</div>
			<p role="status">{status()}</p>
		</details>
	);
}
