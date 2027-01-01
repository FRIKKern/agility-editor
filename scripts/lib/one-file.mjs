// The editor's files for the dev page as one. The page asks for some 750 files, one by one, and that is most of what
// it costs Chrome to open it. Here they are put together in the order the page runs them, with nothing taken out, and
// each file's own address gives its names from the one: a test that imports a file in the page gets the one the page
// runs, not a second copy.
import { posix } from 'node:path';
import { rollup } from 'rollup';
import { resolveAsset } from './barkui-serve.mjs';

const ONE = '/one-file.js';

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
 * @param {string[]} entries the page's scripts, in order
 * @returns {Promise<Map<string, string>>} */
export async function oneFile(assets, entries) {
  /** @type {Map<string, string[]>} */ const names = new Map();
  const build = async (/** @type {string} */ start) => {
    const bundle = await rollup({
      input: ONE,
      treeshake: false,
      onwarn: ({ code, message }) => { if (code !== 'CIRCULAR_DEPENDENCY') throw new Error(message); },
      plugins: [{
        name: 'dev-page',
        resolveId: (spec, from) => from && from !== ONE ? address(assets.importMap, spec, from) : spec,
        load(id) {
          if (id === ONE) return start;
          const asset = resolveAsset(assets, id);
          if (!asset) throw new Error(`the page has no ${id}`);
          return String(asset.body);
        },
        moduleParsed({ id, exports }) { if (id !== ONE) names.set(id, exports ?? []); },
      }],
    });
    try { return (await bundle.generate({ format: 'es' })).output[0].code; } finally { await bundle.close(); }
  };
  const run = entries.map((url) => `import ${JSON.stringify(url)};`).join('\n');
  await build(run);
  const ids = [...names.keys()];
  const own = (/** @type {string} */ name, /** @type {number} */ i) => `m${i}_${name}`;
  const code = await build([run, ...ids.map((id, i) => {
    const list = (names.get(id) ?? []).map((name) => `${name} as ${own(name, i)}`);
    return list.length ? `export { ${list.join(', ')} } from ${JSON.stringify(id)};` : '';
  })].join('\n'));
  const files = new Map([[ONE, code]]);
  ids.forEach((id, i) => {
    const list = (names.get(id) ?? []).map((name) => `${own(name, i)} as ${name}`);
    files.set(id, list.length ? `export { ${list.join(', ')} } from '${ONE}';\n` : `import '${ONE}';\n`);
  });
  return files;
}
