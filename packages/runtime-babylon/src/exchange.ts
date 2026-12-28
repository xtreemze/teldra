import { defaults, type Layers, type RGB, validLayers } from "./principled";
export type FinishData = {
  base: RGB;
  roughness: number;
  metallic: number;
  emission: RGB;
  layers: Layers;
};
export type Format = "mtlx" | "usda";
const names: Record<keyof Layers, string> = {
  specular: "specular",
  specularTint: "",
  ior: "specular_IOR",
  anisotropy: "specular_anisotropy",
  sheen: "sheen",
  sheenTint: "",
  sheenRoughness: "sheen_roughness",
  clearcoat: "coat",
  coatRoughness: "coat_roughness",
  subsurface: "subsurface",
  transmission: "transmission",
  emissionStrength: "emission",
};
const usd: Partial<Record<keyof Layers, string>> = {
  ior: "ior",
  clearcoat: "clearcoat",
  coatRoughness: "clearcoatRoughness",
};
const keys = Object.keys(names) as (keyof Layers)[];
function check(f: FinishData) {
  if (
    !validLayers(f.layers) ||
    f.base.length !== 3 ||
    f.emission.length !== 3 ||
    ![...f.base, ...f.emission, f.metallic, f.roughness].every(
      (v) => Number.isFinite(v) && v >= 0 && v <= 1,
    )
  )
    throw Error("Invalid finish values");
  return f;
}
export function writeFinish(f: FinishData, format: Format) {
  check(f);
  const a = f.layers;
  if (format === "mtlx") {
    const input = (key: string, value: number | RGB) =>
      '    <input name="' +
      key +
      '" type="' +
      (typeof value === "number" ? "float" : "color3") +
      '" value="' +
      value +
      '"/>';
    return [
      '<?xml version="1.0"?>',
      '<materialx version="1.39" colorspace="lin_rec709">',
      '  <standard_surface name="Finish" type="surfaceshader" studio_specularTint="' +
        a.specularTint +
        '" studio_sheenTint="' +
        a.sheenTint +
        '">',
      input("base", 1),
      input("base_color", f.base),
      input("metalness", f.metallic),
      input("specular_roughness", f.roughness),
      input("emission_color", f.emission),
      ...keys.filter((k) => names[k]).map((k) => input(names[k], a[k])),
      "  </standard_surface>",
      '  <surfacematerial name="Material" type="material">',
      '    <input name="surfaceshader" type="surfaceshader" nodename="Finish"/>',
      "  </surfacematerial>",
      "</materialx>",
    ].join("\n");
  }
  return [
    "#usda 1.0",
    '(defaultPrim = "Material")',
    'def Material "Material"',
    "{",
    "    token outputs:surface.connect = </Material/Finish.outputs:surface>",
    '    def Shader "Finish"',
    "    {",
    '        uniform token info:id = "UsdPreviewSurface"',
    "        color3f inputs:diffuseColor = (" + f.base + ")",
    "        color3f inputs:emissiveColor = (" +
      f.emission.map((v) => v * a.emissionStrength) +
      ")",
    "        float inputs:metallic = " + f.metallic,
    "        float inputs:roughness = " + f.roughness,
    ...keys.map(
      (k) =>
        "        " +
        (usd[k] ? "float inputs:" + usd[k] : "custom float studio:" + k) +
        " = " +
        a[k],
    ),
    "        token outputs:surface",
    "    }",
    "}",
  ].join("\n");
}
// Deliberately limited to one constant shader. Never follow references or execute graphs.
export function readFinish(text: string): FinishData {
  if (text.length > 262144) throw Error("Material too large");
  const isUsd = text.trimStart().startsWith("#usda 1.0");
  const props = new Map<string, string>();
  function put(k: string, v: string) {
    if (props.has(k) || !v.trim()) throw Error("Missing or repeated " + k);
    props.set(k, v);
  }
  if (isUsd) {
    if (
      !/info:id\s*=\s*"UsdPreviewSurface"/.test(text) ||
      text.includes("@") ||
      /inputs:\w+\.connect/.test(text) ||
      text.match(/def\s+Shader\b/g)?.length !== 1 ||
      !text.trimEnd().endsWith("}")
    )
      throw Error("Use one inline USD Preview Surface");
    for (const match of text.matchAll(
      /(?:float|color3f)\s+(inputs|studio):(\w+)\s*=\s*(\([^)]*\)|[^\s#]+)/g,
    ))
      put((match[1] === "studio" ? "studio_" : "") + match[2], match[3]!.replace(/[()]/g, ""));
  } else {
    if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw Error("External definitions unsupported");
    const doc = new DOMParser().parseFromString(text, "application/xml");
    const nodes = doc.querySelectorAll("standard_surface"),
      node = nodes[0];
    if (
      doc.documentElement.tagName !== "materialx" ||
      !node ||
      nodes.length !== 1 ||
      doc.querySelector("parsererror")
    )
      throw Error("Use one MaterialX Standard Surface");
    for (const el of node.children) {
      if (el.tagName !== "input" || el.hasAttribute("nodename") || el.hasAttribute("nodegraph"))
        throw Error("Use constant inputs");
      put(el.getAttribute("name") ?? "", el.getAttribute("value") ?? "");
    }
    for (const k of ["studio_specularTint", "studio_sheenTint"])
      if (node.hasAttribute(k)) put(k, node.getAttribute(k)!);
  }
  function number(k: string, fallback: number) {
    return props.has(k) ? Number(props.get(k)) : fallback;
  }
  function rgb(k: string, fallback: string): RGB {
    const values = (props.get(k) ?? fallback).split(",");
    if (values.length !== 3 || values.some((v) => !v.trim()))
      throw Error("Expected three colour components");
    return [Number(values[0]), Number(values[1]), Number(values[2])];
  }
  const layers = { ...defaults };
  for (const k of keys) layers[k] = number((isUsd ? usd[k] : names[k]) || "studio_" + k, layers[k]);
  const key = isUsd ? "diffuseColor" : "base_color";
  if (!props.has(key)) throw Error("Set an explicit base colour");
  const base = rgb(key, ""),
    emitted = rgb(isUsd ? "emissiveColor" : "emission_color", "0,0,0");
  const weight = isUsd ? 1 : number("base", 1);
  if (!(weight >= 0 && weight <= 1)) throw Error("Invalid base weight");
  return check({
    base: base.map((v) => v * weight) as unknown as RGB,
    emission: isUsd
      ? (emitted.map((v) => v / (layers.emissionStrength || 1)) as unknown as RGB)
      : emitted,
    metallic: number(isUsd ? "metallic" : "metalness", 0),
    roughness: number(isUsd ? "roughness" : "specular_roughness", isUsd ? 0.5 : 0.2),
    layers,
  });
}
