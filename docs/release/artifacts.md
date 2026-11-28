# Release supply-chain artifacts

`.github/workflows/release.yml` builds a release candidate on `v*` tags (and as a
dry run on manual dispatch or when release tooling changes). Tag pushes create a
draft GitHub release; nothing is published automatically. All actions are pinned
to commit SHAs and dependency resolution is frozen.

| Artifact | Producer | Purpose |
| --- | --- | --- |
| `teldra-studio-web.tar.gz` | deterministic tar of `dist/pages` | the distributed bundle |
| `sbom.cdx.json` | syft (`anchore/sbom-action`), CycloneDX JSON | SBOM from lockfiles |
| `license-inventory.json` | `supply-chain.mjs licenses` | npm + Python dependency licenses and bundled-asset licenses |
| `NOTICE.txt` | `supply-chain.mjs notices` | notices and attributions, including web-ifc MPL-2.0 text |
| `compatibility-report.json` | `supply-chain.mjs compat` | schema ids and digests, project compatibility policy, fixture groups |
| `license-zones.json` | `supply-chain.mjs zones` | clean-room SH3D and Blender/GPL zone scan of the portable core |
| `release-manifest.json` | `supply-chain.mjs manifest` | source commit, toolchain manifest hash, lockfile hashes, subject digests, signing hook state |
| `SHA256SUMS` | `supply-chain.mjs checksums` | sha256 of every other artifact |
| GitHub attestations | `actions/attest-build-provenance`, `actions/attest-sbom` | signed provenance for `SHA256SUMS` subjects and SBOM |

## Gates (the job fails when any is violated)

- `release/license-policy.json`: disallowed or undeclared dependency licenses
  (SPDX OR/AND expressions evaluated; documented exceptions such as IfcOpenShell LGPL).
- `release/asset-licenses.json`: every bundled non-code asset needs license and provenance metadata.
- Zone scan: no `com.eteks` references, `bpy`/`bonsai` imports, GPL headers or vendor binaries in
  `apps`, `packages`, `schemas`, `python/packages`.
- `verify`: all required artifacts exist and are non-empty, SBOM is CycloneDX with components,
  the manifest records a source commit and the current `toolchain/manifest.json` hash, and
  `SHA256SUMS` matches every file exactly.

## Verifying a download

```sh
sha256sum -c SHA256SUMS
gh attestation verify teldra-studio-web.tar.gz --repo xtreemze/teldra
```

## Signing

No native installers are distributed, so `release-manifest.json` records
`signing.status = "not-required"`. See `tools/release/signing-hook.md` for where signing attaches.

## Not covered yet

Repository license grant approval (`portableCoreTarget` owner approval) still blocks a public
release via `pnpm release:check --release`.
