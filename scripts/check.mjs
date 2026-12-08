// Runs every check in scripts/checks/<name>.mjs in its own worker, one at a time, and reports every failure.
// A check's default export is { name, budgetMs, plantExpect, emptyOk?, run(root) -> { inputs, failures[] } }.
// Each check also runs against its plant (scripts/checks/<name>/plant/, or the tree its plant/make.mjs writes). The
// run fails when a plant passes, reads nothing, or fails for a reason other than the ones plantExpect names; when a
// check has no plant; when a check reads nothing (an empty input), unless it declares emptyOk with a reason; and
// when a check runs past its budget. Workers have a separate import cutoff and are stopped at three times the
// check's budget once loaded. No browser, no network.
//   node scripts/check.mjs            every check
//   node scripts/check.mjs <name>...  only these
import { randomUUID } from 'node:crypto';
import { readdirSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';

const importLimit = 30000;

async function plantRoot(dir, name) {
  const p = join(dir, name, 'plant');
  if (!existsSync(p)) return null;
  const make = join(p, 'make.mjs');
  if (!existsSync(make)) return p;
  const tmp = join(tmpdir(), `plant-${name}-${randomUUID()}`);
  // Register the path before creating it so the parent can clean up after an interrupted setup.
  parentPort.postMessage({ kind: 'plantDir', path: tmp });
  mkdirSync(tmp, { mode: 0o700 });
  await (await import(pathToFileURL(make).href)).default(tmp);
  return tmp;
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
async function runOne(root, dir, check) {
  const t0 = performance.now();
  const real = await check.run(root);
  const out = [...real.failures];
  if (!real.inputs && !check.emptyOk) {
    out.push('read nothing: an empty input fails (declare emptyOk with a reason if it is legitimately empty)');
  }
  const plant = await plantRoot(dir, check.name);
  if (!plant) out.push(`no plant: add scripts/checks/${check.name}/plant/`);
  else {
    const p = await check.run(plant);
    if (!p.failures.length) out.push('its plant passes: the check cannot fail');
    else if (!p.inputs) out.push('its plant reads nothing, so it fails for the wrong reason');
    else for (const re of check.plantExpect)
      if (!p.failures.some((f) => re.test(f))) out.push(`its plant does not produce the failure ${re}`);
  }
  const ms = Math.round(performance.now() - t0);
  if (ms > check.budgetMs) out.push(`took ${ms} ms, over its budget of ${check.budgetMs} ms`);
  return { name: check.name, out, ms, inputs: real.inputs, empty: !real.inputs && Boolean(check.emptyOk) };
}

function errorMessage(e) {
  try { return e && typeof e === 'object' && 'message' in e ? String(e.message) : String(e); }
  catch { return 'unprintable error'; }
}

/** @returns {Result} */
const failure = (name, message, ms = 0) => ({ name, out: [message], ms, inputs: 0, empty: false });
const threw = (file, e) => failure(file, `threw: ${errorMessage(e)}`);

/** @returns {Promise<Result>} */
async function runWorker({ dir, file, root }) {
  const check = (await import(pathToFileURL(join(dir, file)).href)).default;
  const name = check?.name || file;
  const out = contract(check);
  if (out.length) return { name, out, ms: 0, inputs: 0, empty: false };
  // Keep a pending check alive until its parent enforces the cutoff.
  parentPort.ref();
  parentPort.postMessage({ kind: 'loaded', name, limit: 3 * check.budgetMs });
  return runOne(root, dir, check);
}

/** @returns {Promise<Result>} */
async function withTimeout(dir, file, root) {
  let name = file;
  /** @type {Worker | undefined} */
  let worker;
  let timer;
  let plantDir;
  try {
    return await new Promise((resolve) => {
      const arm = (limit) => {
        clearTimeout(timer);
        const message = `stopped after ${limit} ms (three times its budget)`;
        timer = setTimeout(() => resolve(failure(name, message, limit)), limit);
      };
      arm(importLimit);
      worker = new Worker(new URL(import.meta.url), { workerData: { dir, file, root } });
      worker.on('message', (message) => {
        if (message.kind === 'loaded') {
          name = message.name;
          arm(message.limit);
        } else if (message.kind === 'plantDir') plantDir = message.path;
        else if (message.kind === 'result') resolve(message.result);
      });
      worker.once('error', (e) => resolve(threw(file, e)));
      worker.once('exit', (code) => {
        resolve(failure(name, `worker exited with code ${code} before reporting a result`));
      });
    });
  } finally {
    try { await worker?.terminate(); }
    finally {
      clearTimeout(timer);
      if (plantDir) rmSync(plantDir, { recursive: true, force: true });
    }
  }
}

async function main() {
  const root = process.env.AGILITY_ROOT || fileURLToPath(new URL('..', import.meta.url));
  const dir = join(root, 'scripts/checks');
  const want = process.argv.slice(2);
  const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.mjs')).sort() : [];
  const picked = want.length ? files.filter((f) => want.includes(f.replace(/\.mjs$/, ''))) : files;
  if (want.length && picked.length !== want.length) {
    console.error(`FAIL unknown check: ${want.filter((w) => !files.includes(w + '.mjs')).join(', ')}`);
    process.exit(1);
  }
  if (!picked.length) { console.error('FAIL no checks found: an empty corpus fails'); process.exit(1); }
  const results = [];
  for (const f of picked) results.push(await withTimeout(dir, f, root).catch((e) => threw(f, e)));
  let bad = 0;
  for (const r of results) {
    if (r.out.length) { bad++; for (const o of r.out) console.error(`FAIL ${r.name}: ${o}`); }
    else console.log(`ok   ${r.name} (${r.inputs} inputs${r.empty ? ', empty: allowed' : ''}, ${r.ms} ms)`);
  }
  console.log(bad ? `check: ${bad} of ${results.length} failed` : `check: all ${results.length} passed`);
  process.exitCode = bad ? 1 : 0;
}

if (isMainThread) await main();
else {
  const result = await runWorker(workerData).catch((e) => threw(workerData.file, e));
  parentPort.postMessage({ kind: 'result', result });
}
