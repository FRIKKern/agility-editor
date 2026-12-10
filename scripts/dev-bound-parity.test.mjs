import { deepEqual, equal, fail, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { openTab } from '../src/element/chrome-harness.mjs';
import { mailBodyIn } from '../test-support/mail-frame.mjs';
import { startDevServer } from './dev.mjs';
import { chromeUp, findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';

const PORT = 23700 + process.pid % 1500;
const SURFACE = (value) => `[data-slot=agility-surface-bar] ui-segmented-control-item[value=${value}]`;
const UNDO = 'ui-button[aria-label=Undo] [data-slot=button]';
const NO_VALUE = '[Page title: no value yet]';

async function until(read, matches) {
  const end = Date.now() + 15000;
  for (;;) {
    const actual = await read();
    if (matches(actual)) return actual;
    if (Date.now() >= end) fail(`Unexpected value: ${JSON.stringify(actual)}`);
    await setTimeout(50);
  }
}

test('a bound heading shows its placeholder on Web; Email, Terminal and /live leave it out until it has a value', {
  timeout: 60000, skip: !findChrome(),
}, async (t) => {
  const server = await startDevServer(0);
  equal(await chromeUp(PORT), false);
  let pid, tab;
  t.after(async () => {
    try { await tab?.close(); } finally { await stopOwnedChrome(PORT, pid); await server.close(); }
  });
  const api = (path, init) => fetch(new URL(path, server.url), init).then((res) => res.json());
  // The starting page's data: image and section link are outside the email checkpoint; begin from a mail-ready copy.
  const start = await api('/api/draft');
  delete start.section.blocks[0].label;
  start.fields = [{ name: 'title', title: 'Page title', type: 'string' }];
  Object.assign(start.section.blocks[2], { src: '/favicon.svg' });
  Object.assign(start.section.blocks[3], { href: '/guide' });
  equal((await api('/api/draft', { method: 'PUT', body: JSON.stringify(start) })).rev, '2');

  pid = await startTestChrome(t, PORT);
  tab = await openTab(PORT);
  const { send, evaluate, click } = tab;
  await send('Page.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `
    const errors = window.pageErrors = [];
    addEventListener('error', (e) => errors.push(e.message || e.target?.outerHTML), true);
    addEventListener('unhandledrejection', (e) => errors.push(String(e.reason)));
    console.error = (...args) => { errors.push(args.map(String).join(' ')); };
  ` });
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1400, deviceScaleFactor: 1, mobile: false });
  equal((await send('Page.navigate', { url: server.url })).errorText, undefined);
  const ready = () => until(() => evaluate(`document.readyState === 'complete'
    && document.querySelector('bp-agility')?.readOnly === false`).catch(() => false), Boolean);
  await ready();

  // What a reader sees for the heading on each surface: the canvas block, the email sheet, the terminal frame.
  const read = {
    web: () => evaluate(`document.querySelector('[data-block-id=h1] h1')?.textContent ?? ''`),
    email: () => evaluate(`${mailBodyIn()}.textContent`),
    tui: () => evaluate(`document.querySelector('#tui-preview pre')?.textContent ?? ''`),
  };
  const choose = async (value) => {
    await evaluate(`document.querySelector(${JSON.stringify(SURFACE(value))}).scrollIntoView({ block: 'nearest' })`);
    await click(SURFACE(value));
    await until(() => evaluate(`document.querySelector('[data-slot=agility-surface-bar] ui-segmented-control')
      .value`), (surface) => surface === value);
  };
  /** Walks Web, Email and Terminal and returns whether each shows `words` and not `not`. A reader surface leaves out a
   * field with no value: `readers` is what it shows instead, beside the rest of the page. */
  const walk = async (words, not, readers = words) => {
    const shown = {};
    for (const surface of ['web', 'email', 'tui']) {
      await choose(surface);
      const want = surface === 'web' ? words : readers;
      const rest = surface === 'web' ? '' : 'Return to the top';
      const text = await until(read[surface], (value) => value.includes(want) && value.includes(rest));
      shown[surface] = !text.includes(not) && (want === words || !text.includes(words));
    }
    return shown;
  };

  deepEqual(await walk('Welcome', NO_VALUE), { web: true, email: true, tui: true });

  // Bind the heading as the field binding panel does: one host-local op, saved like any edit.
  equal(await evaluate(`document.querySelector('bp-agility')
    .apply({ op: 'set-block-binding', id: 'h1', field: 'title' })`), true);
  await until(() => api('/api/draft'), ({ section }) => section.blocks[0].binding?.field === 'title');
  await ready();
  // The canvas shows the placeholder; Email and Terminal leave the heading out, and name it among their differences.
  deepEqual(await walk(NO_VALUE, 'Welcome', 'Start with a shape'), { web: true, email: true, tui: true });
  deepEqual(await evaluate(`[...document.querySelectorAll('#mail-preview [role=status]:not(:empty)')]
    .map((note) => note.textContent)`), ['Email preview ready.'], 'the email preview builds the bound page');
  ok((await evaluate(`document.querySelector('#tui-preview [data-slot=agility-surface-differences]').textContent`))
    .includes(`Page title — Page title has no value yet. Readers won’t see it.`), 'Terminal names what is empty');
  const live = await fetch(new URL('/live', server.url)).then((res) => res.text());
  ok(!live.includes('no value yet') && !live.includes('data-block="h1"'), 'the live page leaves it out too');

  await choose('web');
  await evaluate(`{
    const editor = document.querySelector('bp-agility');
    editor.focusBlock('h1');
    for (const key of [' ', 'ArrowRight', 'Enter'])
      document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
  }`);
  await until(() => api('/api/draft'), ({ rev }) => rev === '4');
  await ready();
  equal(await evaluate(`document.querySelector(${JSON.stringify(UNDO)}).title`),
    `Undo: move Heading “${NO_VALUE}” by keyboard`);
  await click(UNDO);
  await until(() => api('/api/draft'), ({ rev }) => rev === '5');
  await ready();

  // Undo unbinds: all three surfaces show the stored words again.
  await click(UNDO);
  await until(() => api('/api/draft'), ({ section }) => section.blocks[0].binding === undefined);
  await ready();
  deepEqual(await walk('Welcome', NO_VALUE), { web: true, email: true, tui: true });
  deepEqual(await evaluate('pageErrors'), []);
});
