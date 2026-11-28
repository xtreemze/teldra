#!/usr/bin/env node
// Release supply-chain tooling. Subcommands: licenses, compat, zones, notices, manifest, checksums, verify.
import { execFileSync } from "node:child_process";
import { readdir, readFile, writeFile, mkdir, stat } from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";
import process from "node:process";
import {
  buildChecksumManifest, checkLicenseZones, checkRequiredArtifacts, evaluateLicenses, inventoryAssets,
  normalizePnpmLicenses, normalizePythonLicenses, parseChecksumManifest, sha256Bytes, sortRows,
  validateSbom, verifyChecksums,
} from "./lib.mjs";

const root = resolve(new URL("../../", import.meta.url).pathname);
const args = process.argv.slice(3);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const readJson = async (p) => JSON.parse(await readFile(p, "utf8"));
const writeJson = (p, v) => writeFile(p, JSON.stringify(v, null, 2) + "\n");
const fail = (title, items) => {
  console.error(`${title}:\n${items.map((i) => `  - ${i}`).join("\n")}`);
  process.exit(1);
};

async function walk(dir, skip = () => false) {
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, e.name);
    if (skip(e.name, e.isDirectory())) continue;
    if (e.isDirectory()) out.push(...(await walk(full, skip)));
    else if (e.isFile()) out.push(full);
  }
  return out.sort();
}
const posix = (base, p) => relative(base, p).split(sep).join("/");
async function digests(dir, exclude = []) {
  const result = {};
  for (const f of await walk(dir)) {
    const rel = posix(dir, f);
    if (!exclude.includes(rel)) result[rel] = sha256Bytes(await readFile(f));
  }
  return result;
}

export const REQUIRED = [
  "sbom.cdx.json", "license-inventory.json", "compatibility-report.json", "license-zones.json",
  "NOTICE.txt", "release-manifest.json", "SHA256SUMS",
];

const commands = {
  async licenses() {
    const out = resolve(opt("out", "dist/release"));
    const bundle = resolve(opt("bundle", "dist/pages"));
    const rows = sortRows([
      ...normalizePnpmLicenses(await readJson(opt("pnpm"))),
      ...normalizePythonLicenses(await readJson(opt("python"))),
    ]);
    const policy = await readJson(join(root, "release/license-policy.json"));
    const assetPolicy = await readJson(join(root, "release/asset-licenses.json"));
    const files = Object.entries(await digests(bundle)).map(([path, sha256]) => ({ path, sha256 }));
    const { assets, violations: assetViolations } = inventoryAssets(files, assetPolicy);
    await mkdir(out, { recursive: true });
    await writeJson(join(out, "license-inventory.json"), {
      schemaVersion: "0.1.0", dependencies: rows, bundledAssets: assets, exceptions: policy.exceptions,
    });
    const violations = [...evaluateLicenses(rows, policy), ...assetViolations];
    if (violations.length) fail("License policy violations", violations);
    console.log(`License inventory: ${rows.length} dependencies, ${assets.length} bundled assets.`);
  },

  async compat() {
    const out = resolve(opt("out", "dist/release"));
    const schemaDir = join(root, "schemas/json");
    const schemas = [];
    for (const f of (await readdir(schemaDir)).filter((n) => n.endsWith(".json")).sort()) {
      const text = await readFile(join(schemaDir, f));
      const json = JSON.parse(text);
      schemas.push({ file: f, id: json.$id, sha256: sha256Bytes(text) });
    }
    const corpus = await readJson(join(root, "fixtures/corpus.json"));
    const policy = await readJson(join(root, "release/policy.json"));
    await mkdir(out, { recursive: true });
    await writeJson(join(out, "compatibility-report.json"), {
      schemaVersion: "0.1.0",
      projectCompatibility: policy.projectCompatibility,
      schemas,
      fixtureGroups: corpus.fixtures.map((f) => f.id).sort(),
      note: "Schema and migration validity is enforced by pnpm test; this report records what the release was built against.",
    });
    console.log(`Compatibility report: ${schemas.length} schemas.`);
  },

  async zones() {
    const out = resolve(opt("out", "dist/release"));
    const core = ["apps", "packages", "schemas", "python/packages"];
    const files = [];
    for (const dir of core) {
      const skip = (n, d) => d && ["node_modules", "dist", ".venv", "__pycache__", "test-results"].includes(n);
      for (const f of await walk(join(root, dir), skip)) {
        const rel = posix(root, f);
        const isText = /\.(m?[jt]sx?|py|json|toml|md|css|html)$/.test(rel);
        const isTest = /(^|\/)(tests?|__tests__)\/|\.(test|spec)\.[jt]sx?$/.test(rel);
        files.push({ path: rel, text: isText && !isTest ? await readFile(f, "utf8") : null, binaryCheckOnly: !isText });
      }
    }
    const violations = checkLicenseZones(files);
    await mkdir(out, { recursive: true });
    await writeJson(join(out, "license-zones.json"), {
      schemaVersion: "0.1.0", portableCore: core, scannedFiles: files.length, violations,
      separateZones: ["integrations/sweethome3d", "integrations/blender"], sh3dCompatibility: "clean-room-format-compatibility-only",
    });
    if (violations.length) fail("Clean-room / license-zone violations", violations);
    console.log(`License zones clean (${files.length} portable-core files scanned).`);
  },

  async notices() {
    const out = resolve(opt("out", "dist/release"));
    const inv = await readJson(join(out, "license-inventory.json"));
    const lines = ["Teldra third-party notices", "==========================", "",
      "Exact versions and licenses of all dependencies and bundled assets follow.", "",
      ...inv.dependencies.map((d) => `${d.ecosystem}:${d.name}@${d.version}  ${d.license}`), "",
      "Bundled assets", "--------------",
      ...inv.bundledAssets.map((a) => `${a.path}  ${a.license}  (${a.provenance})`), ""];
    const webIfc = join(root, "apps/studio/node_modules/web-ifc/LICENSE.md");
    lines.push("web-ifc (MPL-2.0) license text", "-----------------------------", await readFile(webIfc, "utf8"));
    await writeFile(join(out, "NOTICE.txt"), lines.join("\n"));
    console.log("NOTICE.txt written.");
  },

  async manifest() {
    const out = resolve(opt("out", "dist/release"));
    const commit = opt("commit") ?? execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
    const toolchain = sha256Bytes(await readFile(join(root, "toolchain/manifest.json")));
    const subjects = {};
    for (const name of args.filter((_, i) => args[i - 1] === "--subject")) {
      subjects[name] = sha256Bytes(await readFile(resolve(out, name)));
    }
    await writeJson(join(out, "release-manifest.json"), {
      schemaVersion: "0.1.0", version: opt("version", "0.0.0-dev"), sourceCommit: commit,
      toolchainManifestSha256: toolchain, lockfiles: {
        "pnpm-lock.yaml": sha256Bytes(await readFile(join(root, "pnpm-lock.yaml"))),
        "python/uv.lock": sha256Bytes(await readFile(join(root, "python/uv.lock"))),
      },
      subjects,
      signing: { status: "not-required", hook: "tools/release/signing-hook.md",
        note: "Native installers are not distributed; platform signing attaches here when they are." },
    });
    console.log(`release-manifest.json written for ${commit}.`);
  },

  async checksums() {
    const out = resolve(opt("out", "dist/release"));
    const d = await digests(out, ["SHA256SUMS"]);
    await writeFile(join(out, "SHA256SUMS"), buildChecksumManifest(Object.entries(d).map(([path, sha256]) => ({ path, sha256 }))));
    console.log(`SHA256SUMS covers ${Object.keys(d).length} files.`);
  },

  async verify() {
    const out = resolve(opt("out", "dist/release"));
    const present = {};
    for (const n of REQUIRED.concat(args.filter((_, i) => args[i - 1] === "--require"))) {
      present[n] = await stat(join(out, n)).then((s) => s.size, () => 0);
    }
    const problems = checkRequiredArtifacts(present, Object.keys(present));
    if (!problems.length) {
      const sbomIssues = validateSbom(await readJson(join(out, "sbom.cdx.json")));
      problems.push(...sbomIssues);
      const m = await readJson(join(out, "release-manifest.json"));
      if (!/^[a-f0-9]{40}([a-f0-9]{24})?$/.test(m.sourceCommit ?? "")) problems.push("release manifest lacks sourceCommit");
      if (m.toolchainManifestSha256 !== sha256Bytes(await readFile(join(root, "toolchain/manifest.json")))) {
        problems.push("release manifest toolchain hash does not match toolchain/manifest.json");
      }
      const listed = parseChecksumManifest(await readFile(join(out, "SHA256SUMS"), "utf8"));
      problems.push(...verifyChecksums(listed, await digests(out, ["SHA256SUMS"])));
    }
    if (problems.length) fail("Release artifact verification failed", problems);
    console.log("Release artifacts verified.");
  },
};

const cmd = process.argv[2];
if (!commands[cmd]) {
  console.error(`Usage: supply-chain.mjs <${Object.keys(commands).join("|")}> [options]`);
  process.exit(2);
}
await commands[cmd]();
