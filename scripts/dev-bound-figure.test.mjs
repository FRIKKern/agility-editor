import { deepEqual, equal, fail, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { FRAMES } from '../judge/browser/measure.mjs';
import { openTab } from '../src/element/chrome-harness.mjs';
import { prove, startDevServer } from './dev.mjs';
import { chromeUp, findChrome, startChrome, stopOwnedChrome } from './lib/chrome.mjs';

const PORT = 23700 + (process.pid + 700) % 1500;
const SURFACE = (value) => `[data-slot=agility-surface-bar] ui-segmented-control-item[value=${value}]`;
const UNDO = 'ui-button[aria-label=Undo] [data-slot=button]';
const NO_VALUE = '[hero: no value yet]';
const ALT = 'A triangle centered on a plain background.';

async function until(read, matches) {
  const end = Date.now() + 15000;
  for (;;) {
    const actual = await read();
    if (matches(actual)) return actual;
    if (Date.now() >= end) fail(`Unexpected value: ${JSON.stringify(actual)}`);
    await setTimeout(50);
  }
}

test('a bound figure with no value shows its placeholder, not its picture, on Web, Email and Terminal',
  { timeout: 120000, skip: !findChrome() }, async (t) => {
    const server = await startDevServer(0);
    equal(await chromeUp(PORT), false);
    let pid, tab;
    t.after(async () => {
      try { await tab?.close(); } finally { await stopOwnedChrome(PORT, pid); await server.close(); }
    });
    const api = (path, init) => fetch(new URL(path, server.url), init).then((res) => res.json());
    // The starting page's data: image and section link are outside the email checkpoint; begin from a mail-ready copy.
    const start = await api('/api/draft');
    Object.assign(start.section.blocks[2], { src: '/favicon.svg' });
    Object.assign(start.section.blocks[3], { href: '/guide' });
    equal((await api('/api/draft', { method: 'PUT', body: JSON.stringify(start) })).rev, '2');

    pid = await startChrome(PORT);
    tab = await openTab(PORT);
    const { send, evaluate, click } = tab;
    await send('Page.enable');
    await send('Page.addScriptToEvaluateOnNewDocument', { source: `
    const errors = window.pageErrors = [];
    addEventListener('error', (e) => errors.push(e.message || e.target?.outerHTML), true);
    addEventListener('unhandledrejection', (e) => errors.push(String(e.reason)));
    console.error = (...args) => { errors.push(args.map(String).join(' ')); };
  ` });
    await send('Emulation.setDeviceMetricsOverride',
      { width: 1280, height: 1400, deviceScaleFactor: 1, mobile: false });
    equal((await send('Page.navigate', { url: server.url })).errorText, undefined);
    const ready = () => until(() => evaluate(`document.readyState === 'complete'
    && document.querySelector('bp-agility')?.readOnly === false`).catch(() => false), Boolean);
    await ready();

    // What a reader sees for the figure on each surface: the canvas block, the email sheet, the terminal frame.
    const read = {
      web: () => evaluate(`(() => { const fig = document.querySelector('[data-block-id=img] figure');
      return fig ? (fig.querySelector('img') ? 'img:' + fig.querySelector('img').alt + '|' : '')
        + fig.querySelector('figcaption').textContent : ''; })()`),
      email: () => evaluate(`document.querySelector('#mail-preview [data-slot=agility-mail-content]')?.textContent
      ?? ''`),
      tui: () => evaluate(`document.querySelector('#tui-preview pre')?.textContent ?? ''`),
    };
    const choose = async (value) => {
      await evaluate(`document.querySelector(${JSON.stringify(SURFACE(value))}).scrollIntoView({ block: 'nearest' })`);
      await click(SURFACE(value));
      await until(() => evaluate(`document.querySelector('[data-slot=agility-surface-bar] ui-segmented-control')
      .value`), (surface) => surface === value);
    };
    /** Walks Web, Email and Terminal; returns what each shows once it shows `words`. */
    const walk = async (words) => {
      const shown = {};
      for (const surface of ['web', 'email', 'tui']) {
        await choose(surface);
        shown[surface] = await until(read[surface], (value) => value.includes(words));
      }
      return shown;
    };

    const before = await walk(ALT);
    equal(before.web, `img:${ALT}|A study in simple shapes.`);
    ok(before.email.includes(`Image: ${ALT}`) && before.tui.includes(`[figure: ${ALT}]`));

    // Bind the figure as the field binding panel does: one host-local op, saved like any edit.
    equal(await evaluate(`document.querySelector('bp-agility')
    .apply({ op: 'set-block-binding', id: 'img', field: 'hero' })`), true);
    const bound = await until(() => api('/api/draft'), ({ section }) => section.blocks[2].binding?.field === 'hero');
    equal(bound.section.blocks[2].src, '/favicon.svg', 'the saved figure keeps its picture');
    await ready();
    const shown = await walk(NO_VALUE);
    equal(shown.web, NO_VALUE, 'Web draws no image and captions the placeholder');
    equal(shown.email.split(NO_VALUE).length, 2, `Email says it once: ${shown.email}`);
    ok(!shown.email.includes('Image:') && !shown.email.includes('triangle'), shown.email);
    ok(shown.tui.includes(`[figure: ${NO_VALUE}]`) && shown.tui.includes('[field:hero]'), shown.tui);
    ok(!shown.tui.includes('triangle'), 'the terminal no longer prints the stored alt');
    deepEqual(await evaluate(`[...document.querySelectorAll('#mail-preview [role=status]:not(:empty)')]
    .map((note) => note.textContent)`), ['Email preview ready.'], 'the email preview builds the bound page');
    const live = await fetch(new URL('/live', server.url)).then((res) => res.text());
    ok(live.includes(`<figure data-block="img"><figcaption>${NO_VALUE}</figcaption></figure>`), 'the live page too');
    ok(!/<img\b/.test(live), 'the live page draws no stored picture');

    // The canvas and the live page still agree to the pixel with the bound figure drawn as its placeholder.
    const origin = new URL(server.url).origin;
    const { bundle } = await prove(origin, bound, [FRAMES[0], FRAMES[3]], PORT);
    deepEqual(bundle.diffs.map(({ width, changed_px }) => [width, changed_px]), [[320, 0], [1280, 0]]);
    deepEqual(bundle.reading_order, ['h1', 'p1', 'img', 'a1']);

    // Undo unbinds: all three surfaces show the stored figure again.
    await choose('web');
    await click(UNDO);
    await until(() => api('/api/draft'), ({ section }) => section.blocks[2].binding === undefined);
    await ready();
    deepEqual(await walk(ALT), before);
    deepEqual(await evaluate('pageErrors'), []);
  });
