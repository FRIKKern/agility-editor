// Ported from fluid-editor@7ad69c00e85dc80323fa14896e551b712e2c337e scripts/check-app-modules.mjs
// Adapted: reads src/, scripts/, judge/ and feel/ instead of app pages, runs nothing (no stand-in globals), and prints
// its module graph as JSON for the modules and cycles checks. Started by module-graph.mjs, never on its own:
//   node --experimental-vm-modules --no-warnings scripts/lib/module-worker.mjs <root>
// Every .js/.mjs file in scope parses as an ES module; each relative import resolves to a file (one outside the scope
// is read too) and links, so a name the module does not export fails. A package name, node: builtin or URL is not
// followed: a stand-in module exports every name the sources ask of it.
import vm from 'node:vm';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { join, dirname, relative, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { codeFiles } from './ratchet.mjs';

const SCOPE = ['src', 'scripts', 'judge', 'feel'];
const root = resolve(process.argv[2] || '.');
const context = vm.createContext({});
/** @type {Map<string, string>} */
const source = new Map();
const data = new Set(); // relative imports of files that are not code (JSON): a default export stands in
const failures = [];
const isCode = (f) => !f.startsWith('external:') && !data.has(f);

/** The file a specifier names, or why it names none. */
function target(spec, from) {
  if (!/^\.{1,2}\//.test(spec)) return { file: `external:${spec}` };
  const abs = resolve(root, dirname(from), spec.replace(/[?#].*$/, ''));
  const file = relative(root, abs);
  if (file.startsWith('../')) return { why: `imports "${spec}", which is outside the repository` };
  if (!existsSync(abs) || !statSync(abs).isFile()) return { why: `imports "${spec}", and ${file} is not there` };
  if (!/\.m?js$/.test(file)) data.add(file);
  else if (!source.has(file)) source.set(file, readFileSync(abs, 'utf8'));
  return { file };
}

const fileOf = new WeakMap();
/** @type {Map<string, any>} each file's one parse, linked in step 2 */
const parsed = new Map();
function parse(f) {
  const m = new vm.SourceTextModule(source.get(f), { identifier: pathToFileURL(join(root, f)).href, context });
  fileOf.set(m, f);
  parsed.set(f, m);
  return m;
}
/** @returns {string[]} */
const specsOf = (m) => {
  const a = /** @type {any} */ (m);
  return a.moduleRequests ? a.moduleRequests.map((r) => r.specifier) : [...a.dependencySpecifiers];
};
// node --check names the line a parse error is on.
const where = (f) => {
  const r = spawnSync(process.execPath, ['--check', join(root, f)], { encoding: 'utf8' });
  const line = `${r.stderr}`.match(/:(\d+)\s*\n/);
  return line ? `:${line[1]}` : '';
};

// Every name the sources import or re-export from a module that is not followed, and default.
const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const asked = new Map();
function namesFrom(spec) {
  if (asked.has(spec)) return asked.get(spec);
  const names = new Set(['default']);
  const from = new RegExp(
    String.raw`\b(?:import|export)\s*(?:[\w$]+\s*,?)?\s*(?:\{([^}]*)\})?\s*from\s*["']${esc(spec)}["']`, 'g');
  for (const text of source.values()) for (const m of text.matchAll(from)) {
    for (const part of (m[1] ?? '').replace(/\/\/.*$|\/\*[\s\S]*?\*\//gm, '').split(',')) {
      const n = part.trim().split(/\s+as\s+/)[0];
      if (/^[A-Za-z_$][\w$]*$/.test(n)) names.add(n);
    }
  }
  asked.set(spec, [...names]);
  return asked.get(spec);
}

// 1. Every module parses, and each relative import names a file that is there. A Map walk also visits the files
// target() adds from outside the scope.
const scope = new Set(codeFiles(root, SCOPE));
for (const f of scope) source.set(f, readFileSync(join(root, f), 'utf8'));
/** @type {Map<string, { spec: string, file: string }[]>} */
const edges = new Map();
/** @type {Record<string, number>} */
const imports = {};
const bad = new Set(); // files whose graph cannot link: reported once, at the file at fault
for (const f of source.keys()) {
  let m;
  try { m = parse(f); } catch (e) { failures.push(`${f}${where(f)}: does not parse: ${e.message}`); continue; }
  const specs = [...new Set(specsOf(m))];
  if (scope.has(f)) imports[f] = specs.length;
  const to = [];
  for (const spec of specs) {
    const r = target(spec, f);
    if (r.why) { failures.push(`${f}: ${r.why}`); bad.add(f); } else to.push({ spec, file: r.file });
  }
  edges.set(f, to);
}

// 2. Every import links: the name it asks for is exported. Files link in dependency order, each module parsed and
// linked once: by a file's turn every import outside its own cycle has linked, or the file is skipped as bad, so a
// missing name is reported at the file that asks for it and not again at every importer. (Linking a fresh copy of
// each file's graph gave the same failures, but parsed the whole tree once per file: 4.6 s of a 4.9 s read.)
const stand = new Map();
const get = (g) => {
  if (parsed.has(g)) return parsed.get(g);
  if (!stand.has(g)) {
    const names = g.startsWith('external:') ? namesFrom(g.slice(9)) : ['default'];
    stand.set(g, new vm.SyntheticModule(names, () => {}, { context, identifier: g }));
  }
  return stand.get(g);
};
async function linkError(f) {
  const m = get(f);
  if (m.status === 'linked') return ''; // linked with an earlier file of its own cycle
  try {
    await m.link((spec, ref) => get(edges.get(fileOf.get(ref)).find((e) => e.spec === spec).file));
    return '';
  } catch (e) { return e.message; }
}
const reach = (f) => {
  const seen = new Set();
  const walk = (g) => { if (seen.has(g)) return; seen.add(g); for (const e of edges.get(g) ?? []) walk(e.file); };
  walk(f);
  return seen;
};
const order = [], visited = new Set();
const visit = (g) => {
  if (visited.has(g) || !edges.has(g)) return;
  visited.add(g);
  for (const e of edges.get(g)) visit(e.file);
  order.push(g);
};
for (const f of edges.keys()) visit(f);
for (const f of order) {
  if ([...reach(f)].some((g) => bad.has(g) || (isCode(g) && !edges.has(g)))) { bad.add(f); continue; }
  const why = await linkError(f);
  if (why) { failures.push(`${f}: ${why}`); bad.add(f); }
}

/** @type {Record<string, string[]>} */
const graph = {};
for (const [f, to] of edges) graph[f] = [...new Set(to.map((e) => e.file).filter(isCode))];
process.stdout.write(JSON.stringify({ files: [...scope], edges: graph, imports, failures }));
