// The test files, dealt into parts that take about equally long by the times in scripts/ci-times.json. Node's own
// --test-shard deals them by name: one part took twice as long as another, and which one changed with every new file.
//   node scripts/ci-tests.mjs 3/10          runs part 3 of 10, and says at the end how long its files took
//   node scripts/ci-tests.mjs files <file>… runs these
//   node scripts/ci-tests.mjs times <log>…  writes ci-times.json anew from the logs of runs (gh run view <id> --log)
// Every file that `node --test` would run is in exactly one part (test/ci-tests.test.mjs), and a part fails when a file
// it was given did not run. One without a time is dealt as a short one, so a new test needs nothing written here.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import {
  existsSync, globSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const TIMES = fileURLToPath(new URL('./ci-times.json', import.meta.url));
const REPORTER = fileURLToPath(new URL('./lib/file-times.mjs', import.meta.url));
// Seconds: a file nobody timed, the start of each file, and the shortest time worth a line in the list.
const SHORT = 0.5, START = 0.4, WORTH = 4;
// Node runs one file fewer at once than the machine has cores: 4 on GitHub's.
const AT_ONCE = 3;
// Counts the frames of a drag (LAT-1). It runs first and by itself: another Chrome beside it takes frames too, and the
// editor would get the blame.
const ALONE = ['judge/browser/m1-feel.test.mjs'];
// Files that mostly wait for a clock: their own work is under half of their time, and they have no browser and start
// no other program (#1417 measured it). In a lane they keep a core from the others that they don't use, so they go one
// at a time beside them. A file that isn't on the list only takes a lane, as before.
export const WAITS = new Set(JSON.parse(readFileSync(new URL('./ci-waits.json', import.meta.url), 'utf8')));

// The names `node --test` looks for when it is given none.
const NAMES = ['*.test', '*-test', '*_test', 'test-*', 'test', 'test/**/*']
  .map((name) => `**/${name}.{js,cjs,mjs,ts,cts,mts}`);
export const testFiles = (root = process.cwd()) => globSync(NAMES, { cwd: root,
  exclude: (/** @type {any} */ name) => name === 'node_modules' }).sort();

/** The files that come first by themselves, those that share the lanes, and those that wait beside them. When there is
 * nothing to be beside, they take the lanes. @param {string[]} files */
function sides(files) {
  const alone = files.filter((file) => ALONE.includes(file)), some = files.filter((file) => !ALONE.includes(file));
  const lanes = some.filter((file) => !WAITS.has(file)), beside = some.filter((file) => WAITS.has(file));
  return lanes.length ? { alone, lanes, beside } : { alone, lanes: beside, beside: [] };
}

/** How long a part takes: Node sorts its files by name, and each starts when one before it ends. ALONE comes before.
 * @param {string[]} part @param {Record<string, number>} times */
export function wall(part, times) {
  const time = (/** @type {string} */ file) => (times[file] ?? SHORT) + START;
  const sum = (/** @type {string[]} */ some) => some.reduce((all, file) => all + time(file), 0);
  const { alone, lanes: shared, beside } = sides(part), before = sum(alone), lanes = Array(AT_ONCE).fill(before);
  for (const file of shared.sort()) lanes[lanes.indexOf(Math.min(...lanes))] += time(file);
  return Math.max(...lanes, before + sum(beside));
}

/** Deals the longest file first, each to the part that then ends soonest.
 * @param {string[]} files @param {Record<string, number>} times @param {number} count @returns {string[][]} */
export function deal(files, times, count) {
  const time = (/** @type {string} */ file) => times[file] ?? SHORT;
  const parts = Array.from({ length: count }, () => ({ files: /** @type {string[]} */ ([]), sum: 0 }));
  for (const file of [...files].sort((a, b) => time(b) - time(a) || (a < b ? -1 : 1))) {
    const ends = parts.map((part) => wall([...part.files, file], times));
    const best = parts.reduce((a, _, b) => (ends[b] - ends[a] || parts[b].sum - parts[a].sum) < 0 ? b : a, 0);
    parts[best].files.push(file);
    parts[best].sum += time(file) + START;
  }
  return parts.map((part) => part.files.sort());
}

export const readTimes = () => JSON.parse(readFileSync(TIMES, 'utf8'));

/** The middle one of each file's times in the logs. @param {string[]} logs */
export function timesFrom(logs) {
  /** @type {Record<string, number[]>} */
  const seen = {};
  for (const log of logs) {
    for (const [, seconds, file] of log.matchAll(/# file time ([\d.]+) s (\S+)$/gm)) (seen[file] ??= []).push(+seconds);
  }
  const middle = Object.entries(seen).map(([file, all]) => [file, all.sort((a, b) => a - b)[all.length >> 1]]);
  return Object.fromEntries(middle.filter(([, seconds]) => +seconds >= WORTH).sort());
}

/** Runs these files, those of ALONE first and one at a time. The rest run also when one of them is red.
 * @param {string[]} files @param {string} [root] @returns {Promise<number>} the exit code */
export async function runFiles(files, root = process.cwd()) {
  // With no files Node would look for all of them.
  if (!files.length) throw new Error('no test files to run');
  const { alone, lanes, beside } = sides(files), codes = [];
  for (const file of alone) codes.push(await runTogether([file], root));
  const shared = lanes.length ? runTogether(lanes, root) : Promise.resolve(0);
  codes.push(...await Promise.all([shared, beside.length ? runTogether(beside, root, shared) : 0]));
  return codes.find(Boolean) ?? 0;
}

/** Runs these files with Node's own report, and then says how long each took. A file that did not run makes it fail.
 * @param {string[]} files @param {string} root @param {Promise<number>} [others] given when these go one at a time
 * beside others: what they say is held until the others have ended, so that no line is cut in two, and then comes as it
 * is said @returns {Promise<number>} the exit code */
async function runTogether(files, root, others) {
  const own = mkdtempSync(join(tmpdir(), 'ci-tests-')), report = join(own, 'files');
  try {
    // Node reads each name as a pattern, in which [id] is one letter, and says nothing when it finds no such file.
    // `[[]` is a plain [ there. A { can't be written so; ? is any one letter.
    const names = files.map((file) => file.replace(/[[*?(]/g, '[$&]').replaceAll('{', '?'));
    const reports = ['tap', 'stdout', REPORTER, report].map((value, i) =>
      `--test-reporter${i % 2 ? '-destination' : ''}=${value}`);
    const child = spawn(process.execPath,
      ['--test', ...others ? ['--test-concurrency=1'] : [], ...reports, ...names],
      { cwd: root, stdio: ['inherit', others ? 'pipe' : 'inherit', 'inherit'],
        // Chrome keeps the editor's files from one page to the next in a test (scripts/dev.mjs).
        env: { ...process.env, AGILITY_KEEP_FILES: '1' } });
    /** @type {Buffer[]} */ const held = [];
    let say = (/** @type {Buffer} */ some) => void held.push(some);
    child.stdout?.on('data', (some) => say(some));
    const free = others?.then(() => { say = (some) => void process.stdout.write(some); held.forEach(say); });
    const [[status]] = await Promise.all([once(child, 'close'), free]);
    /** @type {Record<string, number>} */
    const ran = {};
    for (const line of existsSync(report) ? readFileSync(report, 'utf8').split('\n').filter(Boolean) : []) {
      const [file, seconds] = JSON.parse(line), name = relative(realpathSync(root), file);
      ran[name] = Math.max(ran[name] ?? 0, seconds);
    }
    for (const [file, seconds] of Object.entries(ran)) console.log(`# file time ${seconds.toFixed(1)} s ${file}`);
    const missing = files.filter((file) => !(file in ran));
    if (!missing.length) return status ?? 1;
    console.error(`${missing.length} of ${files.length} test files did not run: ${missing.join(', ')}`);
    return 1;
  } finally { rmSync(own, { recursive: true, force: true }); }
}

/** Runs these files with the editor's own files put together for the pages they open (scripts/lib/one-file.mjs). When
 * that can't be done the pages get the files as they are, which is slower, and one-file.test.mjs is red.
 * @param {string[]} files @returns {Promise<number>} the exit code */
async function runHere(files) {
  const own = mkdtempSync(join(tmpdir(), 'ci-page-')), page = join(own, 'page.json');
  delete process.env.AGILITY_ONE_FILE;
  try {
    if (existsSync('scripts/dev.mjs')) try {
      await (await import('./lib/one-file.mjs')).writeOneFile(process.cwd(), page);
      process.env.AGILITY_ONE_FILE = page;
    } catch (error) { console.error("the editor's files could not be put together:", error); }
    return await runFiles(files);
  } finally { rmSync(own, { recursive: true, force: true }); }
}

if (process.argv[1]?.endsWith('ci-tests.mjs')) {
  const [what, ...rest] = process.argv.slice(2);
  if (what === 'times') {
    const times = timesFrom(rest.map((log) => readFileSync(log, 'utf8')));
    if (!Object.keys(times).length) throw new Error('no file times in these logs');
    writeFileSync(TIMES, `${JSON.stringify(times, null, 1)}\n`);
  } else if (what === 'files') process.exitCode = await runHere(rest);
  else {
    const [, part, count] = what?.match(/^(\d+)\/(\d+)$/)?.map(Number) ?? [];
    if (!(part >= 1 && part <= count)) throw new Error('say which part, as in 3/10');
    process.exitCode = await runHere(deal(testFiles(), readTimes(), count)[part - 1]);
  }
}
