// Never merged: a measurement for `hold-blocks`. RESULT_ID: O1-AG-HOLD-BLOCKS-01. It runs on GitHub's CI, over copies.
// The claim: taking a block up lays the page out once and not three times, so the browser no longer skips a frame then.
//   node scripts/measure-hold-blocks.mjs drag 1    one share: the LAT-1 proof, each version in turn
//   node scripts/measure-hold-blocks.mjs sum <f>   all shares together, from the jobs' logs
// `main` is ac7d0fcf. `next` is main with the change. `slow` is `next` with 17 ms of waiting in the pick-up, one frame,
// and it runs in every fourth round. The first round of each job is not counted.
// WHAT IS READ in each drag, when its block is taken up: `ms`, from just before holdBlocks until that frame is drawn,
// so with the drawing it causes, and `lost`, how many frames the browser skipped before the next one. The judge itself
// is the same in all, and counts one frame too many (that is mended in `first-move`), so its own count is only shown.
// THE LIMITS, written on 25 December before any round was run. Rounds are compared in pairs, side by side.
//   VOID       under 200 counted rounds, under 40 of `slow`, a round that failed, or under 5 in main that lost a frame.
//   BLIND      `slow` isn't told from `next`, on both: longer (sign test under 0.01) and more lost (Fisher under 0.05).
//   WORSE      the pick-up is longer in `next` than in main, sign test under 0.01. It falls.
//   NOT TOLD   nor is it shorter, by the same test. It falls: the change has no other ground.
//   MENDED     shorter, fewer rounds that lost a frame (one-sided Fisher under 0.05), and at most 2 in 100 of them.
//   SHORTER    shorter, but not that: the change helps, and the pick-up still costs a frame at times, or it isn't told.
// HOW MANY: with 200 pairs the sign test sees it 97 times in 100 when `next` is the shorter in 65 of 100 pairs, and
// 2 in 3 times when it is in 60. If main loses a frame in 11 of 200, `next` may in 3.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const MAIN = 'ac7d0fcf0538f89d738a4df7c668302fb4c70112', NEXT = '35edb36a9c96c903ac78a30dbcc35400df7afb97';
const COPIES = { main: MAIN, next: NEXT, slow: NEXT }, STOP = 11 * 60000;
const begun = performance.now(), time = () => performance.now() - begun;

/** Changes one place in a text. */
function change(text, from, to) {
  assert.equal(text.split(from).length, 2, `${from} is there once`);
  return text.replace(from, () => to);
}

/** The judge's page also times the pick-up. In an event the frame is still to come, and in a callback it is this one:
 * a message sent from one of its callbacks comes when it is drawn. */
const PICKED = `window.picked = () => {
    const from = performance.now(), after = new MessageChannel(), send = () => after.port2.postMessage(0);
    after.port1.onmessage = () => {
      const ms = performance.now() - from, at = last;
      requestAnimationFrame((stamp) => { window.pick = { ms, lost: Math.round((stamp - at) / interval) - 1 }; });
    };
    if (window.event) requestAnimationFrame(send); else send();
  };
  mount.addEventListener('pointermove', (event) => {`;

/** The two files of a version that the measurement changes. @param {string} arm @param {(file: string) => string} read
 * @returns {Record<string, string>} */
export function changed(arm, read) {
  const feel = 'judge/browser/m1-feel.mjs', pointer = 'src/canvas/pointer.js', up = 'active.hold ??= holdBlocks(';
  const wait = 'for (const end = performance.now() + 17; performance.now() < end;);';
  return {
    [feel]: change(change(read(feel), 'mount.addEventListener(\'pointermove\', (event) => {', PICKED),
      'await mouse(\'mouseReleased\', 1, 0);', `if (move) events.at(-1).pick = await evaluate('window.pick');
    await mouse('mouseReleased', 1, 0);`),
    [pointer]: change(read(pointer), up,
      `if (!active.hold) { globalThis.picked?.(); ${arm === 'slow' ? wait : ''} }\n    ${up}`),
  };
}

function copies() {
  assert.ok(process.env.GITHUB_ACTIONS, 'this runs on GitHub only');
  execFileSync('git', ['fetch', '--quiet', '--depth', '1', 'origin', MAIN, NEXT], { stdio: 'inherit' });
  const root = mkdtempSync(join(tmpdir(), 'measure-hold-blocks-'));
  return Object.fromEntries(Object.entries(COPIES).map(([arm, sha]) => {
    const dir = join(root, arm), tar = `${dir}.tar`;
    mkdirSync(dir);
    execFileSync('git', ['archive', '--format=tar', '-o', tar, sha]);
    execFileSync('tar', ['-xf', tar, '-C', dir]);
    symlinkSync(resolve('node_modules'), join(dir, 'node_modules'));
    const files = changed(arm, (file) => readFileSync(join(dir, file), 'utf8'));
    for (const [file, text] of Object.entries(files)) writeFileSync(join(dir, file), text);
    return [arm, pathToFileURL(join(dir, 'judge/browser/m1-feel.mjs')).href];
  }));
}

/** @typedef {{ ms: number, lost: number, late: number }} Pick `late`: the most any move was, by the judge's count */

async function drag(share) {
  const from = copies(), row = { share, failed: 0, rounds: [] };
  let port = 23500;
  for (let round = 0, slowest = 0; time() + slowest < STOP; round++) {
    const start = time(), order = (round + share) % 2 ? ['main', 'next'] : ['next', 'main'];
    /** @type {Record<string, Pick>} */ const got = {};
    if (round % 4 === 0) order.splice(round % 8 ? 0 : 2, 0, 'slow');
    for (const arm of order) {
      try {
        const { runM1FeelProof } = await import(from[arm]);
        const { trace } = await runM1FeelProof({ port: port++ });
        const moves = trace.events.filter(({ type }) => type === 'pointer-move'), { pick } = moves[50];
        assert.equal(moves.length, 102);
        assert.ok(pick?.ms > 0 && pick.lost >= 0, 'the pick-up was timed');
        const late = Math.max(...moves.map((m) => m.present_frame - m.input_frame - 1));
        got[arm] = { ms: Math.round(pick.ms * 10) / 10, lost: pick.lost, late };
      } catch (error) {
        row.failed++;
        console.log(`FAILED ${round} ${arm} ${String(error?.message ?? error).split('\n')[0]}`);
      }
    }
    console.log(`ROUND ${round} ${JSON.stringify(got)}`);
    if (round && got.main && got.next) row.rounds.push(got);
    if (round) slowest = Math.max(slowest, time() - start);
  }
  console.log(`ROW ${JSON.stringify(row)}`);
}

const logs = [0];
const choose = (all, some) => {
  for (let i = logs.length; i <= all; i++) logs.push(logs[i - 1] + Math.log(i));
  return logs[all] - logs[some] - logs[all - some];
};

/** The chance that `b` of `m` or fewer are bad when both have the same share of bad ones, `a` of `n` in the other. */
export function fisher(a, n, b, m) {
  let chance = 0;
  for (let k = Math.max(0, a + b - n); k <= b; k++) {
    chance += Math.exp(choose(m, k) + choose(n, a + b - k) - choose(n + m, a + b));
  }
  return chance;
}

/** The chance of so many pairs where the first is the shorter, or more, when neither is. @param {number[][]} pairs */
export function sign(pairs) {
  const told = pairs.filter(([a, b]) => a !== b), wins = told.filter(([a, b]) => a < b).length;
  let chance = 0;
  for (let k = wins; k <= told.length; k++) chance += Math.exp(choose(told.length, k) - told.length * Math.LN2);
  return chance;
}

const middle = (/** @type {number[]} */ list) => [...list].sort((a, b) => a - b)[list.length >> 1];

export function sum(text) {
  // A log may be there twice.
  const said = new Set([...text.matchAll(/ROW (\{.*\})/g)].map(([, json]) => json));
  const rows = [...said].map((json) => JSON.parse(json)), failed = rows.reduce((n, row) => n + row.failed, 0);
  /** @type {Record<string, Pick>[]} */ const rounds = rows.flatMap((row) => row.rounds);
  const slowed = rounds.filter(({ slow }) => slow);
  const lost = (arm, list = rounds) => list.filter((round) => round[arm].lost > 0).length;
  const pairs = (a, b, list = rounds) => list.map((round) => [round[a].ms, round[b].ms]);
  const n = rounds.length, m = slowed.length, shorter = sign(pairs('next', 'main'));
  const longer = sign(pairs('main', 'next')), fewer = fisher(lost('main'), n, lost('next'), n);
  const seen = sign(pairs('next', 'slow', slowed)) < 0.01 && fisher(lost('slow', slowed), m, lost('next'), n) < 0.05;
  const verdict = n < 200 || m < 40 || failed || lost('main') < 5 ? 'VOID' : !seen ? 'BLIND'
    : longer < 0.01 ? 'WORSE' : shorter >= 0.01 ? 'NOT TOLD'
      : fewer < 0.05 && lost('next') <= n / 50 ? 'MENDED' : 'SHORTER';
  const less = middle(pairs('main', 'next').map(([a, b]) => a - b));
  const over = (arm, list) => list.filter((round) => round[arm].late > 1).length;
  return [`${verdict}, ${n} rounds, ${failed} failed: shorter ${shorter.toFixed(4)}, fewer lost ${fewer.toFixed(4)}, `
    + `${less?.toFixed(1)} ms less in the middle pair`, ...[['main', rounds], ['next', rounds], ['slow', slowed]]
    .map(([arm, list]) => `  ${arm} ${list.length} rounds, ${middle(list.map((r) => r[arm].ms))} ms in the middle, `
      + `${lost(arm, list)} lost a frame, ${over(arm, list)} over the judge's limit`)].join('\n');
}

const [what, arg] = process.argv.slice(2);
if (what === 'drag') { await drag(Number(arg)); process.exit(); }
if (what === 'sum') console.log(sum(readFileSync(arg, 'utf8')));
