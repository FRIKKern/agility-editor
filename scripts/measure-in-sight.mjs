// Never merged: a measurement for #1139. RESULT_ID: O1-AG-BAR-IN-SIGHT-01. It runs on GitHub's CI only, over copies.
// Run 51734958108 was red twice: LAT-1 (move 2 of the first drag, 4 frames late, 1 is allowed), and a text-owner case
// in an app that said "Opening…" for 30 s. Does the change do that, or main too?
//   node scripts/measure-in-sight.mjs feel 1   one share: the LAT-1 proof and 51 typed letters, each version in turn
//   node scripts/measure-in-sight.mjs open 1   one share: the red case, then only opening the app, four at a time
//   node scripts/measure-in-sight.mjs sum <f>  all shares together, from the jobs' logs or notices
// `main` is a130d1c7, `next` is #1139 at 04f50a41. The first round of each is not counted.
// THE LIMITS, written on 25 December before any round was run:
//   A drag or typing round is bad when a move or letter is drawn more than 1 frame late.
//   VOID    under 100 counted rounds in either version (feel); under 20 cases or 200 openings in either (open).
//   WORSE   `next` has more bad ones than twice `main` plus 2, or its mean delay is over 0.05 frames above main's, or
//           its median time to open is over 10 % above main's.
//   SAME    else. When neither has a bad one, it is only rare in both: that doesn't say why the red one was red.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { subscribe } from 'node:diagnostics_channel';
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { typing } from './measure-in-sight-typing.mjs';

const COPIES = { main: 'a130d1c783c53b8c0bf58938e485696c2692f8c9', next: '04f50a4167cf6002cdf349c21b4bd893c12892d4' };
const ARMS = Object.keys(COPIES), STOP = 11 * 60000, begun = performance.now();
const CASE = 'an answer is lost, the page was not stored, someone else saves, and the author writes on, app';
const time = () => performance.now() - begun;
const first = (error) => String(error?.message ?? error).split('\n')[0];

function copies() {
  assert.ok(process.env.GITHUB_ACTIONS, 'this runs on GitHub only');
  execFileSync('git', ['fetch', '--quiet', '--depth', '1', 'origin', ...Object.values(COPIES)], { stdio: 'inherit' });
  const root = mkdtempSync(join(tmpdir(), 'measure-in-sight-'));
  return Object.fromEntries(ARMS.map((arm) => {
    const dir = join(root, arm), tar = `${dir}.tar`;
    mkdirSync(dir);
    execFileSync('git', ['archive', '--format=tar', '-o', tar, COPIES[arm]]);
    execFileSync('tar', ['-xf', tar, '-C', dir]);
    symlinkSync(resolve('node_modules'), join(dir, 'node_modules'));
    return [arm, (file) => import(pathToFileURL(join(dir, file)).href)];
  }));
}

const blank = (share, arm, what) =>
  ({ share, arm, what, rounds: 0, bad: 0, frames: 0, moves: 0, worst: [], failed: 0 });
async function feel(share) {
  const from = copies(), rows = [];
  const kinds = { drag: async (arm, port) => {
    const { runM1FeelProof } = await from[arm]('judge/browser/m1-feel.mjs'), { trace } = await runM1FeelProof({ port });
    const late = trace.events.filter(({ type }) => type === 'pointer-move')
      .map(({ input_frame: input, present_frame: shown }) => shown - input - 1);
    assert.equal(late.length, 102);
    return late;
  }, typing: (arm, port) => typing(from[arm], port) };
  for (const what of Object.keys(kinds)) for (const arm of ARMS) rows.push(blank(share, arm, what));
  for (let round = 0, slowest = 0; time() + slowest < STOP; round++) {
    const start = time();
    for (const [i, arm] of (round + share) % 2 ? [...ARMS.entries()].reverse() : [...ARMS.entries()]) {
      for (const [k, what] of Object.keys(kinds).entries()) {
        const row = rows.find((each) => each.arm === arm && each.what === what);
        try {
          const late = await kinds[what](arm, 23500 + (round * 4 + i * 2 + k) % 1400);
          const over = late.flatMap((n, at) => n > 0 ? [[at, n]] : []);
          console.log(`ROUND ${round} ${what} ${arm} ${JSON.stringify(over)}`);
          if (!round) continue;
          const bad = over.filter(([, n]) => n > 1);
          row.rounds++;
          row.moves += late.length;
          row.frames += late.reduce((sum, n) => sum + n, 0);
          if (bad.length) { row.bad++; row.worst.push(bad); }
        } catch (error) {
          row.failed++;
          console.log(`FAILED ${round} ${what} ${arm} ${first(error)}`);
        }
      }
    }
    slowest = Math.max(slowest, time() - start);
  }
  for (const row of rows) console.log(`::notice title=${row.what} ${row.arm} ${share}::ROW ${JSON.stringify(row)}`);
}

// The files a page asked for, with their status. One that is still waited for is in no list, so it is found by what a
// page that did open had. Chrome keeps only 250 unless it is asked for more.
const FILES = `performance.getEntriesByType('resource').map((f) => [new URL(f.name).pathname, f.responseStatus])`;
const READY = `document.querySelector('#status')?.dataset.state === 'ready'`;
const MORE = { source: 'performance.setResourceTimingBufferSize(2000)' };
const AGAIN = `Promise.race([import('/app.js').then(() => 'loads now', (error) => error.message),
  new Promise((done) => setTimeout(done, 3000, 'no answer in 3 s'))])`;

async function open(share) {
  const from = copies(), ports = [], errors = [], whole = {};
  subscribe('http.client.request.error', ({ request, error }) => errors.push([error.code, request.path]));
  const { startTestChrome, freePort } = await from.main('scripts/lib/chrome.mjs'), over = [];
  const rows = ARMS.flatMap((arm) => ['case', 'opening'].map((what) => ({ ...blank(share, arm, what), ms: [] })));
  const kinds = { case: async (arm, port) => {
    const { author } = await from[arm]('test-support/text-owner-author.mjs');
    const { casesOf, titleOf } = await from[arm]('test-support/text-owner-cases.mjs');
    const each = casesOf({}).find((one) => titleOf(one) === CASE), a = await author(port, 'app', each.start);
    try { return (await each.run(a)).why; } finally { await a.close(); }
  }, opening: async (arm, port) => {
    const { appPage } = await from[arm]('test-support/text-owner-servers.mjs');
    const { sectionOf, blocks } = await from[arm]('test-support/text-owner-author.mjs');
    const { openTab } = await from[arm]('src/element/chrome-harness.mjs');
    const server = await appPage({ section: sectionOf(blocks()) });
    let tab;
    try {
      tab = await openTab(port);
      await tab.send('Page.addScriptToEvaluateOnNewDocument', MORE);
      await tab.send('Page.navigate', { url: server.url });
      for (const start = time(); time() - start < 30000; await sleep(25)) {
        if (!await tab.evaluate(READY).catch(() => 0)) continue;
        whole[arm] ??= (await tab.evaluate(FILES)).map(([file]) => file);
        return [];
      }
      const files = await tab.evaluate(FILES), names = files.map(([file]) => file);
      return [JSON.stringify({ says: await tab.evaluate(`document.querySelector('#status')?.textContent`),
        asked: names.length, off: files.filter(([, status]) => status !== 200),
        waits: whole[arm]?.filter((file) => !names.includes(file)).slice(0, 9), again: await tab.evaluate(AGAIN) })];
    } finally { await tab?.close(); await server.close(); }
  } };
  try {
    for (let i = 0; i < 4; i++) {
      ports.push(await freePort());
      await startTestChrome({ after: (end) => over.push(end), diagnostic: console.log }, ports[i]);
    }
    await Promise.all(ports.map(async (port, lane) => {
      for (let round = 0; time() < STOP; round++) {
        // Six rounds of the case in each of the four browsers, and then the opening alone.
        const what = round <= 6 ? 'case' : 'opening', order = (round + lane + share) % 2 ? ARMS : [...ARMS].reverse();
        for (const arm of order) {
          const row = rows.find((each) => each.arm === arm && each.what === what);
          const start = time(), seen = errors.length;
          let why;
          try { why = await kinds[what](arm, port); } catch (error) { why = [`stopped: ${first(error)}`]; }
          const ms = Math.round(time() - start);
          const broke = JSON.stringify(errors.slice(seen));
          if (why.length) console.log(`BAD ${what} ${arm} ${ms} ms`, why.join('; '), broke);
          if (!round) continue;
          row.rounds++;
          row.ms.push(ms);
          if (why.length) { row.bad++; row.worst.push(why.join('; ').slice(0, 300)); }
        }
      }
    }));
  } finally { for (const end of over.reverse()) await end(); }
  console.log(`ERRORS between the servers: ${JSON.stringify(errors.slice(0, 40))}`);
  for (const row of rows) console.log(`::notice title=${row.what} ${row.arm} ${share}::ROW ${JSON.stringify(row)}`);
}

export function sum(text) {
  const rows = [...text.matchAll(/ROW (\{.*\})/g)].map(([, json]) => JSON.parse(json)), said = [];
  for (const what of ['drag', 'typing', 'case', 'opening']) {
    const [main, next] = ARMS.map((arm) => {
      const own = rows.filter((row) => row.arm === arm && row.what === what);
      const add = (k) => own.reduce((n, row) => n + row[k], 0);
      const ms = own.flatMap((row) => row.ms ?? []).sort((a, b) => a - b);
      return { rounds: add('rounds'), bad: add('bad'), failed: add('failed'), mean: add('frames') / (add('moves') || 1),
        ms: ms[ms.length >> 1] ?? 0, worst: own.flatMap((row) => row.worst) };
    });
    const least = { case: 20, opening: 200 }[what] ?? 100;
    const verdict = main.rounds < least || next.rounds < least ? 'VOID' : next.bad > 2 * main.bad + 2
      || next.mean - main.mean > 0.05 || next.ms > 1.1 * main.ms ? 'WORSE' : 'SAME';
    said.push(`${what}: ${verdict}\n  main ${JSON.stringify(main)}\n  next ${JSON.stringify(next)}`);
  }
  return said.join('\n');
}

const [what, arg] = process.argv.slice(2);
if (what === 'feel' || what === 'open') { await (what === 'feel' ? feel : open)(Number(arg)); process.exit(); }
if (what === 'sum') console.log(sum(readFileSync(arg, 'utf8')));
