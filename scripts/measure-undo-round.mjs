// For a measurement, never merged. The rounds of measure-undo.mjs, each on a page of its own.
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { openTab as openPlain } from '../src/element/chrome-harness.mjs';
import { openTab } from '../test-support/details.mjs';
import { until } from '../test-support/dev-editor-tab.mjs';
import { FRAMES } from '../test-support/press-frames.mjs';
import { grow, OVER } from '../test-support/press-grow.mjs';
import { RECORD } from '../test-support/press-recorder.mjs';
import { COUNT, FORCED, HOLDS, LOOP, PUBLISH, READY, SAY } from './measure-undo-page.mjs';
import { bigRestyles, readPass, WINDOWS } from './measure-undo-read.mjs';

/** Six times slower, as in run 51652933494. */
const SLOW = 6, HEIGHT = 790, PACE = 3, TICK = 16; // px, ms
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
 * @param {number} port @param {string} url @param {keyof typeof WINDOWS} window @param {boolean} hangs whether what is
 * said must hang from the row in this arm @param {Awaited<ReturnType<typeof tracing>> | null} trace */
export async function scrollRound(port, url, window, hangs, trace) {
  const tab = await openTab(port), { send, evaluate } = tab;
  let on = false;
  try {
    await send('Page.addScriptToEvaluateOnNewDocument', { source: RECORD + FRAMES });
    await send('Emulation.setDeviceMetricsOverride', { width: WINDOWS[window], height: HEIGHT, deviceScaleFactor: 1,
      mobile: false });
    await send('Page.navigate', { url });
    await until(() => evaluate(READY).catch(() => false), 'the editor');
    const { grown } = await grow(tab, LINK);
    // Wide, the form's fields stand in columns, and it may have room enough as it is. What is asked there is whether
    // the hanging message is taken off and put back in a scroll. The judge sees whether that happened at all.
    if (window === 'phone') assert.ok(grown, 'the panel has grown');
    else assert.ok(await evaluate(SAY), 'the long message is drawn');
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
    return { ...readPass(frames), hang, big, grown };
  } finally {
    if (on) await trace?.stop().catch(() => {});
    await tab.close();
  }
}

/** The page of the p-see test, clean. The arm's own server keeps it. @param {string} url */
export async function putProduct(url) {
  const { productBlocks } = await import('../test-support/heading-anchor-page.mjs');
  const draft = new URL('/api/draft', url), start = await (await fetch(draft)).json();
  start.section.blocks = productBlocks({ anchor: 'specifications' }, '#specifications');
  for (const frame of Object.values(start.section.layout.frames)) frame.places = {};
  assert.equal((await fetch(draft, { method: 'PUT', body: JSON.stringify(start) })).status, 200);
}

/** Check page keeps the focus after its press, and its result is brought into sight.
 * @param {number} port @param {string} url @param {string} how 'forced', or 'wheel': an author who scrolls past it */
export async function seeRound(port, url, how) {
  const tab = await openPlain(port), { send, evaluate, click } = tab;
  try {
    await send('Page.addScriptToEvaluateOnNewDocument', { source: RECORD });
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 900, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url });
    await until(() => evaluate(READY).catch(() => false), 'the editor');
    const button = '#check [data-slot=button]';
    await until(() => evaluate(`!document.querySelector('${button}').matches(':disabled, [data-disabled]')`), 'Check');
    await click(button);
    await until(() => evaluate(`!document.querySelector('#proof-surfaces').hidden
      && !/^(Not checked yet|Checking)/.test(document.querySelector('#proof-state').textContent)`), 'the check', 60000);
    await sleep(200);
    assert.ok(await evaluate(HOLDS('#check')), 'Check page has the focus');
    let told = {}; // the wheel measures neither the gap nor whether p-see is lost
    if (how === 'forced') told = await evaluate(FORCED);
    else {
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 195, y: 330 });
      for (let i = 0; i < 90; i++) {
        await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 195, y: 330, deltaX: 0, deltaY: 40 });
        await sleep(TICK);
      }
      await sleep(300);
    }
    const { jumps } = await evaluate('window.pressLog()');
    // top-row.js puts the page back where it last heard that it was.
    const back = jumps.filter((/** @type {any} */ one) => one.call === 'scrollTo'
      && one.from.startsWith('top-row.js'));
    return { ...told, went: await evaluate(HOLDS(PUBLISH)),
      back: Math.max(0, ...back.map((/** @type {any} */ { y: [was, now] }) => Math.round(Math.abs(now - was)))) };
  } finally { await tab.close(); }
}
