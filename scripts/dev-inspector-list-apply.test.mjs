import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { openTab } from '../test-support/details.mjs';
import { freePort, pressWhenStill } from '../test-support/chrome-env.mjs';
import { startDevServer } from './dev.mjs';
import { chromeUp, findChrome, startChrome, stopOwnedChrome } from './lib/chrome.mjs';

const CAPTURES = process.env.AGILITY_LIST_APPLY_CAPTURES;
const PANEL = '[data-slot=agility-block-inspector]';
const STATUS = PANEL + ' [data-slot=agility-block-errors]';
const NOTE = PANEL + ' [data-slot=agility-list-note]';
const APPLY = PANEL + ' ui-button[aria-label="Apply"] [data-slot=button]';
const action = (label) => `${PANEL} ui-button[aria-label="${label}"] [data-slot=button]`;
const item = (label) => `${PANEL} [name=list-item][aria-label="${label}"]`;
const block = (id) => `bp-agility [data-slot=agility-block][data-block-id=${id}]`;
const query = (selector) => `document.querySelector(${JSON.stringify(selector)})`;
const PAINT = 'new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())))';

async function until(read, description) {
  const deadline = performance.now() + 6000;
  do {
    if (await read()) return;
    await setTimeout(50);
  } while (performance.now() < deadline);
  assert.fail(`Timed out waiting for ${description}.`);
}

async function openEditor(t, width) {
  const port = await freePort();
  assert.equal(await chromeUp(port), false);
  const server = await startDevServer(0);
  let pid, tab;
  // Close the tab, the owned Chrome and the server even when a step fails or times out.
  t.after(async () => {
    try { if (tab) await Promise.race([tab.close(), setTimeout(4000, undefined, { ref: false })]); }
    finally {
      try { await stopOwnedChrome(port, pid); }
      finally { await server.close(); }
    }
  });
  const draftUrl = new URL('/api/draft', server.url);
  const draft = () => fetch(draftUrl, { signal: AbortSignal.timeout(4000) }).then((res) => res.json());
  const start = await draft();
  start.section.blocks.push(
    { id: 'list', type: 'list', items: ['Plant seeds', 'Clean tools', 'Water beds'] },
    { id: 'empty', type: 'list', items: [] },
  );
  const { compact, wide } = start.section.layout.frames;
  compact.places.list = { area: [14, 1, 18, 9] };
  wide.places.list = { area: [10, 2, 14, 12] };
  compact.places.empty = { area: [18, 1, 20, 9] };
  wide.places.empty = { area: [14, 2, 16, 12] };
  const body = JSON.stringify(start);
  const seeded = await fetch(draftUrl, { method: 'PUT', body, signal: AbortSignal.timeout(4000) });
  assert.equal(seeded.status, 200);
  pid = await startChrome(port, { signal: t.signal });
  tab = await openTab(port, { timeoutMs: 4000 });
  await tab.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  await tab.send('Emulation.setDeviceMetricsOverride', { width, height: 980, mobile: false, deviceScaleFactor: 1 });
  assert.equal((await tab.send('Page.navigate', { url: server.url })).errorText, undefined);
  const ready = () => until(() => tab.evaluate(`document.readyState === 'complete'
    && ${query('bp-agility')}?.readOnly === false
    && !!document.querySelector('[data-slot=agility-viewport-bar] [data-slot=select-trigger]')`)
    .catch(() => false), 'the editor to become editable');
  await ready();
  return { ...tab, ready, draft };
}

for (const width of [390, 1280]) {
  test(`The List inspector applies on blur, Enter and selection at a ${width} px window`, {
    skip: !findChrome(), timeout: 90000,
  }, async (t) => {
    const { draft, evaluate, ready, send } = await openEditor(t, width);
    const press = async (selector) => {
      await evaluate(`${query(selector)}.scrollIntoView({ block: 'center' })`);
      await pressWhenStill({ evaluate, send }, selector);
    };
    const key = async (name, windowsVirtualKeyCode) => {
      const data = { key: name, code: name, windowsVirtualKeyCode };
      await send('Input.dispatchKeyEvent', { type: 'keyDown', ...data, text: name === 'Enter' ? '\r' : undefined });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', ...data });
    };
    const select = async (id) => {
      await press(block(id));
      const selected = `${query(block(id))}?.getAttribute('aria-selected') === 'true'`;
      await until(() => evaluate(selected), `selection of ${id}`);
      // After a press on the page the panel waits until the mouse is on its way (src/chrome/press-rest.js).
      const { x, y } = await evaluate(`(() => { const r = ${query(block(id))}.getBoundingClientRect();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
      for (const by of [15, 30]) await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x + by, y });
    };
    const type = async (selector, text) => {
      await press(selector);
      await evaluate(`${query(selector)}.select()`);
      if (text) await send('Input.insertText', { text });
      else await key('Backspace', 8);
    };
    const focused = (selector) => evaluate(`document.activeElement === ${query(selector)}`);
    const text = (selector) => evaluate(`${query(selector)}?.textContent ?? ''`);
    const saved = async (id, name, expected) => {
      let last;
      await until(async () => {
        last = (await draft()).section.blocks.find((entry) => entry.id === id)[name];
        return JSON.stringify(last) === JSON.stringify(expected);
      }, `${id} ${name} to save as ${JSON.stringify(expected)}, not ${JSON.stringify(last)}`);
      await ready();
    };
    const media = (value) => send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-color-scheme', value }],
    });
    const shot = async (name) => {
      if (!CAPTURES) return;
      await mkdir(CAPTURES, { recursive: true });
      try {
        for (const scheme of ['light', 'dark']) {
          await media(scheme);
          // The inspector scrolls inside its own region: centre the focused control, or the list, in the window.
          await evaluate(`(async () => {
            await document.fonts.ready;
            const focus = document.activeElement?.closest(${JSON.stringify(PANEL)}) ? document.activeElement : null;
            (focus ?? ${query(PANEL + ' [data-block-type=list]')}).scrollIntoView({ block: 'center' });
            await ${PAINT};
            await Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => null)));
          })()`);
          const { data } = await send('Page.captureScreenshot', { format: 'png' });
          await writeFile(join(CAPTURES, `${name}-${width}-${scheme}.png`), Buffer.from(data, 'base64'));
        }
      } finally { await media('light'); }
    };

    // Tab from an edited item to its row actions applies the edit and keeps focus on Move down.
    await select('list');
    await type(item('Item 1'), 'Plant tomatoes');
    await key('Tab', 9);
    await saved('list', 'items', ['Plant tomatoes', 'Clean tools', 'Water beds']);
    assert.equal(await focused(action('Move down item 1')), true, 'Tab reaches Move down');
    await key('Enter', 13);
    assert.equal(await focused(action('Move down item 2')), true, 'focus follows the moved item');
    await shot('focus-after-move');

    // Enter applies the pending move, then opens a blank item that does not block Apply.
    await press(item('Item 3'));
    await key('Enter', 13);
    await saved('list', 'items', ['Clean tools', 'Plant tomatoes', 'Water beds']);
    assert.equal(await focused(item('Blank item 1')), true, 'Enter focuses the new item');
    assert.match(await text(NOTE), /Blank item 1 is empty, so it will be dropped when the list is applied\./);
    await shot('focus-after-enter');
    await key('Enter', 13);
    assert.equal(await evaluate(`!!${query(item('Blank item 1'))}`), false, 'Enter on the blank item drops it');
    assert.equal(await focused(action('Add item')), true, 'focus moves on to Add item');

    // Remove keeps focus on the next item; a blank item and a removal both apply on leaving the block.
    await press(action('Remove item 1'));
    assert.equal(await focused(item('Item 1')), true, 'focus lands on the next item');
    await shot('focus-after-remove');
    await press(action('Add item'));
    await type(item('Item 2'), 'Water the beds');
    assert.equal(await evaluate(`${query(APPLY)}.hasAttribute('data-disabled')`), false, 'a blank item never blocks');
    await select('h1');
    await saved('list', 'items', ['Plant tomatoes', 'Water the beds']);
    assert.doesNotMatch(await text(STATUS), /wasn’t applied/);

    // The list refuses a start number that is not whole; leaving says which field, and the draft waits.
    await select('list');
    const ordered = `${PANEL} [data-block-type=list] ui-checkbox`;
    await press(ordered);
    await until(() => evaluate(`${query(ordered)}.getAttribute('aria-checked') === 'true'`), 'Ordered checked');
    const startLocked = `${query(PANEL + ' [name=list-start]')}.readOnly`;
    assert.equal(await evaluate(startLocked), false, 'checking Ordered unlocks Start number at once');
    await type(`${PANEL} [name=list-start]`, '1.5');
    const startInvalid = `${query(PANEL + ' [name=list-start]')}.hasAttribute('data-invalid')`;
    assert.equal(await evaluate(startInvalid), true, 'a start number that is not whole is refused');
    await select('h1');
    assert.match(await text(STATUS), /^Your edit to Start number on “.+” wasn’t applied\. /);
    await select('list');
    assert.equal(await evaluate(startInvalid), true, 'the refused draft waits in the inspector');
    await shot('error-start-number');

    await select('empty');
    assert.equal(await evaluate(`document.querySelectorAll(${JSON.stringify(item('Item 1'))}).length`), 0);
    await shot('empty-list');
  });
}

// A finger moves nothing between two taps: the panel comes by itself, once a second tap would be too late.
test('with a finger at 390 px: from an open text a tap on the list, and then on its checkbox', {
  skip: !findChrome(), timeout: 90000,
}, async (t) => {
  const { evaluate, send } = await openEditor(t, 390);
  await send('Emulation.setTouchEmulationEnabled', { enabled: true });
  const tap = async ({ x, y }) => {
    await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  const middle = (selector) => evaluate(`(async () => {
    ${query(selector)}.scrollIntoView({ block: 'center', behavior: 'instant' });
    await ${PAINT};
    const el = ${query(selector)}, r = el.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
    return { x, y, free: el.contains(document.elementFromPoint(x, y)) };
  })()`);
  const words = await middle(block('h1'));
  await tap(words);
  await setTimeout(120); // as a hand does
  await tap(words);
  const TEXT = `document.querySelectorAll('[data-slot=agility-text]').length`;
  await until(() => evaluate(`${TEXT} === 1`), 'the heading to open');
  await tap(await middle(block('list')));
  await until(() => evaluate(`${TEXT} === 0 && ${query(block('list'))}.getAttribute('aria-selected') === 'true'`),
    'the list to be chosen');
  const ordered = `${PANEL} [data-block-type=list] ui-checkbox`;
  let at;
  await until(async () => (at = await middle(ordered)).free, 'the checkbox to come up by itself');
  await tap(at);
  await until(() => evaluate(`${query(ordered)}.getAttribute('aria-checked') === 'true'`), 'Ordered checked');
});
