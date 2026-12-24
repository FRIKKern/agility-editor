// RESULT_ID: O1-AG-UNDO-ON-TOP-01. A measurement, never merged. It runs on GitHub's CI only, over copies.
//   node scripts/measure-undo.mjs scroll 1       one share of five: how fast the page draws while it scrolls
//   node scripts/measure-undo.mjs see forced     p-see after a clean check, 390 px. Or `see wheel`
//   node scripts/measure-undo.mjs sum <file>...  on any machine, no browser: all shares together, the verdict first. A
//                                                file is a job's log, or a job's notices as GitHub's API gives them
// `scroll`: each round has a page of its own, whose panel has grown as it grows for an author. The wheel then scrolls
// it up evenly while the panel gives back its room, on a CPU six times slower. 375 px wide, and 1024 px with a message
// that has no room in the row; there the panel need not have grown. The phone goes first, and wide has the time that is
// left: nothing in wide can take the phone's answer or make its job red. Five arms, 8 rounds each in a share and 1 with
// Chrome's trace, in an order that turns:
//   without  the fifth train of words, without #1101        again    the same once more: their difference is noise
//   with     #1101 on it, without the mend                  mend     #1101 with the mend: what is to go in
//   no-rule  as `with`, without `:has([data-hang])` in writing-page.css: is that what makes the page restyle?
// `see`: once the result of a clean check is seen, the focus goes on to Publish request, and top-row.js can put the
// page back to where it last heard it was. Three arms, 20 rounds each: without, mend, and `along`, the mend with
// 57ff91b3. `forced` scrolls on in that very moment, `wheel` is an author who scrolls past the result.
// Every share prints one short line for each arm, as a notice too, and those are all that `sum` reads. A share judges
// nothing: it is red when it measured too little on the phone.
// THE LIMITS, set before the first run, the numbers in measure-undo-read.mjs (LIMITS). `base` is the middle of the two
// arms without #1101.
//   Void, each window: under 36 usable rounds of 40 in an arm, or none traced. The two arms without #1101 over 1 ms
//     apart. Without the mend `data-hang` changed less than once a round: nothing was tested.
//   Void, phone only: #1101 without the mend is less than 4 ms slower than base.
//   Red, each window: the mend's median frame over 1 ms above base, `data-hang` changed at all in the mend's arm, or
//     the label jumped more often a round than in either arm without #1101.
//   Red, phone: over 0.3 per cent of the mend's frames took more than 50 ms, or a round had over 1 big restyle.
//   Red, wide: the same two, counted from what the arms without #1101 have at 1024 px: over 0.3 points more frames, or
//     over 1 big restyle more than their highest round.
//   A red window stops the mend. A void wide one doesn't: it is told as "not measured at 1024 px", never as a pass.
//   p-see, void: under 18 usable rounds of 20 in an arm, or the focus went on in under half of the rounds of `mend` or
//     `along`. Forced, also when the moment was met in under 10.
//   p-see, "cause shown and mended": forced only. In at least 6 rounds of `mend` the page is put back, and in at least
//     6 more than without #1101 p-see is lost, and with 57ff91b3 neither happens once. 1 to 5 rounds may be chance.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ARMS, PLAIN, rowOf, tooFew, TRACED, WINDOWS } from './measure-undo-read.mjs';
import { judgeSee, SEE, SEEN, seeOf } from './measure-undo-see.mjs';
import { rowsIn, summary } from './measure-undo-sum.mjs';

/** The fifth train of words, and #1101 with the mend on it. */
export const BEFORE = '7a58ddd033a82ccae1c3115b2b85ab4b9aeb95c6', AFTER = '1f79b6f5d24d3b5dcc17ea21ac5925d3fab2d20f';
/** After STOP no round begins. A wide one that hangs has LAST more, and the cleaning up as much, all in ms: the job has
 * 15 minutes. */
const STOP = 11 * 60000, LAST = 60000, begun = performance.now();
const HANG = 'src/chrome/said-hang.js', ROW = 'src/chrome/top-row.js', STYLE = 'src/chrome/writing-page.css';
/** @typedef {[string, string, string]} Change a file, what stands there, and what is put there */
/** @type {Change[]} */ const NO_MEND = [
  [HANG, `new win.MutationObserver((all) => {
    if (all.some(({ type, target, attributeName, oldValue }) => type !== 'attributes'
      || /** @type {Element} */ (target).getAttribute(attributeName ?? '') !== oldValue)) look();
  });`, 'new win.MutationObserver(look);'],
  [HANG, `'data-said', 'data-kind'] });`, `'data-said'] });`],
];
/** What an arm's copy of AFTER has changed. @type {Record<string, Change[]>} */
export const CHANGES = {
  with: NO_MEND,
  mend: [],
  'no-rule': [...NO_MEND, [STYLE, '&[data-under] .top:not(:has([data-hang])) {', '&[data-under] .top {']],
  along: [
    [ROW, `const RESULT = 'Show result';\n`, `const RESULT = 'Show result';\nlet along = false;\n`],
    [ROW, 'if (target === had) return;', 'if (target === had || along) return;'],
    [ROW, `    to.focus({ preventScroll: true });\n    brought =`,
      `    along = true;\n    try { to.focus({ preventScroll: true }); } finally { along = false; }\n    brought =`],
  ],
};

/** @param {string} code @param {Change} change */
export function change(code, [file, was, now]) {
  assert.equal(code.split(was).length, 2, `${file} has one place for: ${was.trim()}`);
  return code.replace(was, () => now);
}

/** @param {string} root @param {string[]} arms */
async function servers(root, arms) {
  execFileSync('git', ['fetch', '--quiet', '--depth', '1', 'origin', BEFORE, AFTER], { stdio: 'inherit' });
  /** @type {Record<string, { url: string, close: () => Promise<any> }>} */ const all = {};
  for (const arm of arms) {
    const dir = join(root, arm), tar = `${dir}.tar`;
    mkdirSync(dir);
    execFileSync('git', ['archive', '--format=tar', '-o', tar, arm in CHANGES ? AFTER : BEFORE]);
    execFileSync('tar', ['-xf', tar, '-C', dir]);
    symlinkSync(resolve('node_modules'), join(dir, 'node_modules'));
    for (const one of CHANGES[arm] ?? []) {
      writeFileSync(join(dir, one[0]), change(readFileSync(join(dir, one[0]), 'utf8'), one));
    }
    const { startDevServer } = await import(pathToFileURL(join(dir, 'scripts/dev.mjs')).href);
    all[arm] = await startDevServer(0);
  }
  return all;
}

const turned = (/** @type {string[]} */ arms, /** @type {number} */ by) =>
  [...arms.slice(by % arms.length), ...arms.slice(0, by % arms.length)];
/** @param {string} title @param {object} row */
const tell = (title, row) => {
  const line = `ROW ${JSON.stringify(row)}`;
  console.log(`::notice title=${title}::${line.replaceAll('%', '%25')}`);
  return line;
};

/** Runs what may not cost the phone its answer: what goes wrong is told and no more, and it is waited for no longer
 * than `most` ms. @param {string} name @param {() => any} run @param {number} most
 * @returns {Promise<string>} what went wrong */
export async function apart(name, run, most) {
  /** @type {NodeJS.Timeout | undefined} */ let timer;
  const late = new Promise((done) => { timer = setTimeout(() => done('it took too long'), most); });
  const ran = (async () => { await run(); return ''; })().catch((error) => String(error?.message ?? error));
  const why = await Promise.race([ran, late]);
  clearTimeout(timer);
  if (why) console.log(`${name} ENDED: ${why.split('\n')[0]}`);
  return why;
}

/** @param {string} what @param {string} which */
async function main(what, which) {
  assert.ok(process.env.GITHUB_ACTIONS, 'this runs on GitHub only');
  const { startChrome, stopOwnedChrome } = await import('./lib/chrome.mjs');
  const { freePort } = await import('../test-support/chrome-env.mjs');
  const { putProduct, scrollRound, seeRound, tracing } = await import('./measure-undo-round.mjs');
  const arms = what === 'see' ? SEE : ARMS, root = mkdtempSync(join(tmpdir(), 'measure-undo-'));
  const all = await servers(root, arms), port = await freePort(), pid = await startChrome(port);
  /** @type {any[]} */ const rounds = [];
  /** @type {Awaited<ReturnType<typeof tracing>> | undefined} */ let trace;
  /** A round that fails is told, and counts as one that can't be used. @param {object} row @param {() => any} run */
  const one = async (row, run) => {
    let got;
    if (performance.now() - begun > STOP) got = { failed: 'no time left' };
    else try { got = await run(); } catch (error) { got = { failed: String(error.message).split('\n')[0] }; }
    rounds.push({ ...row, ...got });
    console.log(`ROUND ${JSON.stringify(rounds.at(-1))}`);
  };
  /** @type {string[]} */ let lines, short;
  try {
    if (what === 'see') {
      for (const { url } of Object.values(all)) await putProduct(url);
      for (let round = 0; round < SEEN; round++) {
        for (const arm of turned(arms, round)) await one({ arm }, () => seeRound(port, all[arm].url, which));
      }
      const rows = arms.map((arm) => seeOf(which, arm, rounds));
      lines = [...rows.map((row) => tell(`p-see ${which} ${row.arm}`, row)), judgeSee(rows)];
      short = rows.filter((row) => row.rounds < SEEN * 0.9).map(({ arm }) => arm);
    } else {
      trace = await tracing(port);
      const share = Number(which);
      /** @param {keyof typeof WINDOWS} window @param {string} arm @param {boolean} traced */
      const run = (window, arm, traced) => scrollRound(port, all[arm].url, window, arm in CHANGES,
        traced && trace ? trace : null);
      // Once each, not counted: the first page of a Chrome is slower.
      for (const arm of arms) {
        await run('phone', arm, false).catch((error) => console.log(`WARM ${arm}: ${error.message}`));
      }
      const measure = async (/** @type {keyof typeof WINDOWS} */ window) => {
        for (let round = 0; round < PLAIN + TRACED; round++) for (const arm of turned(arms, round + share)) {
          await one({ window, arm, traced: round >= PLAIN }, () => run(window, arm, round >= PLAIN));
        }
      };
      const told = (/** @type {string} */ window) => arms.map((arm) => rowOf(share, window, arm, rounds));
      const say = (/** @type {ReturnType<typeof rowOf>[]} */ rows) =>
        rows.map((row) => tell(`${row.window} ${row.arm} ${share}`, row));
      await measure('phone');
      const phone = told('phone');
      lines = say(phone);
      short = tooFew(phone);
      await apart('WIDE', () => measure('wide'), Math.max(0, STOP - (performance.now() - begun)) + LAST);
      lines.push(...say(told('wide')));
    }
  } finally {
    await apart('CLEANING UP', async () => {
      trace?.close();
      await stopOwnedChrome(port, pid);
      for (const { close } of Object.values(all)) await close();
      rmSync(root, { recursive: true, force: true });
    }, LAST);
  }
  for (const why of new Set(rounds.map(({ failed }) => failed).filter(Boolean))) console.log(`FAILED: ${why}`);
  console.log(lines.join('\n'));
  assert.deepEqual(short, [], 'these have too few usable rounds');
}

if (process.argv[1]?.endsWith('measure-undo.mjs')) {
  const [what, ...rest] = process.argv.slice(2);
  if (what === 'sum') console.log(summary(rowsIn(rest.map((file) => readFileSync(file, 'utf8')))));
  else {
    assert.match(process.argv.slice(2).join(' '), /^(scroll [1-5]|see (forced|wheel))$/, 'see the top of this file');
    await main(what, rest[0]);
    process.exit(); // a wide round that hung may still hold on
  }
}
