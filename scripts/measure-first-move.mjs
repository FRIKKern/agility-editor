// Never merged: a measurement for `first-move`. RESULT_ID: O1-AG-FIRST-MOVE-01. It runs on GitHub's CI, over copies.
// Run 51737378604: on main 7 of 124 drags had move 2 two frames late (LAT-1 allows 1). The claim: it was painted one
// frame earlier than that. The editor drew it in a callback that comes after the judge's own, which had looked already.
//   node scripts/measure-first-move.mjs drag 1    one share: the LAT-1 proof, each version in turn
//   node scripts/measure-first-move.mjs sum <f>   all shares together, from the jobs' logs
// `main` is db7fc94a. `next` is main with the mend, and a mark on moves that weren't there when the old judge looked.
// `slow` is `next` with an editor that draws every tenth move two frames late: LAT-1 must be red. The first round of
// each is not counted, and `slow` runs in that round only.
// THE LIMITS, written on 25 December before any round was run. A round is bad when a move is over 1 frame late.
//   VOID       under 200 counted rounds in main or next, a failed round, under 6 rounds of `slow`, or under 5 bad ones
//              in main: 5 against 0 is the least that tells.
//   BLIND      a round of `slow` has no bad move: the new judge doesn't see what is late. Don't merge.
//   NOT THIS   `next` has no round that only the old judge would call bad: a marked move, 1 frame late. It falls.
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

const MAIN = 'db7fc94a1f80fb35f2a87ce1346474226b9bd4d6', NEXT = '98af3ab2529ae93a0c0870140f50c8b2f6ce610e';
const COPIES = { main: MAIN, next: NEXT, slow: NEXT }, ARMS = ['main', 'next'], STOP = 11 * 60000;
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
      const ruler = join(dir, 'judge/browser/frame-ruler.mjs');
      change(ruler, 'after.port2.postMessage(frame);',
        '{ next.unseen = !shown(next.expected); after.port2.postMessage(frame); }');
      change(ruler, 'present_frame: frame }', 'present_frame: frame, unseen: next.unseen }');
    }
    if (arm === 'slow') {
      change(join(dir, 'src/canvas/once-a-frame.js'), 'if (!asked) run();', `if (asked) return;
      const raf = (/** @type {() => void} */ then) => view.requestAnimationFrame(then);
      if ((globalThis.moves = (globalThis.moves ?? 0) + 1) % 10) run(); else raf(() => raf(() => raf(run)));`);
    }
    return [arm, pathToFileURL(join(dir, 'judge/browser/m1-feel.mjs')).href];
  }));
}

const blank = (share, arm) =>
  ({ share, arm, rounds: 0, bad: 0, before: 0, marked: 0, frames: 0, worst: [], failed: 0 });

async function drag(share) {
  const from = copies(), rows = [...ARMS, 'slow'].map((arm) => blank(share, arm));
  let port = 23500;
  for (let round = 0, slowest = 0; time() + slowest < STOP; round++) {
    const start = time(), order = (round + share) % 2 ? ARMS : [...ARMS].reverse();
    for (const arm of round ? order : [...order, 'slow']) {
      const row = rows.find((each) => each.arm === arm);
      try {
        const { runM1FeelProof } = await import(from[arm]);
        const { trace } = await runM1FeelProof({ port: port++ });
        const moves = trace.events.filter(({ type }) => type === 'pointer-move');
        assert.equal(moves.length, 102);
        // [move, frames late, and 1 when the old judge had looked before it was drawn: it said one frame more at least]
        const late = moves.map((m, at) => [at, m.present_frame - m.input_frame - 1, Number(m.unseen ?? 0)]);
        console.log(`ROUND ${round} ${arm} ${JSON.stringify(late.filter(([, n, unseen]) => n || unseen))}`);
        if (!round && arm !== 'slow') continue;
        const bad = late.filter(([, n]) => n > 1);
        row.rounds++;
        row.bad += Number(bad.length > 0);
        row.before += Number(late.some(([, n, unseen]) => n + unseen > 1));
        row.marked += late.filter(([, , unseen]) => unseen).length;
        row.frames += late.reduce((sum, [, n]) => sum + n, 0);
        if (bad.length && arm !== 'slow') row.worst.push(bad);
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
  const [main, next, slow] = [...ARMS, 'slow'].map((arm) => {
    const own = rows.filter((row) => row.arm === arm), add = (k) => own.reduce((n, row) => n + row[k], 0);
    return { ...Object.fromEntries(['rounds', 'bad', 'before', 'marked', 'frames', 'failed'].map((k) => [k, add(k)])),
      worst: own.flatMap((row) => row.worst) };
  });
  const chance = fisher(main.bad, main.rounds, next.bad, next.rounds);
  const verdict = slow.bad < slow.rounds ? 'BLIND'
    : main.rounds < 200 || next.rounds < 200 || slow.rounds < 6 || main.failed + next.failed + slow.failed
      || main.bad < 5 ? 'VOID'
      : next.before === next.bad ? 'NOT THIS' : chance < 0.05 ? 'MENDED' : 'NOT TOLD';
  return [`${verdict}, chance ${chance.toFixed(4)}`, ...Object.entries({ main, next, slow })
    .map(([arm, row]) => `  ${arm} ${JSON.stringify(row)}`)].join('\n');
}

const [what, arg] = process.argv.slice(2);
if (what === 'drag') { await drag(Number(arg)); process.exit(); }
if (what === 'sum') console.log(sum(readFileSync(arg, 'utf8')));
