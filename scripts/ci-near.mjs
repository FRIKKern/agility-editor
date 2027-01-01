// The tests near a change, for a draft: early news, not a full run. A file is one step from another when it names it,
// in an import or in any other string that is a file's path. Changed tests and the tests of changed checks come first,
// then the nearest tests until the time is used. What is left out is printed, and runs when the draft is marked ready.
// Where that can't be told, the draft runs everything (`everything` below says when).
import { readFileSync } from 'node:fs';
import { posix } from 'node:path';
import { deal, readTimes, testFiles } from './ci-tests.mjs';
import { files } from './lib/files.mjs';

// Seconds of test time, and the most in one job: some two and a half minutes with the start of its machine, as three
// files run at once. So six jobs at most. They are short because a full run has a job in every place and ends with the
// last of them: one draft job of seven minutes before it, in any place, made it almost twice as long.
const BUDGET = 2400, JOB = 400;
const CODE = /\.(m?js|cjs|html|css|json)$/;
// Files no test need name.
const PROSE = /\.(md|txt|svg|png|woff2)$|(^|\/)(LICENSE|NOTICE|\.gitignore)$/;
// What every test stands on: the packages and the workflows. How the tests are chosen, dealt and run (scripts/ci-*) has
// tests of its own, which are near it, and every full run goes through it.
const UNDER_ALL = /(^|\/)package(-lock)?\.json$|^\.github\//;
// It runs the parts of a full run, and a draft's tests too. So a change to it asks for no part.
const RUNNER = 'scripts/ci-tests.mjs';
// A name that can go into a command, and that the search below can read.
const PLAIN = /^[\w@./-]+$/;

/** Who names each file. @param {string[]} changed @param {string[]} all @param {(file: string) => string} read
 * @returns {Map<string, string[]>} */
function namers(changed, all, read) {
  const there = new Set([...all, ...changed]), namedBy = new Map();
  for (const file of all) {
    if (!CODE.test(file)) continue;
    for (const [, , said] of read(file).matchAll(/(['"`])([\w@./-]+\.\w+)\1/g)) {
      // A change that removes a file is still named by the tests that used it.
      const beside = posix.join(posix.dirname(file), said), fromRoot = posix.join('.', said.replace(/^\/+/, ''));
      for (const target of new Set([beside, fromRoot])) {
        if (there.has(target)) namedBy.set(target, [...namedBy.get(target) ?? [], file]);
      }
    }
  }
  return namedBy;
}

/** How many steps each file is from the nearest of these.
 * @param {string[]} from @param {Map<string, string[]>} namedBy */
function steps(from, namedBy) {
  const far = new Map(from.map((file) => [file, 0]));
  // The list grows while it is walked, nearest first.
  for (const [file, step] of far) for (const by of namedBy.get(file) ?? []) if (!far.has(by)) far.set(by, step + 1);
  return far;
}

/** The tests a draft runs, how many it leaves out, and the jobs of the list it needs; or why it runs everything.
 * @param {string[]} changed @param {{ all: string[], tests: string[], times: Record<string, number>,
 *   read: (file: string) => string, jobs: { name: string, run: string }[], budget?: number }} tree
 * @returns {{ chosen?: string[], out?: number, own?: string[], everything?: string }} */
export function near(changed, { all, tests, times, read, jobs, budget = BUDGET }) {
  const odd = changed.find((file) => !PLAIN.test(file)), under = changed.find((file) => UNDER_ALL.test(file));
  if (!changed.length) return { everything: 'no changed file was given' };
  if (odd) return { everything: `the name ${JSON.stringify(odd)} can't be looked for` };
  if (under) return { everything: `${under} is under every test` };
  const namedBy = namers(changed, all, read), time = (/** @type {string} */ file) => times[file] ?? 1;
  // A job of the list that runs a file of its own is run when that file is changed, and when it is all that a change
  // reaches.
  const isTest = new Set(tests), own = new Set(), far = steps(changed, namedBy);
  for (const file of changed) {
    const reached = [...steps([file], namedBy).keys()], tested = reached.some((name) => isTest.has(name));
    const names = tested ? [file] : reached;
    const mine = jobs.filter(({ run }) => run.split(' ').some((word) => word !== RUNNER && names.includes(word)));
    const checked = /^scripts\/checks\/[^/]*\.mjs$/.test(file) && all.includes(file);
    // The runner loads checks by name. Reserve time for its tests and the tests of the check itself.
    if (checked) {
      for (const name of reached) far.set(name, 0);
      for (const name of steps(['scripts/check.mjs'], namedBy).keys()) far.set(name, 0);
    }
    if (!tested && !mine.length && !checked && !PROSE.test(file)) return { everything: `no test reaches ${file}` };
    for (const { name } of mine) own.add(name);
  }
  const found = tests.filter((file) => far.has(file)).sort((a, b) => far.get(a) - far.get(b) || time(a) - time(b));
  if (!found.every((file) => PLAIN.test(file))) return { everything: 'the name of a test can\'t go into a command' };
  let left = budget - found.filter((file) => far.get(file) === 0).reduce((sum, file) => sum + time(file), 0);
  if (left < 0) return { everything: 'the required tests take longer than a draft may' };
  const chosen = found.filter((file) => {
    if (far.get(file) === 0) return true;
    if (time(file) > left) return false;
    left -= time(file);
    return true;
  });
  return { chosen, out: found.length - chosen.length, own: [...own] };
}

/** What a draft runs: its tests in parts and the names of the jobs of the list it needs, or null for everything.
 * @param {string[]} changed @param {{ name: string, run: string }[]} jobs
 * @returns {{ parts: string[][], own: string[] } | null} */
export function nearParts(changed, jobs) {
  const root = process.cwd(), times = readTimes(), tests = testFiles(root);
  const found = near(changed, { all: files(root), tests, times, jobs, read: (file) => readFileSync(file, 'utf8') });
  if (found.everything !== undefined) {
    console.error(`A draft, and everything runs: ${found.everything}.`);
    return null;
  }
  const { chosen, out, own } = found;
  console.error(`A draft: ${chosen.length} of ${tests.length} test files run, the nearest to the change. ${out} more `
    + 'that reach it, and the other jobs, run when it is marked ready.');
  const sum = chosen.reduce((all, file) => all + (times[file] ?? 1), 0);
  return { parts: deal(chosen, times, Math.ceil(Math.round(sum) / JOB)).filter((part) => part.length), own };
}
