// Never merged: a measurement. RESULT_ID: O1-AG-FIRST-MOVE-01. It runs on GitHub's CI only, over copies.
// LAT-1 is red now and then on main: move 2 of a drag is counted 2 frames late. The claim: one of the two is the
// judge's own, and the change in judge/browser/frame-ruler.mjs takes it away.
//   node scripts/measure-first-move.mjs drag 1    one share of eight: the LAT-1 proof, each version in turn
//   node scripts/measure-first-move.mjs sum <f>   all shares together, from the jobs' logs
// `main` and `again` are the same main, both with one line more, that notes each frame's number, and one field more in
// each move's answer. `next` is main with the change and the same two; each of its moves also carries the frame that
// main's judge would have said on that same page (`before`). `slow` is `next` with an editor that draws every tenth
// move two frames late, `work` is `next` with one that works 20, 40 or 60 ms in the callback that draws it.
// All six orders of the three take turns. The first round isn't counted; `slow` and `work` run in that one only.
//
// THE LIMITS, written on 25 December 2026 before any round was run. A round is red when LAT-1 fails in it. "More" and
// "fewer" are one-sided Fisher tests against main and again together. The first line that fits is the answer:
//   VOID     a share is missing or there twice, a round failed, under 120 counted rounds in main, again or next, under
//            8 of `slow` or `work`, or main and again differ (two-sided, under 0.05): rounds can't be compared then.
//   WORSE    a round of `slow` or `work` isn't red: the new judge lets a late editor through. Or next has more red
//            rounds (under 0.025). Or next has more rounds that main's judge would call red (under 0.025): then the new
//            judge's own work makes the page late, as run 51745744935 hinted (11 of 253 against 0 of 253).
//   VOID     main and again have under 5 red rounds together: there was nothing to mend that day.
//   MENDED   next has fewer red rounds (under 0.05).
//   SAME     else. Not merged: it isn't shown to help.
// Only MENDED lets the change in, and only after a look at the lines on next's drags: the new judge no longer counts a
// slot lost after the paint. One run gives one answer; a second run after VOID is a new measurement, not added.
//
// HOW MANY: a share takes about 20 rounds of each in 11 minutes, so eight give about 160 of next and 320 of main and
// again. At 1 red in 13 main has about 25, and under 5 comes less than once in 1000. If the change takes nearly all of
// them (1 in 100 left) it is seen 94 times in 100; if it only halves them, 42 in 100. At 4 in 306 it is VOID 59 times
// in 100. At 1 in 204, as main had on the evening of 25 December (run 51831944456), it is VOID 98 times in 100. This
// takes rounds as independent, but red ones gather on a few machines.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const MAIN = '067d76e2b132c53dd71bd33b6149b1d7b371e9b7', NEXT = 'ab6d34516aeb1e056efead222203b41341ab9e1a';
const COPIES = { main: MAIN, again: MAIN, next: NEXT, slow: NEXT, work: NEXT };
const ARMS = ['main', 'again', 'next'], LATE = ['slow', 'work'], SHARES = 8, STOP = 11 * 60000;
const ORDERS = [[0, 1, 2], [2, 1, 0], [1, 2, 0], [0, 2, 1], [2, 0, 1], [1, 0, 2]];
const COUNTS = ['rounds', 'red', 'before', 'marked', 'skipFirst', 'skipLast', 'failed'];
const begun = performance.now(), time = () => performance.now() - begun;

/** Changes one place in a file of a copy. */
function change(file, from, to) {
  const text = readFileSync(file, 'utf8');
  assert.equal(text.split(from).length, 2, `${from} is once in ${file}`);
  writeFileSync(file, text.replace(from, () => to));
}

/** The changes each copy gets. All keep the numbers of the last frames, so a late move tells where a slot was lost. */
export function prepare(dir, arm) {
  const old = COPIES[arm] === MAIN;
  const ruler = join(dir, 'judge/browser', old ? 'm1-feel.mjs' : 'frame-ruler.mjs');
  change(ruler, 'last = stamp;', 'last = stamp; (globalThis.m1Frames ??= []).push(frame);');
  change(ruler, 'present_frame: ', `seen: globalThis.m1Frames.slice(-8), ${old ? '' : 'main_frame: frame, '}`
    + 'present_frame: ');
  if (!LATE.includes(arm)) return;
  const tenth = arm === 'slow' ? 'raf(() => raf(() => raf(run)))' : `raf(() => {
    const until = performance.now() + 20 * (1 + globalThis.moves / 10 % 3);
    while (performance.now() < until);
    run();
  })`;
  change(join(dir, 'src/canvas/once-a-frame.js'), 'if (!asked) run();', `if (asked) return;
  const raf = (/** @type {() => void} */ then) => view.requestAnimationFrame(then);
  if ((globalThis.moves = (globalThis.moves ?? 0) + 1) % 10) run(); else ${tenth};`);
}

async function copies() {
  assert.ok(process.env.GITHUB_ACTIONS, 'this runs on GitHub only');
  execFileSync('git', ['fetch', '--quiet', '--depth', '1', 'origin', MAIN, NEXT], { stdio: 'inherit' });
  const root = mkdtempSync(join(tmpdir(), 'measure-first-move-')), made = {};
  for (const [arm, sha] of Object.entries(COPIES)) {
    const dir = join(root, arm), tar = `${dir}.tar`, load = (file) => import(pathToFileURL(join(dir, file)).href);
    mkdirSync(dir);
    execFileSync('git', ['archive', '--format=tar', '-o', tar, sha]);
    execFileSync('tar', ['-xf', tar, '-C', dir]);
    symlinkSync(resolve('node_modules'), join(dir, 'node_modules'));
    prepare(dir, arm);
    made[arm] = { ...await load('judge/browser/m1-feel.mjs'), ...await load('judge/lib/feel-laws.mjs') };
  }
  return made;
}

/** What one round says. `late`: [move, frames late, by main's judge, the frames seen after its input].
 * @param {any} trace @param {(events: any[]) => boolean} red whether LAT-1 fails on these events */
export function readRound(trace, red) {
  const moves = trace.events.filter(({ type }) => type === 'pointer-move');
  assert.equal(moves.length, 102);
  const late = moves.map((m, at) => {
    const from = m.input_frame, before = (m.main_frame ?? m.present_frame) - from - 1;
    return [at, m.present_frame - from - 1, before, m.seen.map((n) => n - from).filter((n) => n > 0)];
  }).filter(([, now, before]) => now || before);
  const worst = late.filter(([, , before]) => before > 1);
  return { late, red: red(trace.events),
    before: red(trace.events.map((e) => e.main_frame ? { ...e, present_frame: e.main_frame } : e)),
    marked: late.filter(([, now, before]) => before > now).length,
    // Of the moves that main's judge says are over 1 late: a slot lost before the frame they were drawn in, or after.
    skipFirst: worst.filter(([, , , seen]) => seen[0] > 1).length,
    skipLast: worst.filter(([, , , seen]) => seen.some((n, i) => i && n - seen[i - 1] > 1)).length };
}

/** The slots lost on the way to a late move: before its paint, after it, or `unknown` when the ruler couldn't tell.
 * @param {[number, number, number, number[]]} move as in `late` */
export function lostSlots([, now, before, seen]) {
  const all = before + 1 - seen.length;
  if (before > now) return { before: all - (before - now - 1), after: before - now - 1, unknown: 0 };
  const unknown = seen.length > 1 ? seen[seen.length - 1] - seen[seen.length - 2] - 1 : 0;
  return { before: all - unknown, after: 0, unknown };
}

async function drag(share) {
  const from = await copies(), job = `${process.env.GITHUB_RUN_ID}.${process.env.GITHUB_RUN_ATTEMPT}`;
  const rows = Object.keys(COPIES).map((arm) =>
    ({ share, arm, job, ...Object.fromEntries(COUNTS.map((k) => [k, 0])), worst: [] }));
  let port = 23500;
  for (let round = 0, slowest = 0; time() + slowest < STOP; round++) {
    const start = time(), order = ORDERS[(round + share) % 6].map((i) => ARMS[i]);
    for (const arm of round ? order : [...order, ...LATE]) {
      const row = rows.find((each) => each.arm === arm);
      try {
        const { runM1FeelProof, verifyFeelLaws, loadFeelLaws } = from[arm], laws = loadFeelLaws();
        const bundle = await runM1FeelProof({ port: port++ });
        const { late, ...said } = readRound(bundle.trace, (events) =>
          verifyFeelLaws({ ...bundle, trace: { ...bundle.trace, events } }, laws)
            .find(({ id }) => id === 'LAT-1').status !== 'pass');
        console.log(`ROUND ${round} ${arm} ${JSON.stringify(late)}`);
        if (!round && ARMS.includes(arm)) continue;
        row.rounds++;
        for (const [k, n] of Object.entries(said)) row[k] += Number(n);
        if (said.before && ARMS.includes(arm)) row.worst.push({ red: said.red, late });
      } catch (error) {
        row.failed++;
        console.log(`FAILED ${round} ${arm} ${String(error?.message ?? error).split('\n')[0]}`);
      }
    }
    if (round) slowest = Math.max(slowest, time() - start);
  }
  for (const row of rows) console.log(`::notice title=drag ${row.arm} ${share}::ROW ${JSON.stringify(row)}`);
}

/** The chance of `few` or fewer of `m` when both have the same share of red ones, `many` of `n` in the other. */
export function fisher(few, m, many, n) {
  const logs = [0];
  for (let i = 1; i <= n + m; i++) logs.push(logs[i - 1] + Math.log(i));
  const choose = (all, some) => logs[all] - logs[some] - logs[all - some];
  let chance = 0;
  for (let k = Math.max(0, few + many - n); k <= few; k++) {
    chance += Math.exp(choose(m, k) + choose(n, few + many - k) - choose(n + m, few + many));
  }
  return chance;
}

/** Each late move in the drags of next that main's judge calls red, and where it lost its slots. */
const drags = (worst) => worst.flatMap(({ share, red, late }) => late.map((move) => {
  const [at, now, before] = move, name = `gesture ${Math.floor(at / 51) + 1}, move ${at % 51 + 1}`;
  return `  next, share ${share}, ${red ? 'red' : 'mended'} drag, ${name}: ${before} late by main's judge, ${now} now. `
    + `Slots lost, by its paint: ${JSON.stringify(lostSlots(move))}`;
}));

export function sum(text) {
  // The runner may print a notice twice. Another run of the same share has another `job`, so that is two rows.
  const said = [...new Set([...text.matchAll(/ROW (\{.*\})/g)].map(([, json]) => json))].map((j) => JSON.parse(j));
  const all = Object.fromEntries(Object.keys(COPIES).map((arm) => {
    const own = said.filter((row) => row.arm === arm);
    return [arm, { rows: own.length, shares: new Set(own.map(({ share }) => share)).size,
      ...Object.fromEntries(COUNTS.map((k) => [k, own.reduce((n, row) => n + row[k], 0)])),
      worst: own.flatMap(({ share, worst }) => worst.map((drag) => ({ share, ...drag }))) }];
  }));
  const { main, again, next, slow, work } = all, rounds = main.rounds + again.rounds, red = main.red + again.red;
  const [low, high] = [main, again].sort((a, b) => a.red / a.rounds - b.red / b.rounds);
  const chance = { apart: 2 * fisher(low.red, low.rounds, high.red, high.rounds),
    fewer: fisher(next.red, next.rounds, red, rounds), more: fisher(red, rounds, next.red, next.rounds),
    before: fisher(red, rounds, next.before, next.rounds) };
  const none = Object.values(all).some((arm) => arm.shares < SHARES || arm.rows > arm.shares || arm.failed)
    || [main, again, next].some((arm) => arm.rounds < 120) || slow.rounds < 8 || work.rounds < 8;
  const verdict = none || chance.apart < 0.05 ? 'VOID'
    : slow.red < slow.rounds || work.red < work.rounds || chance.more < 0.025 || chance.before < 0.025 ? 'WORSE'
      : red < 5 ? 'VOID' : chance.fewer < 0.05 ? 'MENDED' : 'SAME';
  return [`${verdict} ${JSON.stringify(chance)}`, ...Object.entries(all)
    .map(([arm, row]) => `  ${arm} ${JSON.stringify(row)}`), ...drags(next.worst)].join('\n');
}

const [what, arg] = process.argv.slice(2);
if (what === 'drag') { await drag(Number(arg)); process.exit(); }
if (what === 'sum') console.log(sum(readFileSync(arg, 'utf8')));
