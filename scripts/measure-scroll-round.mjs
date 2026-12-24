// For a measurement, never merged. One round of measure-scroll.mjs: a page of its own, its panel grown, scrolled by the
// wheel in two passes on a slowed CPU, with or without Chrome's trace.
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { openTab } from '../test-support/details.mjs';
import { until } from '../test-support/dev-editor-tab.mjs';
import { FRAMES } from '../test-support/press-frames.mjs';
import { grow, OVER } from '../test-support/press-grow.mjs';
import { RECORD } from '../test-support/press-recorder.mjs';
import { WHY } from '../test-support/scroll-why.mjs';
import { PASSES, readPass, readTrace } from './measure-scroll-read.mjs';

/** Six times slower. The run before had four, but three Chromes at once, which slowed each other unevenly. */
export const SLOW = 6, WIDTH = 375, HEIGHT = 790;
const PACE = 3, TICK = 16; // px, ms
const HOW = { scrolled: { stopAt: 30, most: 2500 }, leaving: { after: 250, most: 2000 } };
const LINK = 'bp-agility [data-slot=agility-block][data-block-id="a1"]';
const CATEGORIES = ['devtools.timeline', 'disabled-by-default-devtools.timeline',
  'disabled-by-default-devtools.timeline.stack', 'blink.user_timing'];
/** Chrome's own record of what made an element need a new style or a new place. */
const REASONS = 'disabled-by-default-devtools.timeline.invalidationTracking';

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
    start: (reasons = false) => {
      events = [];
      return send('Tracing.start', { transferMode: 'ReportEvents',
        traceConfig: { includedCategories: [...CATEGORIES, ...reasons ? [REASONS] : []], excludedCategories: ['*'] } });
    },
    stop: async () => {
      const complete = wait('Tracing.tracingComplete');
      await Promise.all([send('Tracing.end'), complete]);
      return events;
    },
    close: () => ws.close(),
  };
}

/** Times a fixed loop, to see that the CPU is slowed. */
const LOOP = `(() => { const t = performance.now(); let x = 0; for (let i = 0; i < 1e7; i++) x = (x + i * 7) % 1000003;
  return performance.now() - t + x * 0; })()`;
const NAMES = { style: 'RecalcStyleDuration', layout: 'LayoutDuration', script: 'ScriptDuration',
  task: 'TaskDuration' };

/** One round. @param {number} port @param {string} url @param {any} trace
 * @param {{ passes?: string[], read?: (events: any[], pass: string) => any }} [why] `read`: what trace-scroll.mjs asks
 *   of the trace, which then has Chrome's reasons and whole calls, and of the page's own record (scroll-why.mjs) */
export async function measure(port, url, trace, { passes = PASSES, read } = {}) {
  const tab = await openTab(port), { send, evaluate } = tab;
  const wheel = (/** @type {number} */ by) => {
    /** @type {Promise<any>[]} */ const sent = [];
    const timer = setInterval(() => sent.push(send('Input.dispatchMouseEvent', { type: 'mouseWheel', ...OVER,
      deltaX: 0, deltaY: by }).catch(() => {})), TICK);
    return async () => { clearInterval(timer); await Promise.all(sent); };
  };
  const spent = async () => {
    const { metrics } = await send('Performance.getMetrics');
    return Object.fromEntries(Object.entries(NAMES).map(([kind, name]) => {
      const one = metrics.find((/** @type {any} */ each) => each.name === name);
      assert.ok(one, `Chrome tells ${name}`);
      return [kind, one.value * 1000];
    }));
  };
  let on = false;
  try {
    await send('Page.addScriptToEvaluateOnNewDocument', { source: RECORD + FRAMES + (read ? WHY : '') });
    await send('Emulation.setDeviceMetricsOverride', { width: WIDTH, height: HEIGHT, deviceScaleFactor: 1,
      mobile: false });
    await send('Page.navigate', { url });
    await until(() => evaluate(`document.readyState === 'complete' && document.querySelector('bp-agility')?.readOnly
      === false && !!customElements.get('ui-select')
      && !!document.querySelector('[data-slot=agility-viewport-bar] [data-slot=select-trigger]')`)
      .catch(() => false), 'the editor');
    await send('Performance.enable');
    const { grown, by: grew } = await grow(tab, LINK);
    assert.ok(grown, 'the panel has grown');
    const plain = Math.min(await evaluate(LOOP), await evaluate(LOOP));
    await send('Emulation.setCPUThrottlingRate', { rate: SLOW });
    const slowed = await evaluate(LOOP) / plain;
    assert.ok(slowed >= (1 + SLOW) / 2, `the CPU is slowed, not ${slowed.toFixed(1)} times`);
    await sleep(300);
    // Chrome keeps only the top line of a call, unless somebody listens to the page's scripts.
    if (read) await send('Runtime.enable');
    if (trace) { await trace.start(!!read); on = true; }
    /** @type {Record<string, any>} */ const told = {};
    for (const pass of passes) {
      if (pass === 'leaving') {
        await evaluate('scrollTo(0, 0)');
        await sleep(700);
        assert.equal(await evaluate('scrollY'), 0, 'the page is at its top');
      }
      const was = await spent();
      if (read) await evaluate('window.whyStart()');
      const rows = evaluate(`window.pressPass('${pass}', ${JSON.stringify(HOW[pass])})`);
      const stop = wheel(pass === 'leaving' ? PACE : -PACE);
      try { told[pass] = { rows: await rows }; } finally { await stop(); }
      if (read) told[pass].writes = await evaluate('window.whyStop()');
      const now = await spent();
      told[pass].chrome = Object.fromEntries(Object.keys(NAMES)
        .map((kind) => [kind, Math.round((now[kind] - was[kind]) * 10) / 10]));
    }
    const events = on ? await trace.stop() : null;
    on = false;
    const { jumps } = await evaluate('window.pressLog()');
    /** @type {Record<string, any>} */ const out = { grew, slowed: Math.round(slowed * 10) / 10 };
    for (const pass of passes) {
      out[pass] = { ...readPass(pass, told[pass].rows, jumps), chrome: told[pass].chrome };
      if (!events) continue;
      if (read) out[pass].why = { ...read(events, pass), writes: told[pass].writes };
      out[pass].trace = readTrace(events, pass);
      assert.ok(out[pass].trace, `the trace has the marks of ${pass}`);
      // The panel gives back its room there, so there is always some.
      const { style, layout, restyled } = out[pass].trace;
      if (pass === 'scrolled') assert.ok(style > 0 && layout > 0 && restyled, 'the trace tells of style and layout');
    }
    return out;
  } finally {
    if (on) await trace.stop().catch(() => {});
    await tab.close();
  }
}
