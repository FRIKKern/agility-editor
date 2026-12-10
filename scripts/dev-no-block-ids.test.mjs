// In the running editor, no surface a reader sees shows a block id: the Web canvas and the live page at 375 and 1280 px
// in light and dark, and the Terminal preview at 80, 100 and 120 columns, for the starting page and for a page with
// every block an author can add. The editor's own panels that list blocks by id are chrome and are not read.
import { deepEqual, equal, fail, ok } from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { openTab } from '../src/element/chrome-harness.mjs';
import { createM1Page } from '../src/model/m1-page.js';
import { freePort } from '../test-support/chrome-env.mjs';
import { everyBlockPage, shownIds } from '../test-support/every-block-page.mjs';
import { prove, startDevServer } from './dev.mjs';
import { findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';

const CAPTURES = process.env.AGILITY_NO_IDS_CAPTURES;
const TUI = '#tui-preview pre';
const CANVAS = 'bp-agility [data-block-id]';
const BARE = {
  'xq-bare-paragraph': 'Paragraph', 'xq-bare-heading': 'Heading', 'xq-bare-callout': 'Callout',
  'xq-bare-quote': 'Quote', 'xq-bare-action': 'Action', 'xq-bare-custom': 'Custom',
  'xq-bare-list': 'List', 'xq-bare-cards': 'Cards',
};

async function until(read, matches) {
  const deadline = Date.now() + 20000;
  for (;;) {
    const value = await read().catch(() => undefined);
    if (matches(value)) return value;
    if (Date.now() >= deadline) fail(`Unexpected value: ${JSON.stringify(value)}`);
    await setTimeout(50);
  }
}

test('no block id shows on Web, live or Terminal for the starting page and every block type', {
  timeout: 240000, skip: !findChrome(),
}, async (t) => {
  const port = await freePort();
  const server = await startDevServer(0);
  let pid, tab;
  t.after(async () => {
    try { await tab?.close(); } finally { await stopOwnedChrome(port, pid); await server.close(); }
  });
  if (CAPTURES) await mkdir(CAPTURES, { recursive: true });
  pid = await startTestChrome(t, port);
  tab = await openTab(port);
  const { send, evaluate, click } = tab;
  const api = async (path, init) => (await fetch(new URL(path, server.url), init)).json();
  const open = async (path, ready) => {
    const url = new URL(path, server.url).href;
    equal((await send('Page.navigate', { url })).errorText, undefined);
    await until(() => evaluate(`location.href === ${JSON.stringify(url)}
      && document.readyState === 'complete' && (${ready})`), Boolean);
  };
  const size = (width) => send('Emulation.setDeviceMetricsOverride',
    { width, height: 1150, deviceScaleFactor: 1, mobile: false });
  const scheme = (theme) => evaluate(`document.documentElement.dataset.colorScheme = '${theme}';
    const editor = document.querySelector('bp-agility');
    if (editor) editor.scheme = '${theme}';`);
  const capture = async (name, selector) => {
    if (!CAPTURES) return;
    if (selector) await evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView()`);
    const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: !selector });
    await writeFile(join(CAPTURES, `${name}.png`), Buffer.from(shot.data, 'base64'));
  };
  const press = async (selector) => {
    await evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({ block: 'center' })`);
    await click(selector);
  };
  /** The words and accessible names a reader meets in `selector`'s elements. */
  const words = (selector) => evaluate(`[...document.querySelectorAll(${JSON.stringify(selector)})]
    .flatMap((node) => [node.innerText, ...[...node.querySelectorAll('*'), node]
      .flatMap((el) => ['aria-label', 'alt', 'title'].map((name) => el.getAttribute(name) ?? ''))]).join('\\n')`);

  const pages = [['start', createM1Page(), []], ['every-block', ...(() => {
    const { section, fields } = everyBlockPage();
    return [section, fields];
  })()]];
  for (const [tag, section, fields] of pages) {
    const ids = section.blocks.map(({ id }) => id);
    const saved = await api('/api/draft', { method: 'PUT', body: JSON.stringify({ section, fields }) });
    ok(!saved.error, saved.error);
    const none = (where, text) => {
      ok(text.trim(), `${where} draws something`);
      deepEqual(shownIds(text, ids), [], `${where} shows no block id`);
    };
    for (const width of [375, 1280]) {
      for (const theme of ['light', 'dark']) {
        const name = `${tag}-${width}-${theme}`;
        await size(width);
        await open('/', `document.querySelectorAll(${JSON.stringify(CANVAS)}).length === ${ids.length}`);
        await scheme(theme);
        none(`Web ${name}`, await words(CANVAS));
        if (tag === 'every-block') {
          for (const [id, label] of Object.entries(BARE)) {
            equal(await evaluate(`document.querySelector('[data-block-id="${id}"]').ariaLabel`), label);
          }
        }
        await capture(`web-${name}`);
        await open('/live', `!!document.querySelector('[data-block]')`);
        await scheme(theme);
        none(`/live ${name}`, await words('body'));
        if (tag === 'every-block') {
          for (const id of Object.keys(BARE)) {
            equal(await evaluate(`document.querySelector('[data-block="${id}"]').innerText`), '', id);
          }
          ok(await evaluate(`!document.querySelector('[data-block="xq-bare-action"]').hasAttribute('href')`));
        }
        await capture(`live-${name}`);
      }
    }
    await size(1280);
    await open('/', `document.querySelectorAll(${JSON.stringify(CANVAS)}).length === ${ids.length}`);
    await press('[data-slot=agility-surface-bar] [value=tui]');
    for (const cols of [80, 100, 120]) {
      await press(`#tui-preview ui-segmented-control-item[value="${cols}"]`);
      const frame = await until(() => evaluate(`document.querySelector('${TUI}')?.innerText`),
        (text) => text?.split('\n')[0]?.length === cols);
      none(`Terminal ${tag} at ${cols}`, `${frame}\n${await words('#tui-preview [data-slot=agility-tui-focus]')}\n${
        await words('#tui-preview [data-slot=agility-surface-differences] li')}`);
      await capture(`terminal-${tag}-${cols}`, '#tui-preview');
    }
  }

  const blank = createM1Page();
  blank.blocks.push({ id: 'blank-note', type: 'callout' }, { id: 'xq-bare-action', type: 'action', href: '/go' });
  blank.layout.frames.wide.places['blank-note'] = { area: [14, 1, 15, 9] };
  blank.layout.frames.wide.places['xq-bare-action'] = { area: [15, 1, 16, 9] };
  blank.layout.frames.compact.places['blank-note'] = { area: [13, 1, 14, 9] };
  blank.layout.frames.compact.places['xq-bare-action'] = { area: [14, 1, 15, 9] };
  const saved = await api('/api/draft', { method: 'PUT', body: JSON.stringify({ section: blank }) });
  ok(!saved.error, saved.error);
  const frames = [{ name: 'phone', w: 375, h: 900 }, { name: 'desktop', w: 1280, h: 900 }];
  const { bundle } = await prove(new URL(server.url).origin, saved, frames, port);
  deepEqual(bundle.diffs.map(({ changed_px }) => changed_px), [0, 0], 'canvas proof excludes editor type names');
});
