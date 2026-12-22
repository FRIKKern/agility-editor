import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { freePort, openTab } from '../src/element/chrome-harness.mjs';
import { keyboard, until } from '../test-support/dev-editor-tab.mjs';
import { prove, startDevServer } from './dev.mjs';
import { findChrome, startTestChrome } from './lib/chrome.mjs';

const CHECK = '#check button';
const NOTE = '[data-slot=agility-publish] small';
const LINK = 'textarea[name=href]';
const RESULT = '#proof-status';
const ERROR = 'ui-field:has(textarea[name=href]) ui-field-error';
const TARGET = '#assembly-instructions-and-maintenance-for-the-adjustable-desk-lamp';
const DIR = process.env.AGILITY_LINK_HEADER_CAPTURES;
const q = (selector) => `document.querySelector(${JSON.stringify(selector)})`;
// Page coordinates: Check page moves focus to the Proof result and scrolls it into view, which moves nothing.
const positions = `[...document.querySelectorAll('.top :is(a, button, [data-slot=button], [role=radio])')]
  .filter((control) => control.getClientRects().length)
  .map((control) => {
    const { left, top } = control.getBoundingClientRect();
    return [control.textContent.trim(), left + scrollX, top + scrollY];
  })`;
// + Block and Check page are held in the strip at the window's top once the page has scrolled down (pinned-tools.js).
const HELD = ['Check page', '+ Block'];
const held = `(() => {
  const box = (node) => node.getBoundingClientRect(), strip = ${q('[data-slot=agility-pinned-bar]')};
  if (!strip?.checkVisibility()) return null;
  const add = box(${q('[data-slot=agility-block-popover] ui-popover-trigger button')}), check = box(${q(CHECK)});
  const { left, right, top, bottom } = box(strip);
  return { start: add.left - left, end: right - check.right,
    centred: [add, check].map((r) => Math.abs(r.top + r.bottom - top - bottom) <= 2), top };
})()`;
const focusRing = (selector) => `document.activeElement === ${q(selector)} && ${q(selector)}.matches(':focus-visible')
  && getComputedStyle(${q(selector)}).boxShadow !== 'none'`;

test('the Publish request reason keeps the header still and Link URL shows the whole wrapped value', {
  timeout: 180000,
}, async (t) => {
  assert.ok(findChrome(), 'Chrome is required to measure the editor layout');
  const port = await freePort();
  assert.ok(port > 18000);
  const server = await startDevServer(0, (origin, draft) => prove(origin, draft, undefined, port));
  let tab;
  t.after(async () => {
    try { await tab?.close(); } finally { await server.close(); }
  });
  assert.ok(await startTestChrome(t, port), 'the test owns Chrome');
  tab = await openTab(port);
  const { click, evaluate, send } = tab;
  const { press } = keyboard(tab);
  const wait = (expression, label) => until(() => evaluate(expression).catch(() => false), label);
  const draftUrl = new URL('/api/draft', server.url);
  const draft = () => fetch(draftUrl).then((response) => response.json());
  const start = await draft();
  const action = start.section.blocks.find((block) => block.type === 'action');
  action.href = TARGET;
  // A skipped heading level makes Check page replace the first reason with a longer one.
  start.section.blocks.find((block) => block.type === 'heading').level = 3;
  const actionSelector = `bp-agility [data-block-id="${action.id}"]`;

  for (const [width, height] of [[1440, 900], [390, 844]]) {
    for (const scheme of ['light', 'dark']) {
      const at = `${width}×${height} ${scheme}`;
      const shot = async (name) => {
        if (!DIR) return;
        await evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))');
        const { data } = await send('Page.captureScreenshot', { format: 'png' });
        await writeFile(join(DIR, `${name}-${width}-${scheme}.png`), Buffer.from(data, 'base64'));
      };
      await fetch(new URL('/api/reset', server.url), { method: 'POST' });
      assert.equal((await fetch(draftUrl, {
        method: 'PUT', body: JSON.stringify({ section: start.section }),
      })).status, 200);
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
      await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
      assert.equal((await send('Page.navigate', { url: server.url })).errorText, undefined);
      await wait(`document.readyState === 'complete' && ${q('bp-agility')}?.readOnly === false
        && !${q('#check')}.hasAttribute('disabled') && ${q(NOTE)}?.textContent === 'Run Check page first'
        && !${q('[data-slot=agility-surface-parity]')}?.hasAttribute('aria-busy')`, 'ready');
      await evaluate('document.fonts.ready');

      await t.test(`${at} header`, async () => {
        await evaluate(`${q('.top a[href="/live"]')}.focus()`);
        await press('Tab');
        assert.ok(await evaluate(focusRing(CHECK)), 'Tab reaches Check page with a visible ring');
        const before = await evaluate(positions);
        const names = before.map(([name]) => name);
        const controls = ['Live page', 'Check page', 'Publish request', 'More', 'Web', 'Email', 'Terminal', '+ Block'];
        for (const name of controls) {
          assert.ok(names.includes(name), `header positions include ${name}: ${names.join(', ')}`);
        }
        await shot('header-before');
        await press('Enter');
        await wait(`${q(NOTE)}.textContent.startsWith('Fix the issue')`, 'a blocked publish request');
        const after = await evaluate(positions);
        t.diagnostic(`${at}: header (left, top) before ${JSON.stringify(before)}, after ${JSON.stringify(after)}`);
        await shot('header-after');
        const still = (list) => list.filter(([name]) => !HELD.includes(name));
        assert.equal(still(before).length, before.length - HELD.length);
        assert.deepEqual(still(after), still(before), 'every header control the strip does not hold stays put');
        assert.deepEqual(await evaluate(held), { start: 16, end: 16, centred: [true, true], top: 0 },
          '+ Block and Check page stand at the two ends of the strip');
        assert.ok(await evaluate(`document.activeElement === ${q(RESULT)} && ${q(RESULT)}.matches(':focus-visible')
          && getComputedStyle(${q(RESULT)}).outlineStyle !== 'none'`), 'the Proof result takes focus with its ring');
        assert.equal(await evaluate('document.documentElement.scrollWidth'), width);
        if (width === 390) {
          const lines = await evaluate(`(() => {
            const range = new Range();
            range.selectNodeContents(${q(NOTE)});
            return range.getClientRects().length;
          })()`);
          assert.ok(lines > 1, 'the longer reason wraps at 390px');
        }
        await evaluate("scrollTo({ top: 0, behavior: 'instant' })");
        await wait(`!${q('[data-slot=agility-pinned-bar]')}.checkVisibility()`, 'the strip to let go');
        assert.deepEqual(await evaluate(positions), before, 'back at the top every header control is where it was');
      });

      await t.test(`${at} Link URL`, async () => {
        await evaluate(`${q(actionSelector)}.scrollIntoView({ block: 'center' })`);
        await click(actionSelector);
        await wait(`${q(LINK)}?.checkVisibility() && ${q(LINK)}.value === ${JSON.stringify(TARGET)}`, 'Link URL');
        await evaluate(`${q('input[name=label][aria-label="Link text"]')}.focus()`);
        await press('Tab');
        assert.ok(await evaluate(focusRing(LINK)), 'Tab reaches Link URL with a visible ring');
        const [client, scroll] = await evaluate(`[${q(LINK)}.clientHeight, ${q(LINK)}.scrollHeight]`);
        t.diagnostic(`${at}: Link URL clientHeight ${client}px, scrollHeight ${scroll}px`);
        await shot('link-long');
        assert.equal(client, scroll, 'the wrapped Link URL fits in the field');

        const next = TARGET + '-guide';
        await evaluate(`${q(LINK)}.setSelectionRange(${TARGET.length}, ${TARGET.length})`);
        await send('Input.insertText', { text: '-guide' });
        await press('Enter');
        await until(async () => (await draft()).section.blocks.some((block) => block.href === next), 'Enter saves URL');
        await wait(`${q('bp-agility')}.readOnly === false && !${q(LINK)}.readOnly`, 'the save unlocks Link URL');
        assert.ok(await evaluate(focusRing(LINK)), 'Enter keeps focus in Link URL');
        assert.equal(await evaluate(`${q(LINK)}.value`), next);
        await evaluate(`${q(LINK)}.select()`);
        const backspace = { key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 };
        await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...backspace });
        await send('Input.dispatchKeyEvent', { type: 'keyUp', ...backspace });
        await wait(`${q(ERROR)}.checkVisibility()`, 'the empty Link URL error');
        assert.equal(await evaluate(`${q(ERROR)}.textContent`), 'Link URL cannot be empty.');
        assert.ok(await evaluate(focusRing(LINK)), 'the invalid field still shows its focus ring');
        await evaluate(`${q(ERROR)}.scrollIntoView({ block: 'center' })`);
        await shot('link-empty');
      });
      await evaluate('sessionStorage.clear()');
    }
  }
});
