# Signing hook (reserved)

Teldra currently ships only a web bundle, so no platform signing is required.
`release-manifest.json` records `signing.status = "not-required"`. When native
installers are distributed, add a signing job to `.github/workflows/release.yml`
that signs the installer subjects, appends their digests to `release-manifest.json`
via `supply-chain.mjs manifest --subject`, and flips the status. The checksum and
attestation steps already cover any additional file in `dist/release`.
