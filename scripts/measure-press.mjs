// RESULT_ID: O1-AG-TUI-PRESS-01. A measurement, never merged. It runs on GitHub's CI only, over copies.
// scripts/dev-tui-fit.test.mjs is red now and then: a press on the Terminal width "100" lands on the field round it.
// Read in the code: where words hang under the top row, an open preview goes 20 px down to give them room, but first
// about 300 ms after the press that opened it. Does that make the miss, and does the change in top-row.js end it?
//   node scripts/measure-press.mjs run 1        one share of four: every version in turn, in one Chrome
//   node scripts/measure-press.mjs sum <file>   all shares together, from the jobs' notices
// Versions, none with #1177 in it:
//   before   main just before #1173 (ec706d51). It presses without waiting for the words about the picture.
//   after    #1173 (ce4a64bb). It waits for them, as the check does now.
//   main     83823674, the main the change stands on. It waits.
//   mended   the same, with only src/chrome/top-row.js from this checkout. It waits.
// A round opens the page, chooses the picture, opens Terminal and presses widths with the check's own `pick`.
//   plain    80, 100 and 120, one after the other, as the check does. Every sixth round at another window width.
//   aimed    only 100, begun so that it goes down about when the preview is expected to move. 1024 px.
// A MISS is a press that lands beside the button, or one after which the width doesn't come.
// A JUMP is a "100" button that goes 4 px or more in the page, over 100 ms after Terminal was pressed, at 1024 px.
// THE LIMITS, written on 25 December, before any round was run. The first round of each version isn't counted.
//   VOID      a version has under 100 rounds, or over a tenth of its rounds broke for another reason.
//   SHOWN     `main` has 3 misses or more. Else NOT SHOWN: after two such runs we stop and choose.
//   MENDED    `main` has 5 misses or more, and `mended` none. Any miss in `mended`: NOT MENDED. Else CAN'T TELL.
//   MOVES     `main` has a jump in half of its rounds at 1024 px or more, and `mended` in none. Else NOT SO.
//   #1173     plain rounds only. HELPED: `before` has 5 misses or more, and `after` at most half as many for each
//             round. NO HELP: `before` has 5 or more, and `after` more than half as many. Else CAN'T TELL.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const MAIN = '838236746d1980775bc4f5f744e85b84f0142ea8', PAGE = 'src/chrome/top-row.js';
const COPIES = { before: 'ec706d51cb933eac664d69101b6c1aa8442057e9', after: 'ce4a64bb55d17185b4d87ac07cf73d76529a3478',
  main: MAIN, mended: MAIN };
const ARMS = Object.keys(COPIES), STOP = 11 * 60000, begun = performance.now();
const OTHERS = [1440, 1280, 1240, 959, 375], NARROW = 1024, HOLD = 300;
const TERMINAL = '[data-slot=agility-surface-bar] ui-segmented-control-item[value=tui]';
const button = (cols) => `#tui-preview ui-segmented-control-item[value="${cols}"]`;

// Runs in the page: when Terminal was let go and "100" pressed, and each place in the page the button was drawn at.
function follow(selector) {
  const page = /** @type {any} */ (window), seen = { up: 0, down: 0, places: [] };
  page.measured = seen;
  addEventListener('pointerup', () => { seen.up ||= performance.now(); }, true);
  addEventListener('pointerdown', () => { if (seen.up) seen.down ||= performance.now(); }, true);
  const look = () => {
    const box = document.querySelector(selector)?.getBoundingClientRect();
    if (box?.height && seen.up) {
      const at = Math.round((box.top + scrollY + document.querySelector('#tui-preview').scrollTop) * 10) / 10;
      if (seen.places.at(-1)?.[1] !== at) seen.places.push([Math.round(performance.now() - seen.up), at]);
    }
    requestAnimationFrame(() => setTimeout(look)); // once the frame has its layout, as it is drawn
  };
  look();
}

export async function open(arm) {
  const dir = resolve('.measure-press', arm), load = (file) => import(pathToFileURL(join(dir, file)).href);
  mkdirSync(dir, { recursive: true });
  execFileSync('git', ['archive', '--format=tar', '-o', `${dir}.tar`, COPIES[arm]]);
  execFileSync('tar', ['-xf', `${dir}.tar`, '-C', dir]);
  execFileSync('cp', ['-al', resolve('node_modules'), join(dir, 'node_modules')]);
  if (arm === 'mended') {
    assert.notEqual(readFileSync(PAGE, 'utf8'), readFileSync(join(dir, PAGE), 'utf8'), 'the change is in the checkout');
    copyFileSync(PAGE, join(dir, PAGE));
  }
  const server = await (await load('scripts/dev.mjs')).startDevServer(0);
  const draft = new URL('/api/draft', server.url), start = await (await fetch(draft)).json();
  Object.assign(start.section.blocks[2], { alt: 'A triangle', src: 'https://images.example/shape.png' });
  assert.equal((await (await fetch(draft, { method: 'PUT', body: JSON.stringify(start) })).json()).rev, '2');
  const { tracedPress } = await load('test-support/press-trace.mjs');
  const imageSaid = arm === 'before' ? async () => {} : (await load('test-support/image-said.mjs')).imageSaid;
  return { url: new URL(server.url).href, close: server.close, tracedPress, imageSaid, row: { arm, rounds: 0,
    plain: 0, aimed: 0, plainMisses: 0, aimedMisses: 0, narrow: 0, jumps: 0, failed: 0, widths: {},
    jumped: [], missed: [] } };
}

async function round({ url, tracedPress, imageSaid }, tab, width, aim) {
  const { send, evaluate } = tab, { pick, trace } = tracedPress(tab);
  const until = async (what, expression) => {
    for (let frame = 0; frame < 180; frame++) {
      if (await evaluate(expression).catch(() => false)) return;
      await evaluate('new Promise((done) => requestAnimationFrame(() => done()))').catch(() => pause(16));
    }
    throw new Error(`waited for ${what}`);
  };
  const compared = `(() => { const line = document.querySelector('[data-slot=agility-surface-parity]');
    const state = line?.querySelector('[data-surface=tui]')?.dataset.parity;
    return !!state && state !== 'unchecked' && !line.hasAttribute('aria-busy'); })()`;
  await send('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url });
  await until('the page', `location.href === ${JSON.stringify(url)} && document.readyState === 'complete'
    && document.querySelector('bp-agility')?.readOnly === false`);
  await until('the comparison', compared);
  assert.equal(await evaluate(`document.querySelector('bp-agility').focusBlock('img')`), true);
  await imageSaid(tab);
  await evaluate(`(${follow})(${JSON.stringify(button(100))})`);
  await pick(TERMINAL);
  await until('the frame', `document.querySelector('#tui-preview pre')?.textContent.includes('[image:')`);
  let miss = '', begin = 0;
  if (aim !== undefined) {
    const { up, now } = await evaluate('({ up: measured.up, now: performance.now() })');
    await pause(Math.max(0, aim - (now - up)));
    begin = await evaluate('performance.now() - measured.up');
  }
  for (const cols of aim === undefined ? [80, 100, 120] : [100]) {
    try {
      await pick(button(cols));
    } catch (error) {
      if (!/the press (landed on|never reached)/.test(error.message)) throw error;
      miss = error.message;
    }
    if (!miss) {
      await until('the comparison', compared);
      await until('the width', `new Set(document.querySelector('#tui-preview pre').textContent.split('\\n')
        .map((line) => line.length)).values().next().value === ${cols}`).catch(() => { miss = `${cols} never came`; });
    }
    if (miss) break;
  }
  const said = miss && await trace();
  await until('half a second', `performance.now() - measured.up > ${HOLD + 200}`);
  const { up, down, places } = await evaluate('measured');
  const jump = places.find(([ms, at], i) => i && ms > 100 && Math.abs(at - places[i - 1][1]) >= 4);
  return { miss, said, jump, places, lead: down - up - begin };
}

async function run(share) {
  assert.ok(process.env.GITHUB_ACTIONS, 'this runs on GitHub only');
  execFileSync('git', ['fetch', '--quiet', '--depth', '1', 'origin', ...new Set(Object.values(COPIES))],
    { stdio: 'inherit' });
  const arms = {};
  for (const arm of ARMS) arms[arm] = await open(arm);
  const { freePort, startChrome, stopOwnedChrome } = await import('./lib/chrome.mjs');
  const { openTab } = await import('../src/element/chrome-harness.mjs');
  const port = await freePort(), pid = await startChrome(port), tab = await openTab(port);
  const leads = [];
  try {
    await tab.send('Emulation.setFocusEmulationEnabled', { enabled: true });
    for (let n = 0, slowest = 0; performance.now() - begun + slowest < STOP; n++) {
      const from = performance.now(), other = n % 6 === 5, aimed = n > 0 && !other && n % 2 === 0;
      const width = other ? OTHERS[(Math.floor(n / 6) + share) % OTHERS.length] : NARROW;
      // How long the last presses took from their beginning until they went down, in all versions together.
      const lead = leads.slice(-9).sort((a, b) => a - b)[Math.floor(Math.min(9, leads.length) / 2)] ?? 60;
      const aim = aimed ? HOLD - lead + [-2, 0, 2, 4, 6, 8, 10][(n / 2 + share) % 7 | 0] : undefined;
      for (let i = 0; i < ARMS.length; i++) {
        const { row, ...page } = arms[ARMS[(n + i + share) % ARMS.length]];
        try {
          const { miss, said, jump, places, lead: took } = await round(page, tab, width, aim);
          if (aimed) leads.push(took);
          if (n) { // the first round warms the machine up, and isn't counted
            const kind = aimed ? 'aimed' : 'plain';
            row.rounds++;
            row[kind]++;
            row.narrow += Number(width === NARROW);
            if (jump && width === NARROW) {
              row.jumps++;
              if (row.jumped.length < 5) row.jumped.push(places);
            }
            if (miss) {
              row[`${kind}Misses`]++;
              row.widths[width] = (row.widths[width] ?? 0) + 1;
              if (row.missed.length < 5) row.missed.push([kind, width, miss.slice(0, 160), places]);
              console.log(`MISS ${n} ${row.arm} ${kind} ${width} px: ${miss}\n${said}`);
            }
          }
          console.log(`ROUND ${n} ${row.arm} ${width} ${aimed ? 'aimed' : 'plain'} ${JSON.stringify(places)}`);
        } catch (error) {
          if (n) row.failed++;
          console.log(`FAILED ${n} ${row.arm} ${width} ${String(error.message).split('\n')[0]}`);
        }
      }
      slowest = Math.max(slowest, performance.now() - from);
    }
  } finally {
    await tab.close().catch(() => {});
    await stopOwnedChrome(port, pid);
  }
  for (const { row } of Object.values(arms)) {
    console.log(`::notice title=press ${row.arm} ${share}::ROW ${JSON.stringify(row)}`);
  }
}

export function sum(text) {
  const rows = [...text.matchAll(/ROW (\{.*\})/g)].map(([, json]) => JSON.parse(json)), all = {};
  for (const arm of ARMS) {
    const own = rows.filter((row) => row.arm === arm), add = (key) => own.reduce((n, row) => n + row[key], 0);
    const keys = ['rounds', 'plain', 'plainMisses', 'aimed', 'aimedMisses', 'narrow', 'jumps', 'failed'];
    all[arm] = { ...Object.fromEntries(keys.map((key) => [key, add(key)])),
      misses: add('plainMisses') + add('aimedMisses'), missed: own.flatMap((row) => row.missed) };
  }
  const { before, after, main, mended } = all;
  const lame = Object.values(all).some(({ rounds, failed }) => rounds < 100 || failed * 10 > rounds + failed);
  const helped = before.plainMisses < 5 ? 'CAN\'T TELL'
    : after.plainMisses / after.plain <= before.plainMisses / before.plain / 2 ? 'HELPED' : 'NO HELP';
  const said = lame ? ['VOID'] : [main.misses >= 3 ? 'SHOWN' : 'NOT SHOWN',
    mended.misses ? 'NOT MENDED' : main.misses >= 5 ? 'MENDED' : 'mended: CAN\'T TELL',
    main.jumps * 2 >= main.narrow && !mended.jumps ? 'MOVES' : 'moves: NOT SO', `#1173: ${helped}`];
  return [said.join(', '), ...ARMS.map((arm) => `${arm}: ${JSON.stringify(all[arm])}`)].join('\n');
}

const [what, arg] = process.argv.slice(2);
if (what === 'run') { await run(Number(arg)); process.exit(); }
if (what === 'sum') console.log(sum(readFileSync(arg, 'utf8')));
