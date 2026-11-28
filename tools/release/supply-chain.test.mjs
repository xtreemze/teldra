import assert from "node:assert/strict";
import test from "node:test";
import {
  buildChecksumManifest, checkLicenseZones, checkRequiredArtifacts, evaluateLicenses, inventoryAssets,
  normalizePnpmLicenses, parseChecksumManifest, sha256Bytes, validateSbom, verifyChecksums,
} from "./lib.mjs";

const h = (s) => sha256Bytes(Buffer.from(s));
const policy = {
  allowedSpdx: ["MIT", "Apache-2.0", "MPL-2.0"],
  exceptions: [{ ecosystem: "python", name: "ifcopenshell", acceptedDeclarations: ["LGPL-3.0-or-later", "GNU LGPL v3+"] }],
  licenseAliases: { "BSD License": "MIT" },
};

test("checksum manifest is sorted, deterministic and round-trips", () => {
  const a = { path: "b.txt", sha256: h("b") };
  const b = { path: "a/z.txt", sha256: h("a") };
  const text = buildChecksumManifest([a, b]);
  assert.equal(text, buildChecksumManifest([b, a]));
  assert.equal(text, `${b.sha256} *a/z.txt\n${a.sha256} *b.txt\n`);
  assert.deepEqual(parseChecksumManifest(text), [b, a]);
});

test("checksum manifest rejects unsafe or duplicate paths and bad digests", () => {
  assert.throws(() => buildChecksumManifest([{ path: "../x", sha256: h("x") }]));
  assert.throws(() => buildChecksumManifest([{ path: "/x", sha256: h("x") }]));
  assert.throws(() => buildChecksumManifest([{ path: "x", sha256: "abc" }]));
  assert.throws(() => buildChecksumManifest([{ path: "x", sha256: h("x") }, { path: "x", sha256: h("x") }]));
});

test("checksum verification reports mismatch, missing and uncovered files", () => {
  const listed = [{ path: "a", sha256: h("a") }, { path: "b", sha256: h("b") }];
  assert.deepEqual(verifyChecksums(listed, { a: h("a"), b: h("b") }), []);
  const problems = verifyChecksums(listed, { a: h("tampered"), c: h("c") });
  assert.deepEqual(problems.sort(), ["digest mismatch: a", "listed but missing: b", "not covered by checksums: c"]);
});

test("license policy accepts allowed ids and OR/AND expressions", () => {
  const row = (license) => ({ ecosystem: "npm", name: "p", version: "1", license });
  assert.deepEqual(evaluateLicenses([row("MIT"), row("(MIT OR GPL-3.0)"), row("MIT AND Apache-2.0")], policy), []);
});

test("license policy rejects disallowed, AND-with-disallowed and missing licenses", () => {
  const row = (license) => ({ ecosystem: "npm", name: "p", version: "1", license });
  const v = evaluateLicenses([row("GPL-3.0-only"), row("MIT AND AGPL-3.0"), row(""), row("UNKNOWN")], policy);
  assert.equal(v.length, 4);
  assert.match(v[0], /disallowed license GPL-3.0-only/);
});

test("documented exception passes only for the exact package and license", () => {
  const ok = { ecosystem: "python", name: "ifcopenshell", version: "0.9.0", license: "LGPL-3.0-or-later" };
  assert.deepEqual(evaluateLicenses([ok], policy), []);
  assert.equal(evaluateLicenses([{ ...ok, name: "other" }], policy).length, 1);
});

test("pnpm license JSON normalises to sorted rows", () => {
  const rows = normalizePnpmLicenses({ MIT: [{ name: "z", versions: ["1.0.0"] }, { name: "a", versions: ["2.0.0", "1.0.0"] }] });
  assert.deepEqual(rows.map((r) => `${r.name}@${r.version}`), ["a@1.0.0", "a@2.0.0", "z@1.0.0"]);
});

test("bundled assets need license metadata", () => {
  const assetPolicy = {
    assetExtensions: [".png", ".glb"],
    entries: [{ pattern: "studio/icons/*", license: "repository-owned", provenance: "x" }],
  };
  const files = [
    { path: "studio/icons/a.png", sha256: h("a") },
    { path: "studio/rogue.glb", sha256: h("r") },
    { path: "studio/app.js", sha256: h("j") },
  ];
  const { assets, violations } = inventoryAssets(files, assetPolicy);
  assert.equal(assets.length, 1);
  assert.deepEqual(violations, ["bundled asset has no license metadata: studio/rogue.glb"]);
});

test("license zone scan flags Sweet Home code, bpy imports, GPL headers and vendor binaries", () => {
  const v = checkLicenseZones([
    { path: "packages/a/x.ts", text: "const ok = 1;" },
    { path: "packages/a/y.java", text: "import com.eteks.sweethome3d.model.Home;" },
    { path: "python/packages/p/b.py", text: "import bpy\n" },
    { path: "packages/a/z.ts", text: "// SPDX-License-Identifier: GPL-3.0-or-later" },
    { path: "packages/a/vendor.jar", text: null },
  ]);
  assert.equal(v.length, 4);
});

test("required-artifact gate fails closed on missing or empty artifacts", () => {
  assert.deepEqual(checkRequiredArtifacts({ a: 5, b: 1 }, ["a", "b"]), []);
  assert.equal(checkRequiredArtifacts({ a: 0 }, ["a", "b"]).length, 2);
});

test("SBOM validation requires CycloneDX with components", () => {
  assert.deepEqual(validateSbom({ bomFormat: "CycloneDX", components: [{}] }), []);
  assert.equal(validateSbom({ bomFormat: "SPDX", components: [] }).length, 2);
});

test("repository-owned workspace packages are not third-party inventory violations", () => {
  const owned = { ...policy, repositoryOwnedPrefixes: ["teldra-", "@teldra/"] };
  const rows = [{ ecosystem: "python", name: "teldra-ifc", version: "0.1.0", license: "" }];
  assert.deepEqual(evaluateLicenses(rows, owned), []);
  assert.equal(evaluateLicenses(rows, policy).length, 1);
});

test("exception accepts declared metadata variants and aliases map to SPDX", () => {
  const ifc = { ecosystem: "python", name: "ifcopenshell", version: "0.9.0", license: "GNU LGPL v3+" };
  assert.deepEqual(evaluateLicenses([ifc], policy), []);
  assert.deepEqual(evaluateLicenses([{ ecosystem: "python", name: "q", version: "1", license: "BSD License" }], policy), []);
  assert.equal(evaluateLicenses([{ ...ifc, license: "GPL-3.0" }], policy).length, 1);
});
