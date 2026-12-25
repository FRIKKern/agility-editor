// For a measurement, never merged. The rounds of measure-main.mjs, each on a page of its own.
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { openTab } from '../test-support/details.mjs';
import { until } from '../test-support/dev-editor-tab.mjs';
import { grow, OVER } from '../test-support/press-grow.mjs';
import { RECORD } from '../test-support/press-recorder.mjs';
import { CASES, gapsOf } from './measure-main-read.mjs';

const SLOW = 6, WIDTH = 375, HEIGHT = 790, TICK = 16, MOST = 12000; // px, ms
const LINK = 'bp-agility [data-slot=agility-block][data-block-id="a1"]';
export const READY = `document.readyState === 'complete' && document.querySelector('bp-agility')?.readOnly === false
  && !!customElements.get('ui-select')
  && !!document.querySelector('[data-slot=agility-viewport-bar] [data-slot=select-trigger]')`;
/** Times a fixed loop, to see that the CPU is slowed. */
export const LOOP = `(() => { const t = performance.now(); let x = 0;
  for (let i = 0; i < 1e7; i++) x = (x + i * 7) % 1000003;
  return performance.now() - t + x * 0; })()`;
/** Tells every frame until the page is `by` px from where it is, or for `most` ms: when it began, and scrollY, which is
 * asked after the frame is drawn, when nothing waits to be laid out. */
export const PASS = `window.scrollPass = (by, most) => new Promise((done) => {
  const rows = [], from = scrollY, began = performance.now();
  let over = false;
  const turn = (at) => {
    if (over) return;
    requestAnimationFrame(turn);
    setTimeout(() => {
      if (over) return;
      rows.push([Math.round(at * 100) / 100, scrollY]);
      over = (scrollY - from) * Math.sign(by) >= Math.abs(by) || performance.now() - began >= most;
      if (over) done(rows);
    });
  };
  requestAnimationFrame(turn);
})`;

/** The wheel turns evenly until the page has scrolled as far as the case says. @param {any} tab @param {string} what */
async function pass({ send, evaluate }, what) {
  const { by, pace } = CASES[what];
  const rows = evaluate(`window.scrollPass(${by}, ${MOST})`);
  /** @type {Promise<any>[]} */ const sent = [];
  let ticks = 0;
  // The page tells some frames before the wheel turns, so its start is seen.
  const timer = setInterval(() => {
    if (++ticks > 6) sent.push(send('Input.dispatchMouseEvent', { type: 'mouseWheel', ...OVER, deltaX: 0,
      deltaY: Math.sign(by) * pace }).catch(() => {}));
  }, TICK);
  /** @type {number[][]} */ let frames;
  try { frames = await rows; } finally { clearInterval(timer); await Promise.all(sent); }
  const gaps = gapsOf(frames, by);
  return { what, from: frames[0]?.[1], ...gaps ? { gaps } : { failed: `it scrolled to ${frames.at(-1)?.[1]} only` } };
}

/** One page: the panel has grown and gives back its room as the page scrolls up, or a long page goes down and up.
 * @param {number} port @param {string} url @param {string[]} cases in this order */
export async function round(port, url, cases) {
  const tab = await openTab(port), { send, evaluate } = tab, panel = cases[0].startsWith('panel');
  try {
    await send('Page.addScriptToEvaluateOnNewDocument', { source: panel ? `${RECORD}\n${PASS}` : PASS });
    await send('Emulation.setDeviceMetricsOverride', { width: WIDTH, height: HEIGHT, deviceScaleFactor: 1,
      mobile: false });
    await send('Page.navigate', { url });
    await until(() => evaluate(READY).catch(() => false), 'the editor');
    if (panel) assert.ok((await grow(tab, LINK)).grown, 'the panel has grown');
    else {
      await evaluate('document.fonts.ready.then(() => true)');
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...OVER });
      await sleep(500);
    }
    const plain = Math.min(await evaluate(LOOP), await evaluate(LOOP));
    await send('Emulation.setCPUThrottlingRate', { rate: SLOW });
    const slowed = await evaluate(LOOP) / plain;
    assert.ok(slowed >= (1 + SLOW) / 2, `the CPU is slowed, not ${slowed.toFixed(1)} times`);
    /** @type {{ what: string, gaps?: number[], failed?: string }[]} */ const all = [];
    for (const what of cases) {
      await sleep(300);
      all.push(await pass(tab, what));
    }
    return all;
  } finally { await tab.close(); }
}
