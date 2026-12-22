// The Paper app, an embedded editor with the publish panel, in a browser: at 390 px the bar's buttons are one row, at
// 1440 px so are they with what the bar says, and Publish request is there only without the panel.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { test } from 'node:test';
import { paperHandler } from '../examples/paper-consumer/server.mjs';
import { openTab } from '../src/element/chrome-harness.mjs';
import { freePort } from '../test-support/chrome-env.mjs';
import { until } from '../test-support/dev-editor-tab.mjs';
import { findChrome, startTestChrome } from './lib/chrome.mjs';

const EVIDENCE = process.env.AGILITY_EVIDENCE_DIR;
const ROW = `(() => {
  const bar = document.querySelector('bp-agility > [data-slot=agility-bar]');
  const box = (node) => node.getBoundingClientRect(), middle = (node) => box(node).top + box(node).height / 2;
  const parts = [...bar.children].flatMap((node) => getComputedStyle(node).display === 'contents' ? [...node.children]
    : [node]).filter((node) => node.dataset.slot !== 'agility-said' && node.checkVisibility() && box(node).width > 2);
  const said = box(bar.querySelector('[data-slot=agility-said]'));
  return { row: parts.every((node) => Math.abs(middle(node) - middle(parts[0])) < 2), count: parts.length,
    beside: said.top < box(parts[0]).bottom, page: document.documentElement.scrollWidth <= innerWidth,
    pads: ['[aria-label="Screen size"] [value]', 'ui-toolbar [data-slot=button]'].map((part) =>
      getComputedStyle(bar.querySelector(part)).paddingInlineStart) };
})()`;

test('the bar of an embedded editor fits, with and without the publish panel', { skip: !findChrome(), timeout: 120000 },
  async (t) => {
    const server = createServer(paperHandler({}));
    await new Promise((done) => { server.listen(0, '127.0.0.1', () => done(undefined)); });
    t.after(() => { server.closeAllConnections(); server.close(); });
    const port = await freePort();
    await startTestChrome(t, port);
    const tab = await openTab(port), { evaluate, send } = tab;
    t.after(() => tab.close());
    const { port: at } = /** @type {import('node:net').AddressInfo} */ (server.address());
    for (const [width, scheme] of /** @type {const} */ ([[390, 'light'], [390, 'dark'], [1440, 'light']])) {
      // The page before is as ready as the next one, so it is left first (look-tab.mjs).
      await send('Page.navigate', { url: 'about:blank' });
      await until(() => evaluate(`location.href === 'about:blank' && document.readyState === 'complete'`)
        .catch(() => false), 'the page before to be left');
      await send('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 1, mobile: false });
      await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
      const url = `http://127.0.0.1:${at}/`;
      await send('Page.navigate', { url });
      const ready = `location.href === '${url}' && document.readyState === 'complete'
        && document.querySelector('#status')?.dataset.state === 'ready' && !!customElements.get('ui-popover')`;
      await until(() => evaluate(ready).catch(() => false), 'Paper', 30000);
      // Paper without a Barkpark has no panel. This is the one an app would put in.
      await evaluate(`(async () => {
        const { mountAgilityEditor, mountPublishPanel } = await import('@agility/editor');
        document.querySelector('main').replaceChildren();
        window.app = await mountAgilityEditor(document.querySelector('main'));
        window.panel = mountPublishPanel(app, document.querySelector('#publish'));
        await document.fonts.ready;
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      })()`);
      if (EVIDENCE) {
        await mkdir(EVIDENCE, { recursive: true });
        const { data } = await send('Page.captureScreenshot', { format: 'png' });
        await writeFile(join(EVIDENCE, `embed-${width}-${scheme}.png`), Buffer.from(data, 'base64'));
      }
      const { row, count, beside, page, pads } = await evaluate(ROW), name = `${width} ${scheme}`;
      deepEqual({ row, count, page }, { row: true, count: 3, page: true }, `${name}: Screen size, Edit and View`);
      if (width === 1440) ok(beside, `${name}: what the bar says stands beside them`);
      deepEqual(pads, width === 390 ? ['4px', '4px'] : ['12px', '14px'], name);
      const there = `document.querySelector('[data-slot=agility-publish]').checkVisibility()`;
      equal(await evaluate(there), false, name);
      await evaluate('panel.destroy()');
      equal(await evaluate(there), true, `${name}: back without the panel`);
    }
  });
