// RESULT_ID: O1-AG-UNDO-ON-TOP-01. A measurement, never merged. It runs on GitHub's CI only, over copies.
//   node scripts/measure-undo.mjs scroll 1       one share of five: how fast the page draws while it scrolls
//   node scripts/measure-undo.mjs see forced     p-see after a clean check, 390 px. Or `see wheel`
//   node scripts/measure-undo.mjs sum <file>...  on any machine, no browser: all shares together, the verdict first. A
//                                                file is a job's log, or a job's notices as GitHub's API gives them
// `scroll`: each round has a page of its own, whose panel has grown as it grows for an author. The wheel then scrolls
// it up evenly while the panel gives back its room, on a CPU six times slower. 375 px wide, and 1024 px with a message
// that has no room in the row. Five arms, 8 rounds each in a share and 1 with Chrome's trace, in an order that turns:
//   without  the fifth train of words, without #1101        again    the same once more: their difference is noise
//   with     #1101 on it, without the mend                  mend     #1101 with the mend: what is to go in
//   no-rule  as `with`, without `:has([data-hang])` in writing-page.css: is that what makes the page restyle?
// `see`: once the result of a clean check is seen, the focus goes on to Publish request, and top-row.js can put the
// page back to where it last heard it was. Three arms, 20 rounds each: without, mend, and `along`, the mend with
// 57ff91b3. `forced` scrolls on in that very moment, `wheel` is an author who scrolls past the result.
// Every share prints one short line for each arm, as a notice too, and those are all that `sum` reads. The limits are
// in measure-undo-read.mjs. A share judges nothing: it is red when it measured too little.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  ARMS, judge, judgeSee, PLAIN, rowOf, SEE, SEEN, seeOf, SHARES, TRACED, WINDOWS,
} from './measure-undo-read.mjs';

/** The fifth train of words, and #1101 with the mend on it. */
export const BEFORE = '7a58ddd033a82ccae1c3115b2b85ab4b9aeb95c6', AFTER = 'bea9f26e69341c8ba02e6ea2fa9092f5884971d7';
const STOP = 11 * 60000, begun = performance.now();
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
      const windows = /** @type {(keyof typeof WINDOWS)[]} */ (Object.keys(WINDOWS)), share = Number(which);
      /** @param {keyof typeof WINDOWS} window @param {string} arm @param {boolean} traced */
      const run = (window, arm, traced) => scrollRound(port, all[arm].url, window, arm in CHANGES,
        traced && trace ? trace : null);
      // Once each, not counted: the first page of a Chrome is slower.
      for (const arm of arms) {
        await run('phone', arm, false).catch((error) => console.log(`WARM ${arm}: ${error.message}`));
      }
      for (let round = 0; round < PLAIN + TRACED; round++) for (const window of windows) {
        for (const arm of turned(arms, round + share)) {
          await one({ window, arm, traced: round >= PLAIN }, () => run(window, arm, round >= PLAIN));
        }
      }
      const rows = windows.flatMap((window) => arms.map((arm) => rowOf(share, window, arm, rounds)));
      lines = rows.map((row) => tell(`${row.window} ${row.arm} ${share}`, row));
      short = rows.filter(({ gaps, big }) => gaps.length < PLAIN - 1 || !big.length)
        .map(({ window, arm }) => `${window} ${arm}`);
    }
  } finally {
    trace?.close();
    await stopOwnedChrome(port, pid);
    for (const { close } of Object.values(all)) await close();
    rmSync(root, { recursive: true, force: true });
  }
  for (const why of new Set(rounds.map(({ failed }) => failed).filter(Boolean))) console.log(`FAILED: ${why}`);
  console.log(lines.join('\n'));
  assert.deepEqual(short, [], 'these have too few usable rounds');
}

/** The rows in logs and in notices, each once, however often it was printed. @param {string[]} texts */
export function rowsIn(texts) {
  /** @type {Map<string, any>} */ const found = new Map();
  for (const text of texts) {
    let plain = text;
    if (text.trimStart().startsWith('[')) {
      plain = JSON.parse(text).map((/** @type {any} */ { message }) => message).join('\n');
    }
    for (const [, json] of plain.matchAll(/ROW (\{.*\})\s*$/gm)) {
      const row = JSON.parse(json.replaceAll('%25', '%'));
      found.set([row.share, row.window, row.how, row.arm].join(), row);
    }
  }
  return [...found.values()];
}

/** The verdicts first, then a line for each arm. @param {any[]} rows */
export function summary(rows) {
  const scroll = rows.filter((row) => row.window), see = rows.filter((row) => row.how);
  const told = Object.keys(WINDOWS).map((window) => judge(scroll, window));
  const ways = ['forced', 'wheel'].map((how) => see.filter((row) => row.how === how));
  const shares = new Set(scroll.map(({ share }) => share)).size;
  return [...told.map(({ verdict }) => verdict), ...ways.map((some, i) => (some.length ? judgeSee(some)
    : `p-see, ${['forced', 'wheel'][i]}: VOID, nothing was read`)), ...told.flatMap(({ table }) => table),
  `Read: ${shares} of ${SHARES} shares.`].join('\n');
}

if (process.argv[1]?.endsWith('measure-undo.mjs')) {
  const [what, ...rest] = process.argv.slice(2);
  if (what === 'sum') console.log(summary(rowsIn(rest.map((file) => readFileSync(file, 'utf8')))));
  else {
    assert.match(process.argv.slice(2).join(' '), /^(scroll [1-5]|see (forced|wheel))$/, 'see the top of this file');
    await main(what, rest[0]);
  }
}
