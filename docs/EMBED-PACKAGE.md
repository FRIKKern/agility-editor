# Shipping the Agility embed

Use Node 22.12 or later and Git in a clean Agility checkout at the reviewed commit. Install the pinned build tools
and choose an empty or new directory whose path contains no symlinks.

```sh
npm ci --ignore-scripts
npm run pack:embed -- --out dist/agility
npm run verify:embed -- --out dist/agility
```

The packer reads the element and its imports, layout, license and notice from Git at HEAD.
A tracked change fails the command. Untracked files never enter the package.
The output path does not affect the bytes.

- `agility.tgz` contains `LICENSE`, `NOTICE`, `agility.css` and `agility.js` in that order.
  The same four files sit beside the archive for direct use.
- `SOURCE.json` records the Git SHA, build command, supported contracts, license, file sizes, SHA-256
  hashes and SHA-384 subresource integrity values. It sits outside the archive so it can hash the archive.
- `SHA256SUMS` covers the four files, archive and manifest.

## Barkpark sync

Copy the entire output directory unchanged to `api/assets/agility/`. In CI, check out the independently
reviewed Agility SHA, install as above and run the verifier from that checkout against the imported directory.

```sh
npm run verify:embed -- --out "$BARKPARK_ROOT/api/assets/agility"
```

The verifier rebuilds the expected contents from that checkout and compares the exact file set and bytes.
It rejects missing, extra, symlinked or changed files, including a rewritten manifest and matching checksums.

Serve `script` and `styles` relative to the asset root. The script registers `<bp-agility>` and needs no
module loader. Desk supplies BarkUI tokens, base styles and the button, segmented-control and toolbar parts.
Use `integrity.script` and `integrity.styles` from the imported `SOURCE.json` at Desk build time.
The runtime response from `GET /v1/embed/agility` cannot override those pins.
