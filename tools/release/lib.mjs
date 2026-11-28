import { createHash } from "node:crypto";

export const sha256Bytes = (bytes) => createHash("sha256").update(bytes).digest("hex");

/** Deterministic `sha256sum`-compatible manifest: sorted by path, LF endings, binary-mode marker. */
export function buildChecksumManifest(entries) {
  const seen = new Set();
  for (const { path, sha256 } of entries) {
    if (!/^[a-f0-9]{64}$/.test(sha256)) throw new Error(`Invalid sha256 for ${path}`);
    if (path.startsWith("/") || path.split("/").includes("..") || /[\r\n]/.test(path)) {
      throw new Error(`Unsafe checksum path: ${path}`);
    }
    if (seen.has(path)) throw new Error(`Duplicate checksum path: ${path}`);
    seen.add(path);
  }
  return [...entries]
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
    .map(({ path, sha256 }) => `${sha256} *${path}\n`)
    .join("");
}

export function parseChecksumManifest(text) {
  return text.split("\n").filter(Boolean).map((line) => {
    const m = /^([a-f0-9]{64}) [ *](.+)$/.exec(line);
    if (!m) throw new Error(`Malformed checksum line: ${line}`);
    return { sha256: m[1], path: m[2] };
  });
}

/** Returns problems comparing a manifest against actual file digests ({path: sha256}). */
export function verifyChecksums(manifestEntries, actual) {
  const problems = [];
  const listed = new Set();
  for (const { path, sha256 } of manifestEntries) {
    listed.add(path);
    if (!(path in actual)) problems.push(`listed but missing: ${path}`);
    else if (actual[path] !== sha256) problems.push(`digest mismatch: ${path}`);
  }
  for (const path of Object.keys(actual)) {
    if (!listed.has(path)) problems.push(`not covered by checksums: ${path}`);
  }
  return problems;
}

function evaluateExpression(expr, allowed) {
  const tokens = expr.replace(/[()]/g, " ").split(/\s+/).filter(Boolean);
  // Flat evaluation: AND binds tighter than OR.
  const groups = [[]];
  for (const t of tokens) {
    if (t === "OR") groups.push([]);
    else if (t !== "AND") groups[groups.length - 1].push(t.replace(/\+$/, ""));
  }
  return groups.some((g) => g.length > 0 && g.every((id) => allowed.has(id)));
}

/** Normalises inventory rows and returns violations against the license policy. */
export function evaluateLicenses(rows, policy) {
  const allowed = new Set(policy.allowedSpdx);
  const violations = [];
  for (const row of rows) {
    const rawLicense = (row.license ?? "").trim();
    const license = policy.licenseAliases?.[rawLicense] ?? rawLicense;
    if ((policy.repositoryOwnedPrefixes ?? []).some((p) => row.name.startsWith(p))) continue;
    const exception = policy.exceptions.find(
      (e) => e.ecosystem === row.ecosystem && e.name === row.name &&
        (e.acceptedDeclarations ?? [e.license]).includes(rawLicense),
    );
    if (exception) continue;
    if (!license || /^(unknown|unlicensed|see license)/i.test(license)) {
      violations.push(`${row.ecosystem}:${row.name}@${row.version} has no declared license`);
    } else if (!evaluateExpression(license, allowed)) {
      violations.push(`${row.ecosystem}:${row.name}@${row.version} uses disallowed license ${license}`);
    }
  }
  return violations;
}

export function normalizePnpmLicenses(json) {
  const rows = [];
  for (const [license, pkgs] of Object.entries(json)) {
    for (const pkg of pkgs) {
      for (const version of pkg.versions) {
        rows.push({ ecosystem: "npm", name: pkg.name, version, license });
      }
    }
  }
  return sortRows(rows);
}

export function normalizePythonLicenses(list) {
  return sortRows(list.map((p) => ({ ecosystem: "python", name: p.name, version: p.version, license: p.license ?? "" })));
}

export function sortRows(rows) {
  const key = (r) => `${r.ecosystem}\0${r.name}\0${r.version}`;
  return [...rows].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
}

const globToRegExp = (g) =>
  new RegExp("^" + g.split("*").map((p) => p.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join("[^/]*") + "$");

/** Bundled assets (by extension) must each be covered by an asset-license entry. */
export function inventoryAssets(files, assetPolicy) {
  const exts = new Set(assetPolicy.assetExtensions);
  const matchers = assetPolicy.entries.map((e) => ({ e, re: globToRegExp(e.pattern) }));
  const assets = [];
  const violations = [];
  for (const { path, sha256 } of files) {
    const dot = path.lastIndexOf(".");
    if (dot < 0 || !exts.has(path.slice(dot).toLowerCase())) continue;
    const hit = matchers.find((m) => m.re.test(path));
    if (!hit) violations.push(`bundled asset has no license metadata: ${path}`);
    else assets.push({ path, sha256, license: hit.e.license, provenance: hit.e.provenance });
  }
  return { assets, violations };
}

const FORBIDDEN_IN_PORTABLE_CORE = [
  { re: /com\.eteks\./, why: "Sweet Home 3D implementation reference" },
  { re: /^\s*(import|from)\s+(bpy|bonsai)\b/m, why: "Blender/Bonsai import" },
  { re: /SPDX-License-Identifier:\s*[^\n]*\bA?GPL/i, why: "GPL license header" },
];
const FORBIDDEN_BINARY = /\.(jar|class|dll|dylib|so|exe)$/i;

/** Scans portable-core files ({path, text|null}) for clean-room and license-zone breaches. */
export function checkLicenseZones(files) {
  const violations = [];
  for (const { path, text } of files) {
    if (FORBIDDEN_BINARY.test(path)) violations.push(`${path}: bundled vendor binary in portable core`);
    if (text == null) continue;
    for (const { re, why } of FORBIDDEN_IN_PORTABLE_CORE) {
      if (re.test(text)) violations.push(`${path}: ${why}`);
    }
  }
  return violations;
}

/** Fail-closed gate: every required artifact must exist and be non-empty. */
export function checkRequiredArtifacts(present, required) {
  return required
    .filter((name) => !(name in present) || present[name] <= 0)
    .map((name) => `missing or empty required release artifact: ${name}`);
}

export function validateSbom(sbom) {
  const issues = [];
  if (!sbom || typeof sbom !== "object") return ["SBOM is not a JSON object"];
  if (sbom.bomFormat !== "CycloneDX") issues.push("SBOM bomFormat must be CycloneDX");
  if (!Array.isArray(sbom.components) || sbom.components.length === 0) issues.push("SBOM has no components");
  return issues;
}
