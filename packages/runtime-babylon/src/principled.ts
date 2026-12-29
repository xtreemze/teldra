// Portable, dependency-free CPU baker. Inputs and outputs are linear.
// Directions are in tangent space. The caller owns sampling and display encoding.
export const defaults = {
  specular: 1,
  specularTint: 0,
  ior: 1.5,
  anisotropy: 0,
  sheen: 0,
  sheenTint: 0.5,
  sheenRoughness: 0.5,
  clearcoat: 0,
  coatRoughness: 0.2,
  subsurface: 0,
  transmission: 0,
  emissionStrength: 1,
};
export type Layers = typeof defaults;
export type RGB = readonly [number, number, number];
export function validLayers(value: unknown): value is Layers {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const a = value as Layers;
  return (
    Object.keys(a).length === Object.keys(defaults).length &&
    (Object.keys(defaults) as (keyof Layers)[]).every(
      (k) =>
        Number.isFinite(a[k]) &&
        a[k] >= (k === "ior" ? 1 : 0) &&
        a[k] <= (k === "ior" ? 2.5 : k === "emissionStrength" ? 16 : 1),
    )
  );
}
export function preset(name: string): Layers {
  const a = { ...defaults };
  switch (name) {
    case "Water":
    case "Ink · teal":
      return { ...a, ior: 1.33, clearcoat: 0.65, transmission: 0.35 };
    case "Glass":
    case "Ink · sky":
      return { ...a, clearcoat: 0.35, transmission: 0.92 };
    case "Wet":
      return { ...a, clearcoat: 0.85, coatRoughness: 0.1 };
    case "Brushed":
    case "Metal":
    case "Steel":
    case "Rails":
    case "Brass":
    case "Ink · gold":
      return { ...a, anisotropy: 0.72 };
    case "Hair":
      return { ...a, anisotropy: 0.8, sheen: 0.18 };
    case "Satin":
      return { ...a, anisotropy: 0.48, sheen: 0.65, sheenRoughness: 0.28 };
    case "Velvet":
    case "Felt":
    case "Wool":
    case "Ink · ink":
      return { ...a, sheen: 0.76, sheenTint: 0.84 };
    case "Denim":
    case "Linen":
    case "Ink · denim":
    case "Ink · violet":
    case "Ink · rose":
      return { ...a, sheen: 0.35 };
    case "Paint":
    case "Painted solids":
    case "Leather":
    case "Roof tiles":
      return { ...a, clearcoat: 0.42 };
    case "Wood":
    case "Timber":
    case "Ink · wood":
      return { ...a, clearcoat: 0.16, anisotropy: 0.2 };
    case "Skin":
    case "Ink · skin":
    case "Ink · flesh":
      return { ...a, subsurface: 0.48, specular: 0.62 };
    case "Grass":
    case "Foliage":
    case "Ink · leaf":
      return { ...a, subsurface: 0.25 };
    case "Rubber":
      return { ...a, specular: 0.55 };
    default:
      return a;
  }
}
export const decode = (x: number) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
export const encode = (x: number) => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055);
const sat = (x: number) => Math.max(0, Math.min(1, x));
const fifth = (x: number) => x * x * x * x * x;
export function direction(x: number, y: number, z: number): RGB {
  const d = Math.hypot(x, y, z);
  return d > 0 ? [x / d, y / d, z / d] : [0, 0, 1];
}
export function light(x: number, y: number, z: number) {
  const l = direction(x, y, z),
    h = direction(l[0], l[1], 1 + l[2]);
  return { l, h };
}
const key = light(-0.45, 0.55, 1);
const black: RGB = [0, 0, 0];
export function shade(
  base: RGB,
  a: Layers,
  metal: number,
  rough: number,
  ao: number,
  n: RGB,
  emission: RGB = black,
  rig = key,
): RGB {
  const { l, h } = rig;
  const nv = Math.max(0.001, n[2]),
    nl = sat(n[0] * l[0] + n[1] * l[1] + n[2] * l[2]);
  const nh = sat(n[0] * h[0] + n[1] * h[1] + n[2] * h[2]);
  const fh = fifth(1 - h[2]),
    fl = fifth(1 - nl),
    fv = fifth(1 - nv);
  const fd = 2 * rough * h[2] * h[2] - 0.5;
  const diffuse = (1 + fd * fl) * (1 + fd * fv);
  const wrap = (nl + 0.36) / 1.36;
  const matte = ((1 - a.subsurface) * nl * diffuse + a.subsurface * wrap) * (1 - metal);
  // Anisotropic GGX with a local orthonormal frame and correlated Smith visibility.
  const t = direction(n[2], 0, -n[0]);
  const hx = t[0] * h[0] + t[2] * h[2],
    hy2 = Math.max(0, 1 - nh * nh - hx * hx);
  const micro = (r: number, anis: number) => {
    const alpha = Math.max(0.035, r * r),
      aspect = Math.sqrt(1 - 0.9 * anis);
    const d = (hx * aspect) ** 2 + hy2 / (aspect * aspect) + (nh * alpha) ** 2;
    const visibility =
      0.5 /
      Math.max(
        0.0001,
        nl * Math.sqrt(nv * nv * (1 - alpha * alpha) + alpha * alpha) +
          nv * Math.sqrt(nl * nl * (1 - alpha * alpha) + alpha * alpha),
      );
    return (nl * alpha * alpha * visibility) / Math.max(1e-8, d * d);
  };
  const spec = micro(rough, a.anisotropy);
  const coat = a.clearcoat * (0.04 + 0.96 * fh);
  const varnish = coat ? coat * micro(a.coatRoughness, 0) : 0;
  const dielectric = ((a.ior - 1) / (a.ior + 1)) ** 2 * a.specular;
  const fuzz = a.sheen * (0.12 + fv + fl * 0.4) * (0.5 + a.sheenRoughness);
  const lum = Math.max(0.001, 0.2126 * base[0] + 0.7152 * base[1] + 0.0722 * base[2]);
  function channel(i: 0 | 1 | 2) {
    const c = base[i],
      tint = c / lum;
    const f0 = metal * c + (1 - metal) * dielectric * (1 + a.specularTint * (tint - 1));
    const fresnel = f0 + (1 - f0) * fh;
    // Sky fill substitutes for a second scene sample in the indexed pass.
    const body =
      c *
      (ao * 0.32 +
        0.8 * matte * (1 - a.transmission) * (1 - fresnel) +
        0.58 * a.transmission * (1 - metal) +
        0.36 * metal);
    const rim = fuzz * (1 + a.sheenTint * (tint - 1));
    const highlight = spec * fresnel + varnish + rim;
    return sat(
      body * (1 - coat) + highlight / (1 + highlight) + c * emission[i] * a.emissionStrength,
    );
  }
  return [channel(0), channel(1), channel(2)];
}
export function extensions(a: Layers) {
  return {
    ...(a.specular !== 1 ? { KHR_materials_specular: { specularFactor: a.specular } } : {}),
    ...(a.ior !== 1.5 ? { KHR_materials_ior: { ior: a.ior } } : {}),
    ...(a.clearcoat
      ? {
          KHR_materials_clearcoat: {
            clearcoatFactor: a.clearcoat,
            clearcoatRoughnessFactor: a.coatRoughness,
          },
        }
      : {}),
    ...(a.sheen
      ? {
          KHR_materials_sheen: {
            sheenColorFactor: [a.sheen, a.sheen, a.sheen],
            sheenRoughnessFactor: a.sheenRoughness,
          },
        }
      : {}),
    ...(a.anisotropy ? { KHR_materials_anisotropy: { anisotropyStrength: a.anisotropy } } : {}),
    ...(a.transmission
      ? { KHR_materials_transmission: { transmissionFactor: a.transmission } }
      : {}),
    ...(a.emissionStrength !== 1
      ? { KHR_materials_emissive_strength: { emissiveStrength: a.emissionStrength } }
      : {}),
  };
}

// Import scalar extensions. Reject texture-driven layers that cannot be represented.
export function readLayers(input: unknown, base: Layers = defaults): Layers {
  if (input === undefined) return { ...base };
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw Error("Invalid material extensions");
  const e = input as Record<string, Record<string, unknown>>;
  const a = { ...base };
  for (const [name, props] of Object.entries(e)) {
    if (!name.startsWith("KHR_materials_")) continue;
    if (
      !props ||
      typeof props !== "object" ||
      Array.isArray(props) ||
      Object.keys(props).some((k) => k.endsWith("Texture"))
    )
      throw Error("Use scalar " + name + " settings");
    const number = (field: string, fallback: number) => {
      const n = props[field];
      if (n === undefined) return fallback;
      if (typeof n !== "number") throw Error("Invalid " + field);
      return n;
    };
    switch (name) {
      case "KHR_materials_clearcoat":
        a.clearcoat = number("clearcoatFactor", 0);
        a.coatRoughness = number("clearcoatRoughnessFactor", 0);
        break;
      case "KHR_materials_ior":
        a.ior = number("ior", 1.5);
        break;
      case "KHR_materials_specular":
        if (props["specularColorFactor"] !== undefined) throw Error("Use scalar specular");
        a.specular = number("specularFactor", 1);
        break;
      case "KHR_materials_transmission":
        a.transmission = number("transmissionFactor", 0);
        break;
      case "KHR_materials_emissive_strength":
        a.emissionStrength = number("emissiveStrength", 1);
        break;
      case "KHR_materials_anisotropy":
        if (number("anisotropyRotation", 0) !== 0) throw Error("Use tangent-aligned anisotropy");
        a.anisotropy = number("anisotropyStrength", 0);
        break;
      case "KHR_materials_sheen": {
        const rgb = props["sheenColorFactor"] ?? [0, 0, 0];
        if (!Array.isArray(rgb) || rgb.length !== 3 || !rgb.every((c) => c === rgb[0]))
          throw Error("Use neutral sheen colour");
        a.sheen = rgb[0];
        a.sheenRoughness = number("sheenRoughnessFactor", 0);
        break;
      }
      default:
        throw Error("Unsupported layer " + name);
    }
  }
  if (!validLayers(a)) throw Error("Layer outside supported range");
  return a;
}
