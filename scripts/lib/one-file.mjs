// The editor's files as one, for the tests in CI. The dev page asks for some 750 files, one by one, and that is most
// of what it costs Chrome to open it. Here its scripts are put together in the order the page runs them, with nothing
// taken out. Each file's own address gives its names from the one, so a test that imports a file in the page gets the
// one the page runs, not a second copy. A file the page asks for only when it needs it is left as it is.
import { writeFileSync } from 'node:fs';
import { posix } from 'node:path';
import { loadBarkuiAssets, PARTS, resolveAsset } from './barkui-serve.mjs';

const ONE = '/one-file.js';
/** Set before the address of a file the page asks for later: one it has already may be asked for so too. Taken out
 * again only where it is asked for: the editor's own code has `later:` in it. */
const LATER = 'later:';
const ENTRIES = ['/barkui/boot.js', '/src/element/standalone.js'];

/** A specifier's address in the page, as the import map gives it.
 * @param {any} map @param {string} spec @param {string} from */
function address({ imports, scopes }, spec, from) {
  const scope = Object.keys(scopes).filter((at) => from.startsWith(at) && scopes[at][spec])
    .sort((a, b) => b.length - a.length)[0];
  const mapped = scope ? scopes[scope][spec] : imports[spec];
  if (mapped) return mapped;
  if (!/^\.{0,2}\//.test(spec)) throw new Error(`${from} asks for ${spec}, which the import map does not have`);
  return posix.resolve(posix.dirname(from), spec);
}

/** What the page's scripts ask for, by address: the one file, and a short one for each that gives its names.
 * @param {ReturnType<typeof import('./barkui-serve.mjs').loadBarkuiAssets>} assets
 * @returns {Promise<Record<string, string>>} */
export async function oneFile(assets) {
  const { rollup } = await import('rollup');
  /** @type {Map<string, string[]>} */ const names = new Map();
  const build = async (/** @type {string} */ start) => {
    const bundle = await rollup({
      input: ONE,
      treeshake: false,
      onwarn: ({ code, message }) => { if (code !== 'CIRCULAR_DEPENDENCY') throw new Error(message); },
      plugins: [{
        name: 'dev-page',
        resolveId: (spec, from) => from && from !== ONE ? address(assets.importMap, spec, from) : spec,
        resolveDynamicImport: (spec, from) => typeof spec === 'string'
          ? { id: LATER + address(assets.importMap, spec, from), external: true } : null,
        load(id) {
          if (id === ONE) return start;
          const asset = resolveAsset(assets, id);
          if (!asset) throw new Error(`the page has no ${id}`);
          return String(asset.body);
        },
        moduleParsed({ id, exports }) { if (id !== ONE) names.set(id, exports ?? []); },
      }],
    });
    try {
      const { output: [{ code }] } = await bundle.generate({ format: 'es' });
      return code.replaceAll(`import('${LATER}`, "import('");
    } finally { await bundle.close(); }
  };
  const run = ENTRIES.map((url) => `import ${JSON.stringify(url)};`).join('\n');
  await build(run);
  const ids = [...names.keys()];
  const own = (/** @type {string} */ name, /** @type {number} */ i) => `m${i}_${name}`;
  const code = await build([run, ...ids.map((id, i) => {
    const list = (names.get(id) ?? []).map((name) => `${name} as ${own(name, i)}`);
    return list.length ? `export { ${list.join(', ')} } from ${JSON.stringify(id)};` : '';
  })].join('\n'));
  return { [ONE]: code, ...Object.fromEntries(ids.map((id, i) => {
    const list = (names.get(id) ?? []).map((name) => `${own(name, i)} as ${name}`);
    return [id, list.length ? `export { ${list.join(', ')} } from '${ONE}';\n` : `import '${ONE}';\n`];
  })) };
}

/** Puts the files of this checkout together and writes them here, for readOneFile (barkui-serve.mjs).
 * @param {string} root @param {string} path */
export async function writeOneFile(root, path) {
  writeFileSync(path, JSON.stringify({ root, files: await oneFile(loadBarkuiAssets(root, PARTS)) }));
}
