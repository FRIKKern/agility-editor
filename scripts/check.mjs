// The check runner: every check in scripts/checks/<name>.mjs, all in parallel, every failure reported.
// A check's default export is { name, budgetMs, plantExpect, emptyOk?, run(root) -> { inputs, failures[] } }.
// Each check also runs against its plant (scripts/checks/<name>/plant/, or the tree its plant/make.mjs writes). The
// run fails when a plant passes, reads nothing, or fails for a reason other than the ones plantExpect names; when a
// check has no plant; when a check reads nothing (an empty input), unless it declares emptyOk with a reason; and
// when a check runs past its budget (it is stopped at three times its budget). No browser, no network.
//   node scripts/check.mjs            every check
//   node scripts/check.mjs <name>...  only these
import { readdirSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = process.env.AGILITY_ROOT || fileURLToPath(new URL('..', import.meta.url));
const dir = join(root, 'scripts/checks');

async function plantRoot(name) {
  const p = join(dir, name, 'plant');
  if (!existsSync(p)) return null;
  const make = join(p, 'make.mjs');
  if (!existsSync(make)) return { path: p, done() {} };
  const tmp = mkdtempSync(join(tmpdir(), `plant-${name}-`));
  await (await import(pathToFileURL(make).href)).default(tmp);
  return { path: tmp, done: () => rmSync(tmp, { recursive: true, force: true }) };
}

function contract(check) {
  const bad = [];
  if (!check || typeof check.run !== 'function' || !check.name) {
    bad.push('not a check: needs a default { name, budgetMs, plantExpect, run }');
  }
  else {
    if (!(check.budgetMs > 0)) bad.push('budgetMs is missing');
    const expect = check.plantExpect;
    if (!Array.isArray(expect) || !expect.length || !expect.every((r) => r instanceof RegExp))
      bad.push('plantExpect must list the failures its plant is meant to produce (RegExps)');
    const reason = typeof check.emptyOk === 'string' && check.emptyOk.length >= 10;
    if ('emptyOk' in check && !reason) bad.push('emptyOk must be a reason');
  }
  return bad;
}

/** @typedef {{ name: string, out: string[], ms: number, inputs: number, empty: boolean }} Result */
/** @returns {Promise<Result>} */
async function runOne(file) {
  const t0 = performance.now();
  const check = (await import(pathToFileURL(join(dir, file)).href)).default;
  const out = contract(check);
  if (out.length) return { name: check?.name || file, out, ms: 0, inputs: 0, empty: false };
  const real = await check.run(root);
  out.push(...real.failures);
  if (!real.inputs && !check.emptyOk) {
    out.push('read nothing: an empty input fails (declare emptyOk with a reason if it is legitimately empty)');
  }
  const plant = await plantRoot(check.name);
  if (!plant) out.push(`no plant: add scripts/checks/${check.name}/plant/`);
  else {
    try {
      const p = await check.run(plant.path);
      if (!p.failures.length) out.push('its plant passes: the check cannot fail');
      else if (!p.inputs) out.push('its plant reads nothing, so it fails for the wrong reason');
      else for (const re of check.plantExpect)
        if (!p.failures.some((f) => re.test(f))) out.push(`its plant does not produce the failure ${re}`);
    } finally { plant.done(); }
  }
  const ms = Math.round(performance.now() - t0);
  if (ms > check.budgetMs) out.push(`took ${ms} ms, over its budget of ${check.budgetMs} ms`);
  return { name: check.name, out, ms, inputs: real.inputs, empty: !real.inputs && Boolean(check.emptyOk) };
}

/** @returns {Promise<Result>} */
async function withTimeout(file) {
  const check = (await import(pathToFileURL(join(dir, file)).href)).default;
  const limit = 3 * (check?.budgetMs > 0 ? check.budgetMs : 10000);
  let timer;
  const stop = new Promise((resolve) => {
    const out = [`stopped after ${limit} ms (three times its budget)`];
    timer = setTimeout(() => resolve({ name: check?.name || file, out, ms: limit, inputs: 0, empty: false }), limit);
  });
  try { return await Promise.race([runOne(file), stop]); } finally { clearTimeout(timer); }
}

const want = process.argv.slice(2);
const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.mjs')).sort() : [];
const picked = want.length ? files.filter((f) => want.includes(f.replace(/\.mjs$/, ''))) : files;
if (want.length && picked.length !== want.length) {
  console.error(`FAIL unknown check: ${want.filter((w) => !files.includes(w + '.mjs')).join(', ')}`);
  process.exit(1);
}
if (!picked.length) { console.error('FAIL no checks found: an empty corpus fails'); process.exit(1); }
const threw = (f, e) => ({ name: f, out: [`threw: ${e.message}`], ms: 0, inputs: 0, empty: false });
const results = await Promise.all(picked.map((f) => withTimeout(f).catch((e) => threw(f, e))));
let bad = 0;
for (const r of results) {
  if (r.out.length) { bad++; for (const o of r.out) console.error(`FAIL ${r.name}: ${o}`); }
  else console.log(`ok   ${r.name} (${r.inputs} inputs${r.empty ? ', empty: allowed' : ''}, ${r.ms} ms)`);
}
console.log(bad ? `check: ${bad} of ${results.length} failed` : `check: all ${results.length} passed`);
process.exit(bad ? 1 : 0);
