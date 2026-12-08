// Runs every check in scripts/checks/<name>.mjs in its own process, one at a time, and reports every failure.
// A check's default export is { name, budgetMs, plantExpect, emptyOk?, run(root) -> { inputs, failures[] } }.
// Each check also runs against its plant (scripts/checks/<name>/plant/, or the tree its plant/make.mjs writes). The
// run fails when a plant passes, reads nothing, or fails for a reason other than the ones plantExpect names; when a
// check has no plant; when a check reads nothing (an empty input), unless it declares emptyOk with a reason; and
// when a check runs past its budget. Checks have a separate import cutoff and are stopped at three times the
// check's budget once loaded. No browser, no network.
//   node scripts/check.mjs            every check
//   node scripts/check.mjs <name>...  only these
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readdirSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { setImmediate } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = process.env.AGILITY_ROOT || fileURLToPath(new URL('..', import.meta.url));
const dir = join(root, 'scripts/checks');
const configuredLimit = Number(process.env.AGILITY_IMPORT_LIMIT_MS);
const importLimit = Number.isFinite(configuredLimit) && configuredLimit > 0 ? configuredLimit : 30000;

async function plantRoot(dir, name) {
  const p = join(dir, name, 'plant');
  if (!existsSync(p)) return null;
  const make = join(p, 'make.mjs');
  if (!existsSync(make)) return p;
  const tmp = join(tmpdir(), `plant-${name}-${randomUUID()}`);
  // Register the path before creating it so the parent can clean up after an interrupted setup.
  await new Promise((resolve, reject) => {
    process.send({ kind: 'plantDir', path: tmp }, (err) => err ? reject(err) : resolve(undefined));
  });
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
/**
 * @typedef {{ kind: 'loaded', name: string, limit: number }
 *   | { kind: 'plantDir', path: string }
 *   | { kind: 'result', result: Result }} ChildMessage
 */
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
async function runChild(file) {
  const check = (await import(pathToFileURL(join(dir, file)).href)).default;
  const name = check?.name || file;
  const out = contract(check);
  if (out.length) return { name, out, ms: 0, inputs: 0, empty: false };
  // Keep a pending check alive until its parent enforces the cutoff.
  process.channel.ref();
  process.send({ kind: 'loaded', name, limit: 3 * check.budgetMs });
  return runOne(root, dir, check);
}

/** @param {import('node:child_process').ChildProcess} child */
function killGroup(child) {
  if (!child.pid) return;
  if (process.platform === 'win32') child.kill('SIGKILL');
  else try { process.kill(-child.pid, 'SIGKILL'); } catch { /* The process group may already be gone. */ }
}

/**
 * @typedef {{ child?: import('node:child_process').ChildProcess, closed?: Promise<Result>, plantDir?: string,
 *   timer?: ReturnType<typeof setTimeout>, stopped?: boolean }} ActiveCheck
 */
/** @type {ActiveCheck | undefined} */
let activeCheck;
let cancelling = false;
const signalStatus = { SIGINT: 130, SIGTERM: 143, SIGHUP: 129 };

/** @param {ActiveCheck} check */
function stopCheck(check) {
  if (check.stopped) return;
  check.stopped = true;
  clearTimeout(check.timer);
  if (check.child) killGroup(check.child);
}

async function cancel(signal) {
  if (cancelling) return;
  cancelling = true;
  try {
    const check = activeCheck;
    if (check) {
      stopCheck(check);
      await check.closed;
    }
  } catch (e) {
    console.error(`FAIL cancelling checks: ${errorMessage(e)}`);
  } finally {
    process.exit(signalStatus[signal]);
  }
}

/** @returns {Promise<Result>} */
function withTimeout(file) {
  let name = file;
  let loaded = false;
  /** @type {ActiveCheck} */
  const check = {};
  /** @type {Promise<Result>} */
  const closed = new Promise((resolve) => {
    /** @type {Result | undefined} */
    let result;
    const finish = (value) => {
      result ??= value;
      stopCheck(check);
    };
    const arm = (limit) => {
      clearTimeout(check.timer);
      const reason = loaded ? '(three times its budget)' : 'while loading';
      check.timer = setTimeout(() => finish(failure(name, `stopped after ${limit} ms ${reason}`, limit)), limit);
    };
    arm(importLimit);
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), '--check-child', file], {
      detached: true, stdio: ['ignore', 'inherit', 'inherit', 'ipc'], env: { ...process.env, AGILITY_ROOT: root },
    });
    check.child = child;
    child.on('message', (/** @type {ChildMessage} */ message) => {
      if (message.kind === 'loaded' && !check.stopped) {
        name = message.name;
        loaded = true;
        arm(message.limit);
      } else if (message.kind === 'plantDir') check.plantDir = message.path;
      else if (message.kind === 'result') finish(message.result);
    });
    child.once('error', (e) => finish(threw(file, e)));
    child.once('exit', () => stopCheck(check));
    child.once('close', (code, signal) => {
      const status = signal ? `signal ${signal}` : `code ${code}`;
      resolve(result ?? failure(name, `check process exited with ${status} before reporting a result`));
    });
  });
  // Keep accepting plant registrations through IPC shutdown and share the cleanup with cancellation.
  check.closed = closed.finally(() => {
    clearTimeout(check.timer);
    activeCheck = undefined;
    if (check.plantDir) rmSync(check.plantDir, { recursive: true, force: true });
  });
  activeCheck = check;
  return check.closed;
}

async function waitForSignalPoll() {
  // The first immediate can run in the same turn as child completion. The second crosses a poll phase.
  await setImmediate();
  await setImmediate();
}

async function main() {
  const want = process.argv.slice(2);
  const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.mjs')).sort() : [];
  const picked = want.length ? files.filter((f) => want.includes(f.replace(/\.mjs$/, ''))) : files;
  if (want.length && picked.length !== want.length) {
    console.error(`FAIL unknown check: ${want.filter((w) => !files.includes(w + '.mjs')).join(', ')}`);
    process.exit(1);
  }
  if (!picked.length) { console.error('FAIL no checks found: an empty corpus fails'); process.exit(1); }
  const results = [];
  for (const f of picked) {
    results.push(await withTimeout(f).catch((e) => threw(f, e)));
    await waitForSignalPoll();
    if (cancelling) return;
  }
  let bad = 0;
  for (const r of results) {
    if (r.out.length) { bad++; for (const o of r.out) console.error(`FAIL ${r.name}: ${o}`); }
    else console.log(`ok   ${r.name} (${r.inputs} inputs${r.empty ? ', empty: allowed' : ''}, ${r.ms} ms)`);
  }
  console.log(bad ? `check: ${bad} of ${results.length} failed` : `check: all ${results.length} passed`);
  process.exitCode = bad ? 1 : 0;
}

const [mode, file] = process.argv.slice(2);
if (mode === '--check-child' && process.send) {
  const result = await runChild(file).catch((e) => threw(file, e));
  process.send({ kind: 'result', result }, () => process.exit(0));
} else {
  const signals = Object.keys(signalStatus);
  for (const signal of signals) process.on(signal, cancel);
  try { await main(); }
  finally {
    await waitForSignalPoll();
    if (!cancelling) {
      for (const signal of signals) process.off(signal, cancel);
    }
  }
}
