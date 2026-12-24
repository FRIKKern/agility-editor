// RESULT_ID: O1-AG-FIELD-MISS-01. A measurement, never merged. It runs on GitHub's CI only, and changes nothing in src.
//   node scripts/measure-field-miss.mjs 1/5             runs its share of the rounds
//   node scripts/measure-field-miss.mjs sum <log>...    all shares together, from their logs, and what LIMITS says
// 375 x 790 px, one Chrome and one page at a time. Every round has a page of its own, at the CPU's own pace or slowed
// four times, with a link chosen and its form open. Then the page glides up, more and more slowly, as after a flick.
//
// Apply: does the form change its height between press and release, and does the click miss Apply? The form has grown
// (press-grow.mjs), and Apply is pressed where it stands right then. `wheel`: the page glides on under the press, as
// from a trackpad. `finger`: a flick, and then a tap, which stops the glide as on a phone.
//
// Field: does a press on the label miss, and are the letters typed after it gone without a word? `chasing` aims while
// the page glides, and presses some 90 ms later. `waiting` aims once the glide is over, and presses 250 ms later.
// Nobody is made to press at the worst moment, and no frame is held back: that was so in the runs before this one.
// `grown` is a form that gives back its room as the page glides. `capped` is one that never had it, and moves only as
// the page does. What is the same in both is not the form's doing.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { freePort } from '../test-support/chrome-env.mjs';
import { openTab } from '../test-support/details.mjs';
import { until } from '../test-support/dev-editor-tab.mjs';
import { takeBlock } from '../test-support/grip.mjs';
import { grow, OVER } from '../test-support/press-grow.mjs';
import { RECORD } from '../test-support/press-recorder.mjs';
import { startChrome, stopOwnedChrome } from './lib/chrome.mjs';
import { judge, LIMITS, SETS, table } from './measure-field-miss-read.mjs';

const WIDTH = 375, HEIGHT = 790, SHARES = 5, SLOW = 4, STOP = 11 * 60000, TICK = 16, HOLD = 80;
const LINK = 'bp-agility [data-slot=agility-block][data-block-id="a1"]', WORD = 'Zqxjk';
const LABEL = '.inspector [name=label]', APPLY = '.inspector ui-button[aria-label=Apply] [data-slot=button]';
const begun = performance.now();

/** Runs in the page: what each part of a press met, and how high the form was. */
const MARKS = `(() => {
  const marks = window.missMarks = [], form = () => document.querySelector('.inspector');
  const top = (one) => Math.round(document.querySelector(one).getBoundingClientRect().top * 10) / 10;
  for (const type of ['pointerdown', 'pointerup', 'pointercancel', 'click']) addEventListener(type, (event) => {
    marks.push({ type, ms: performance.now(), y: scrollY, high: form().offsetHeight, own: form().style.maxHeight,
      apply: !!event.target.closest?.(${JSON.stringify(APPLY)}), applyTop: top(${JSON.stringify(APPLY)}),
      label: !!event.target.closest?.(${JSON.stringify(LABEL)}), labelTop: top(${JSON.stringify(LABEL)}),
      on: event.target.localName + ' ' + (event.target.dataset?.slot ?? event.target.className),
      where: event.target.closest?.('.inspector') ? 'the form'
        : event.target.closest?.('[data-slot=agility-block]') ? 'a block'
          : event.target.closest?.('[data-slot=agility-canvas]') ? 'the canvas' : 'elsewhere' });
  }, true);
  addEventListener('scroll', () => { window.missScrolled = performance.now(); }, true);
})()`;

/** @param {number} port @param {string} url @param {any} set */
async function measure(port, url, { what, how, pace, form }) {
  const tab = await openTab(port), { send, evaluate } = tab;
  const mouse = (/** @type {string} */ type, /** @type {object} */ more) =>
    send('Input.dispatchMouseEvent', { type, ...more });
  const place = (/** @type {string} */ selector) => evaluate(`(() => {
    const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, high: r.height }; })()`);
  /** Up the page: 12 px in the first 16 ms, 7 % less in each that follows, some 170 px in all. */
  const glide = () => {
    /** @type {Promise<any>[]} */ const sent = [];
    let by = 12;
    /** @type {() => void} */ let over;
    const rest = new Promise((done) => { over = () => done(undefined); });
    const timer = setInterval(() => {
      sent.push(mouse('mouseWheel', { ...OVER, deltaX: 0, deltaY: -by }).catch(() => {}));
      if ((by *= 0.93) < 0.5) { clearInterval(timer); over(); }
    }, TICK);
    return async () => { await rest; await Promise.all(sent); };
  };
  const press = async (/** @type {{ x: number, y: number }} */ { x, y }) => {
    await mouse('mousePressed', { x, y, button: 'left', clickCount: 1 });
    await sleep(HOLD);
    await mouse('mouseReleased', { x, y, button: 'left', clickCount: 1 });
  };
  try {
    await send('Page.addScriptToEvaluateOnNewDocument', { source: RECORD });
    await send('Emulation.setDeviceMetricsOverride', { width: WIDTH, height: HEIGHT, deviceScaleFactor: 1,
      mobile: false });
    await send('Page.navigate', { url });
    await until(() => evaluate(`document.readyState === 'complete' && document.querySelector('bp-agility')?.readOnly
      === false && !!customElements.get('ui-select')
      && !!document.querySelector('[data-slot=agility-viewport-bar] [data-slot=select-trigger]')`)
      .catch(() => false), 'the editor');
    const room = () => evaluate(`window.pressRoom(${JSON.stringify(LINK)})`);
    if (form === 'grown') await grow(tab, LINK);
    else {
      // The form takes room only as a block is chosen, never as the page scrolls: chosen first, it stays at its cap.
      await takeBlock(tab, LINK);
      await until(async () => (await room()).open, 'the form');
      await sleep(300);
      await mouse('mouseMoved', OVER);
      for (let n = 0; n < 6; n++) {
        await mouse('mouseWheel', { ...OVER, deltaX: 0, deltaY: 40 });
        await sleep(TICK);
      }
      await sleep(500);
    }
    if (what === 'Apply') {
      // Something to apply, and Apply in sight. The page itself is not scrolled.
      await evaluate(`(() => { const box = document.querySelector(${JSON.stringify(LABEL)});
        box.focus({ preventScroll: true }); box.value = 'Changed';
        box.dispatchEvent(new Event('input', { bubbles: true })); })()`);
      await sleep(200);
      await evaluate(`(() => { const form = document.querySelector('.inspector');
        const row = form.querySelector('[data-slot=agility-line-actions]').getBoundingClientRect().top;
        const under = document.querySelector(${JSON.stringify(APPLY)}).getBoundingClientRect().bottom + 8 - row;
        if (under > 0) form.scrollTop += under; })()`);
      await sleep(200);
    }
    const start = await room();
    const had = await evaluate(`window.pressWords('${WORD}')`);
    if (had.where !== 'nowhere') throw new Error('the letters are on the page before they are typed');
    if (pace === 'slow') await send('Emulation.setCPUThrottlingRate', { rate: SLOW });
    if (how === 'finger') await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
    await evaluate(MARKS);
    /** @type {any} */ let aimed;
    if (how === 'finger') {
      await send('Input.synthesizeScrollGesture', { ...OVER, yDistance: 120, speed: 1200, preventFling: false,
        gestureSourceType: 'touch' });
      aimed = await place(APPLY);
      await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: aimed.x, y: aimed.y }] });
      await sleep(HOLD);
      await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } else {
      const over = glide();
      if (how === 'waiting') await over(); else await sleep(200);
      aimed = await place(what === 'Apply' ? APPLY : LABEL);
      if (how === 'waiting') await sleep(170);
      if (what === 'field') {
        await mouse('mouseMoved', { x: aimed.x - 3, y: aimed.y });
        await sleep(40);
        await mouse('mouseMoved', { x: aimed.x, y: aimed.y });
        await sleep(40);
      }
      await press(aimed);
      await over();
    }
    await sleep(250);
    /** @type {any} */ let words;
    if (what === 'field') {
      for (const key of WORD) {
        const code = `Key${key.toUpperCase()}`, windowsVirtualKeyCode = key.toUpperCase().charCodeAt(0);
        await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode, text: key });
        await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode });
        await sleep(40);
      }
      await sleep(300);
      const { where, letters, focus } = await evaluate(`window.pressWords('${WORD}')`);
      words = { where, letters, focus, said: await evaluate(`document.body.innerText.includes('not written')`) };
    }
    const marks = await evaluate('window.missMarks'), scrolled = await evaluate('window.missScrolled ?? null');
    return { start: { y: start.y, grown: start.grown, by: start.by }, aimed, marks, scrolled, words };
  } finally { await tab.close(); }
}

async function main() {
  assert.ok(process.env.GITHUB_ACTIONS, 'this runs on GitHub only');
  const [part] = (process.argv[2] ?? `1/${SHARES}`).split('/').map(Number);
  const { startDevServer } = await import(pathToFileURL('scripts/dev.mjs').href);
  const server = await startDevServer(0), port = await freePort(), pid = await startChrome(port);
  /** @type {any[]} */ const rows = [];
  try {
    // Not counted: the first page of a Chrome is slower.
    await measure(port, server.url, SETS[0]).catch((error) => console.log(`WARM ${error.message}`));
    for (let round = 1; round <= LIMITS.rounds / SHARES; round++) {
      const first = (round * 5 + part) % SETS.length;
      for (const set of [...SETS.slice(first), ...SETS.slice(0, first)]) {
        /** @type {any} */ let row = { part, round, ...set };
        if (performance.now() - begun > STOP) row.failed = 'not run: no time left';
        else {
          try { row = { ...row, ...await measure(port, server.url, set) }; }
          catch (error) { row.failed = String(error.message).split('\n')[0]; }
        }
        rows.push(row);
        console.log(`DATA ${JSON.stringify(row)}`);
      }
    }
  } finally {
    await stopOwnedChrome(port, pid);
    await server.close();
  }
  console.log(`\nShare ${part} of ${SHARES}. No verdict: ${LIMITS.rounds / SHARES} of ${LIMITS.rounds} rounds.`);
  console.log(table(rows));
  console.log(`Took ${Math.round((performance.now() - begun) / 1000)} s.`);
}

if (process.argv[2] !== 'sum') await main();
else {
  const rows = process.argv.slice(3).flatMap((file) => readFileSync(file, 'utf8').split('\n')
    .map((line) => line.match(/DATA (\{.*\})\s*$/)?.[1]).filter((row) => row !== undefined)
    .map((row) => JSON.parse(row)));
  console.log(table(rows));
  for (const line of judge(rows)) console.log(line);
}
