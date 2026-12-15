// npm run pack:embed -- --out <empty directory>
// npm run verify:embed -- --out <directory>   (from the same pinned Agility checkout)
import { lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { buildEmbed, cleanHead } from './lib/embed-package.mjs';

function checkPath(dir) {
  const parent = dirname(dir);
  if (parent !== dir) checkPath(parent);
  if (lstatSync(dir, { throwIfNoEntry: false })?.isSymbolicLink()) {
    throw new Error(`Refusing symlink in output path: ${dir}`);
  }
}

export function writeEmbed(out, files) {
  const dir = resolve(out);
  checkPath(dir);
  mkdirSync(dir, { recursive: true });
  if (readdirSync(dir).length) throw new Error('Output directory must be empty');
  for (const [name, bytes] of Object.entries(files)) writeFileSync(join(dir, name), bytes, { flag: 'wx' });
}

// Compare against a rebuild, never paths or digests supplied by the package itself. This also checks the
// canonical manifest schema, archive headers and checksums even if someone rewrites all the sidecars together.
export function verifyEmbed(out, expected) {
  const dir = resolve(out);
  checkPath(dir);
  const entries = readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isFile() || !Object.hasOwn(expected, entry.name)) throw new Error(`Unexpected entry: ${entry.name}`);
  }
  for (const [name, bytes] of Object.entries(expected)) {
    if (!entries.some((entry) => entry.name === name)) throw new Error(`Missing file: ${name}`);
    if (!readFileSync(join(dir, name)).equals(bytes)) throw new Error(`${name} differs from pinned build`);
  }
}

async function main() {
  const { values } = parseArgs({ options: { out: { type: 'string' }, verify: { type: 'boolean' } } });
  if (!values.out) throw new Error('Usage: node scripts/pack-embed.mjs [--verify] --out <directory>');
  const sha = cleanHead();
  const files = await buildEmbed(sha);
  if (values.verify) verifyEmbed(values.out, files);
  else writeEmbed(values.out, files);
  console.log(`${values.verify ? 'Verified' : 'Packed'} bp-agility at ${sha}`);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
