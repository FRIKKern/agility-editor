// Ported from fluid-editor@7ad69c00e85dc80323fa14896e551b712e2c337e scripts/check-names.mjs
// Adapted: its parse step alone, run by scripts/checks/names.mjs as a child with --expose-internals, files as JSON.
// Parses each file it is given with the acorn that ships inside Node (no install; Node keeps it internal, hence the
// flag) and prints, as JSON, the names each one reads that it does not declare or import, with their lines, and the
// globals of a fresh Node process (the language's own plus Node's: process, console, setTimeout, URL ...).
//   node --expose-internals scripts/lib/names-parse.mjs <root> <file>...
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { freeNames } from './names-scope.mjs';

const globals = Object.getOwnPropertyNames(globalThis);
const require = createRequire(import.meta.url);
let acorn;
try { acorn = require('internal/deps/acorn/acorn/dist/acorn'); } catch (e) {
  const error = `this Node (${process.version}) has no internal acorn to parse with: ${e.message}`;
  console.log(JSON.stringify({ error }));
  process.exit(0);
}
const [root, ...list] = process.argv.slice(2);
const files = list.map((file) => {
  let ast;
  try {
    const text = readFileSync(join(root, file), 'utf8');
    ast = acorn.parse(text, { ecmaVersion: 'latest', sourceType: 'module', locations: true });
  } catch (e) {
    return { file, error: e.message, line: e.loc?.line ?? 0 };
  }
  const { free, refs } = freeNames(ast);
  return { file, refs, free: free.map((n) => ({ name: n.name, line: n.loc.start.line })) };
});
console.log(JSON.stringify({ globals, files }));
