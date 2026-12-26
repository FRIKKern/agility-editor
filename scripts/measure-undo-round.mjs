// For a measurement, never merged. The rounds of measure-undo.mjs, each on a page of its own.
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { openTab } from '../test-support/details.mjs';
import { until } from '../test-support/dev-editor-tab.mjs';
import { FRAMES } from '../test-support/press-frames.mjs';
import { grow, OVER } from '../test-support/press-grow.mjs';
import { RECORD } from '../test-support/press-recorder.mjs';
import { COUNT, LOOP, READY } from './measure-undo-page.mjs';
import { bothWays } from './measure-undo-equal.mjs';
import { bigRestyles } from './measure-undo-read.mjs';

/** Six times slower, as in run 51652933494. */
const SLOW = 6, WIDTH = 375, HEIGHT = 790, PACE = 3, TICK = 16; // px, ms
const LINK = 'bp-agility [data-slot=agility-block][data-block-id="a1"]';
const CATEGORIES = ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'blink.user_timing'];

/** Chrome's trace, over a connection of its own. @param {number} port */
export async function tracing(port) {
  const { webSocketDebuggerUrl } = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  const ws = new WebSocket(webSocketDebuggerUrl);
  await new Promise((done, fail) => { ws.onopen = done; ws.onerror = () => fail(new Error('no trace connection')); });
  /** @type {any[]} */ let events = [];
  /** @type {Map<string | number, (what: any) => void>} */ const waits = new Map();
  let seq = 0;
  ws.onmessage = ({ data }) => {
    const told = JSON.parse(String(data));
    if (told.method === 'Tracing.dataCollected') for (const one of told.params.value) events.push(one);
    waits.get(told.id ?? told.method)?.(told);
  };
  const wait = (/** @type {string | number} */ key) => new Promise((done, fail) => {
    const timer = setTimeout(() => fail(new Error(`the trace: no answer to ${key}`)), 30000);
    waits.set(key, (told) => { clearTimeout(timer); waits.delete(key); done(told); });
  });
  const send = async (/** @type {string} */ method, params = {}) => {
    const id = ++seq, answer = wait(id);
    ws.send(JSON.stringify({ id, method, params }));
    const { error } = await answer;
    if (error) throw new Error(`${method}: ${error.message}`);
  };
  return {
    start: () => {
      events = [];
      return send('Tracing.start', { transferMode: 'ReportEvents',
        traceConfig: { includedCategories: CATEGORIES, excludedCategories: ['*'] } });
    },
    stop: async () => {
      const complete = wait('Tracing.tracingComplete');
      await Promise.all([send('Tracing.end'), complete]);
      return events;
    },
    close: () => ws.close(),
  };
}

/** The panel has grown, and the wheel scrolls the page up evenly while it gives back its room, on a slowed CPU.
 * @param {number} port @param {string} url @param {boolean} hangs whether what is said must hang from the row in this
 * arm @param {Awaited<ReturnType<typeof tracing>> | null} trace */
export async function scrollRound(port, url, hangs, trace) {
  const tab = await openTab(port), { send, evaluate } = tab;
  let on = false;
  try {
    await send('Page.addScriptToEvaluateOnNewDocument', { source: RECORD + FRAMES });
    await send('Emulation.setDeviceMetricsOverride', { width: WIDTH, height: HEIGHT, deviceScaleFactor: 1,
      mobile: false });
    await send('Page.navigate', { url });
    await until(() => evaluate(READY).catch(() => false), 'the editor');
    const { grown, by } = await grow(tab, LINK);
    assert.ok(grown, 'the panel has grown');
    if (hangs) assert.ok(await evaluate(`!!document.querySelector('[data-hang]')`), 'something hangs from the row');
    const plain = Math.min(await evaluate(LOOP), await evaluate(LOOP));
    await send('Emulation.setCPUThrottlingRate', { rate: SLOW });
    const slowed = await evaluate(LOOP) / plain;
    assert.ok(slowed >= (1 + SLOW) / 2, `the CPU is slowed, not ${slowed.toFixed(1)} times`);
    await sleep(300);
    if (trace) { await trace.start(); on = true; }
    await evaluate(COUNT);
    const rows = evaluate(`window.pressPass('scrolled', { stopAt: 30, most: 2500 })`);
    /** @type {Promise<any>[]} */ const sent = [];
    const timer = setInterval(() => sent.push(send('Input.dispatchMouseEvent', { type: 'mouseWheel', ...OVER,
      deltaX: 0, deltaY: -PACE }).catch(() => {})), TICK);
    /** @type {number[][]} */ let frames;
    try { frames = await rows; } finally { clearInterval(timer); await Promise.all(sent); }
    const hang = await evaluate('window.hangs');
    let big;
    if (trace) { on = false; big = bigRestyles(await trace.stop()); }
    return { ...bothWays(frames), hang, big, by };
  } finally {
    if (on) await trace?.stop().catch(() => {});
    await tab.close();
  }
}
