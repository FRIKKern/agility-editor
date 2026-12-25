// Never merged: a measurement for `first-move`. RESULT_ID: O1-AG-FIRST-MOVE-01. It runs on GitHub's CI, over copies.
// Run 51737378604: on main 7 of 124 drags had move 2 two frames late (LAT-1 allows 1). The claim: it was painted
// earlier than that. The editor drew it in a callback that comes after the judge's own, which had looked already.
//   node scripts/measure-first-move.mjs drag 1    one share: the LAT-1 proof, each version in turn
//   node scripts/measure-first-move.mjs sum <f>   all shares together, from the jobs' logs
// `main` is ac7d0fcf. `next` is main with the mend, and each move also carries what main's judge says of it.
// `slow` is `next` with an editor that draws every tenth move two frames late, and `work` is `next` with one that works
// 20, 40 or 60 ms in the callback that draws it. LAT-1 must be red for both. The first round of main and next is not
// counted, and `slow` and `work` run in that round only.
// THE LIMITS, written on 25 December before any round was run. A round is bad when a move is over 1 frame late.
//   VOID       under 200 counted rounds in main or next, a failed round, under 6 rounds of `slow` or of `work`, or
//              under 5 bad ones in main: 5 against 0 is the least that tells.
//   BLIND      a round of `slow` or `work` has no bad move, or LAT-1 isn't red: the new judge doesn't see what is late.
//              Don't merge.
//   NOT THIS   `next` has no round that only main's judge would call bad. The claim falls.
//   MENDED     one-sided Fisher under 0.05 that `next` has fewer bad rounds than main.
//   NOT TOLD   else.
// HOW MANY: at 7 in 124, 200 rounds give main about 11, and then `next` may have 3 at most. If the mend only halves it,
// it takes about 630 rounds of each to see it 8 times in 10.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const MAIN = 'ac7d0fcf0538f89d738a4df7c668302fb4c70112', NEXT = '00312e1871e88428843d0055a8e1e19d5a3450f2';
const COPIES = { main: MAIN, next: NEXT, slow: NEXT, work: NEXT }, STOP = 11 * 60000;
const ARMS = ['main', 'next'], LATE = ['slow', 'work'];
const begun = performance.now(), time = () => performance.now() - begun;

/** Changes one place in a file of a copy. */
function change(file, from, to) {
  const text = readFileSync(file, 'utf8');
  assert.equal(text.split(from).length, 2, `${from} is once in ${file}`);
  writeFileSync(file, text.replace(from, () => to));
}

function copies() {
  assert.ok(process.env.GITHUB_ACTIONS, 'this runs on GitHub only');
  execFileSync('git', ['fetch', '--quiet', '--depth', '1', 'origin', MAIN, NEXT], { stdio: 'inherit' });
  const root = mkdtempSync(join(tmpdir(), 'measure-first-move-'));
  return Object.fromEntries(Object.entries(COPIES).map(([arm, sha]) => {
    const dir = join(root, arm), tar = `${dir}.tar`;
    mkdirSync(dir);
    execFileSync('git', ['archive', '--format=tar', '-o', tar, sha]);
    execFileSync('tar', ['-xf', tar, '-C', dir]);
    symlinkSync(resolve('node_modules'), join(dir, 'node_modules'));
    if (arm !== 'main') {
      // It answers in the same callback as main's, so main's number is that frame's.
      change(join(dir, 'judge/browser/frame-ruler.mjs'), 'present_frame: Math.min(',
        'main_frame: frame, present_frame: Math.min(');
    }
    if (LATE.includes(arm)) {
      const tenth = arm === 'slow' ? 'raf(() => raf(() => raf(run)))' : `raf(() => {
        const until = performance.now() + 20 * (1 + globalThis.moves / 10 % 3);
        while (performance.now() < until);
        run();
      })`;
      change(join(dir, 'src/canvas/once-a-frame.js'), 'if (!asked) run();', `if (asked) return;
      const raf = (/** @type {() => void} */ then) => view.requestAnimationFrame(then);
      if ((globalThis.moves = (globalThis.moves ?? 0) + 1) % 10) run(); else ${tenth};`);
    }
    return [arm, pathToFileURL(join(dir, 'judge/browser/m1-feel.mjs')).href];
  }));
}

const blank = (share, arm) =>
  ({ share, arm, rounds: 0, bad: 0, red: 0, before: 0, marked: 0, frames: 0, worst: [], failed: 0 });

async function drag(share) {
  const from = copies(), rows = [...ARMS, ...LATE].map((arm) => blank(share, arm));
  let port = 23500;
  for (let round = 0, slowest = 0; time() + slowest < STOP; round++) {
    const start = time(), order = (round + share) % 2 ? ARMS : [...ARMS].reverse();
    for (const arm of round ? order : [...order, ...LATE]) {
      const row = rows.find((each) => each.arm === arm);
      try {
        const { runM1FeelProof } = await import(from[arm]);
        const { trace, verdicts } = await runM1FeelProof({ port: port++ });
        const moves = trace.events.filter(({ type }) => type === 'pointer-move');
        assert.equal(moves.length, 102);
        // [move, frames late, frames late by main's judge]
        const late = moves.map((m) => [m.present_frame, m.main_frame ?? m.present_frame]
          .map((frame) => frame - m.input_frame - 1)).map((counts, at) => [at, ...counts]);
        console.log(`ROUND ${round} ${arm} ${JSON.stringify(late.filter(([, n, main]) => n || main))}`);
        if (!round && ARMS.includes(arm)) continue;
        const bad = late.filter(([, n]) => n > 1);
        row.rounds++;
        row.bad += Number(bad.length > 0);
        row.red += Number(verdicts.find(({ id }) => id === 'LAT-1').status !== 'pass');
        row.before += Number(late.some(([, , main]) => main > 1));
        row.marked += late.filter(([, n, main]) => main > n).length;
        row.frames += late.reduce((sum, [, n]) => sum + n, 0);
        if (bad.length && ARMS.includes(arm)) row.worst.push(bad);
      } catch (error) {
        row.failed++;
        console.log(`FAILED ${round} ${arm} ${String(error?.message ?? error).split('\n')[0]}`);
      }
    }
    if (round) slowest = Math.max(slowest, time() - start);
  }
  for (const row of rows) console.log(`::notice title=drag ${row.arm} ${share}::ROW ${JSON.stringify(row)}`);
}

/** The chance that `b` of `m` or fewer are bad when both have the same share of bad ones, `a` of `n` in the other. */
export function fisher(a, n, b, m) {
  const logs = [0];
  for (let i = 1; i <= n + m; i++) logs.push(logs[i - 1] + Math.log(i));
  const choose = (all, some) => logs[all] - logs[some] - logs[all - some];
  let chance = 0;
  for (let k = Math.max(0, a + b - n); k <= b; k++) {
    chance += Math.exp(choose(m, k) + choose(n, a + b - k) - choose(n + m, a + b));
  }
  return chance;
}

export function sum(text) {
  // The runner may print a notice twice.
  const said = new Set([...text.matchAll(/ROW (\{.*\})/g)].map(([, json]) => json));
  const rows = [...said].map((json) => JSON.parse(json));
  const [main, next, slow, work] = [...ARMS, ...LATE].map((arm) => {
    const own = rows.filter((row) => row.arm === arm), add = (k) => own.reduce((n, row) => n + row[k], 0);
    return { ...Object.fromEntries(['rounds', 'bad', 'red', 'before', 'marked', 'frames', 'failed']
      .map((k) => [k, add(k)])),
      worst: own.flatMap((row) => row.worst) };
  });
  const chance = fisher(main.bad, main.rounds, next.bad, next.rounds);
  const verdict = [slow, work].some(({ bad, red, rounds }) => bad < rounds || red < rounds) ? 'BLIND'
    : main.rounds < 200 || next.rounds < 200 || slow.rounds < 6 || work.rounds < 6
      || main.failed + next.failed + slow.failed + work.failed || main.bad < 5 ? 'VOID'
      : next.before === next.bad ? 'NOT THIS' : chance < 0.05 ? 'MENDED' : 'NOT TOLD';
  return [`${verdict}, chance ${chance.toFixed(4)}`, ...Object.entries({ main, next, slow, work })
    .map(([arm, row]) => `  ${arm} ${JSON.stringify(row)}`)].join('\n');
}

const [what, arg] = process.argv.slice(2);
if (what === 'drag') { await drag(Number(arg)); process.exit(); }
if (what === 'sum') console.log(sum(readFileSync(arg, 'utf8')));
