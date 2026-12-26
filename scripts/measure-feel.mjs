// RESULT_ID: O1-AG-FEEL-MEASURE-04. A measurement, never merged. It runs on GitHub's CI only, over copies.
// Full run 51916593328 was red on LAT-1 in judge/browser/m1-feel.test.mjs: one move of a drag was drawn 3 frames after
// its input, and its p99 may be 1. Is the change in #1221 slower, or does the main it stands on do the same now and then?
//   node scripts/measure-feel.mjs run 1        one share of four: the same drags, on copies of each version in turn
//   node scripts/measure-feel.mjs sum <file>   all shares together, from the jobs' notices
// Arms: `main` and `again` are the same code; `next` is #1221. The order turns each round.
// THE LIMITS, written on 26 December at 08:52, before any round was run. A round is bad when LAT-1 fails in it.
//   VOID    under 100 usable rounds in all, or under 30 in an arm.
//   WORSE   `next` has more bad rounds than twice the mean of the other two, plus 2; or its mean delay over all moves
//           is over 0.05 frames above theirs; or it has more failed rounds than twice theirs, plus 2.
//   SAME    else. If `main` or `again` has a bad round, main can fail too. If none has, SAME says only that a bad round
//           is rare in both, not why the red one was red.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const MAIN = '6f32220d9f964c777da0aa5b2c824a642f6b4c76';
const NEXT = 'fcf536fb0289ef4a0da06dc5de565224ea440b87';
const COPIES = { main: MAIN, again: MAIN, next: NEXT };
const ARMS = Object.keys(COPIES), STOP = 11 * 60000, begun = performance.now();

async function run(share) {
  assert.ok(process.env.GITHUB_ACTIONS, 'this runs on GitHub only');
  execFileSync('git', ['fetch', '--quiet', '--depth', '1', 'origin', MAIN, NEXT], { stdio: 'inherit' });
  const root = mkdtempSync(join(tmpdir(), 'measure-feel-')), proof = {}, rows = {};
  for (const arm of ARMS) {
    const dir = join(root, arm), tar = `${dir}.tar`;
    mkdirSync(dir);
    execFileSync('git', ['archive', '--format=tar', '-o', tar, COPIES[arm]]);
    execFileSync('tar', ['-xf', tar, '-C', dir]);
    symlinkSync(resolve('node_modules'), join(dir, 'node_modules'));
    proof[arm] = (await import(pathToFileURL(join(dir, 'judge/browser/m1-feel.mjs')).href)).runM1FeelProof;
    rows[arm] = { share, arm, rounds: 0, bad: 0, moves: 0, frames: 0, worst: [], failed: 0 };
  }
  for (let round = 0, slowest = 0; performance.now() - begun + slowest < STOP; round++) {
    for (let i = 0; i < ARMS.length; i++) {
      const arm = ARMS[(round + i + share) % ARMS.length], row = rows[arm], from = performance.now();
      try {
        const { trace, verdicts } = await proof[arm]({ port: 23500 + (round * 3 + i) % 1400 });
        const late = trace.events.flatMap((e, index) => e.type === 'pointer-move'
          ? [[index, e.present_frame - e.input_frame]] : []);
        assert.equal(late.length, 102);
        if (round) { // the first of each arm warms the machine up, and isn't counted
          const bad = verdicts.some(({ id, status }) => id === 'LAT-1' && status !== 'pass');
          row.rounds++;
          row.bad += Number(bad);
          row.moves += late.length;
          row.frames += late.reduce((sum, [, n]) => sum + n, 0);
          if (bad) row.worst.push(late.filter(([, n]) => n > 1));
        }
        console.log(`ROUND ${round} ${arm} ${JSON.stringify(late.filter(([, n]) => n > 0))}`);
      } catch (error) {
        row.failed++;
        console.log(`FAILED ${round} ${arm} ${String(error.message).split('\n')[0]}`);
      }
      slowest = Math.max(slowest, 3 * (performance.now() - from));
    }
  }
  for (const row of Object.values(rows)) console.log(`::notice title=feel ${row.arm} ${share}::ROW ${JSON.stringify(row)}`);
}

export function sum(text) {
  const rows = [...text.matchAll(/ROW (\{.*\})/g)].map(([, json]) => JSON.parse(json));
  const all = Object.fromEntries(ARMS.map((arm) => {
    const own = rows.filter((row) => row.arm === arm), add = (k) => own.reduce((n, row) => n + row[k], 0);
    return [arm, { shares: own.length, rounds: add('rounds'), bad: add('bad'), failed: add('failed'),
      mean: add('frames') / add('moves'), worst: own.flatMap((row) => row.worst) }];
  }));
  const { main, again, next } = all, rounds = main.rounds + again.rounds + next.rounds;
  const base = (main.mean + again.mean) / 2;
  const verdict = !(rounds >= 100) || Object.values(all).some((arm) => arm.rounds < 30) ? 'VOID'
    : next.bad > main.bad + again.bad + 2 || next.mean - base > 0.05
      || next.failed > main.failed + again.failed + 2 ? 'WORSE' : 'SAME';
  return `${verdict}\n${ARMS.map((arm) => `${arm}: ${JSON.stringify(all[arm])}`).join('\n')}`;
}

const [what, arg] = process.argv.slice(2);
if (what === 'run') { await run(Number(arg)); process.exit(); }
if (what === 'sum') console.log(sum(readFileSync(arg, 'utf8')));
