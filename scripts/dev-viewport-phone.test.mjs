// At 390 x 844 the selected block and the field being edited stay in sight, between the window's top and the inspector
// sheet, when the block is chosen with a finger. Pressed with a mouse it stays where it is, and can be scrolled there.
// View opens as a menu over the canvas, at 390 and 1440: focus goes into it, and Escape or a press outside shuts it.
// Nothing under it moves, but on a phone the bar it is in has room of its own for as long as View is open: the canvas
// goes down by exactly the bar's height, and is back where it was once View is shut.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { openTab } from '../test-support/details.mjs';
import { freePort } from '../test-support/chrome-env.mjs';
import { startDevServer } from './dev.mjs';
import { chromeUp, findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';
import { VIEW } from '../test-support/view-tools.mjs';
import { keyboard } from './lib/keyboard-journey.mjs';

const LAST = `[...document.querySelectorAll('bp-agility [data-slot=agility-canvas] [data-slot=agility-block]')].at(-1)`;

async function until(read, what) {
  for (let attempt = 0; attempt < 200; attempt++) {
    if (await read().catch(() => false)) return;
    await setTimeout(50);
  }
  assert.fail(`Timed out waiting for ${what}.`);
}

// The part of the canvas a person can see: under the window's top and the open tools, over the stuck sheet.
const SIGHT = `(() => {
  const box = (el) => el.getBoundingClientRect();
  const canvas = box(document.querySelector('bp-agility [data-slot=agility-canvas]'));
  const tools = document.querySelector('[data-slot=agility-viewport-tools]');
  const sheet = document.querySelector('.inspector');
  const stuck = getComputedStyle(sheet).position === 'sticky';
  const top = Math.max(0, canvas.top, tools.checkVisibility() ? box(tools).bottom : 0);
  const bottom = Math.min(innerHeight, canvas.bottom, stuck ? box(sheet).top : innerHeight);
  const picked = document.querySelector('[data-slot=agility-block][aria-selected=true]');
  const block = picked && box(picked);
  const field = document.activeElement?.closest('.inspector') && box(document.activeElement);
  const sheetBox = box(sheet);
  return {
    bar: document.querySelector('[data-slot=agility-bar]').offsetHeight,
    room: Math.round(bottom - top), canvasTop: Math.round(canvas.top), canvasHeight: Math.round(canvas.height),
    block: !block || block.top >= top - 1 && block.bottom <= bottom + 1,
    field: !field || field.top >= Math.max(0, sheetBox.top) && field.bottom <= Math.min(innerHeight, sheetBox.bottom),
    expanded: document.querySelector(${JSON.stringify(VIEW)}).getAttribute('aria-expanded'),
    inTools: tools.contains(document.activeElement), onView: document.activeElement?.matches(${JSON.stringify(VIEW)}),
    ring: document.activeElement?.matches(':focus-visible'),
    activeInWindow: (({ top: t, bottom: b }) => t >= 0 && b <= innerHeight)(box(document.activeElement)),
  };
})()`;

test('at 390 px the selected block and its field stay in sight with the sheet and with View open', {
  timeout: 90000, skip: !findChrome(),
}, async (t) => {
  const port = await freePort();
  assert.equal(await chromeUp(port), false);
  const server = await startDevServer(0);
  let pid, tab;
  t.after(async () => {
    try {
      if (tab) await Promise.race([tab.close(), setTimeout(2000, undefined, { ref: false })]);
    } finally {
      try { await stopOwnedChrome(port, pid); } finally { await server.close(); }
    }
  });
  pid = await startTestChrome(t, port);
  tab = await openTab(port);
  const { send, evaluate, click, key } = tab;
  const evidence = process.env.AGILITY_EVIDENCE_DIR;
  const shot = async (name) => {
    if (!evidence) return;
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(evidence, name), Buffer.from(data, 'base64'));
  };
  const frame = () => evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))');
  /** View is shut, and its menu has left the screen: while it fades, what is under it is still covered. */
  const gone = (what) => until(() => evaluate(`${SIGHT}.expanded === 'false'
    && !document.querySelector('[data-slot=agility-viewport-tools]').checkVisibility()`), what);
  /** Presses at a point, as a tap would. */
  const press = async (x, y) => {
    for (const type of ['mousePressed', 'mouseReleased']) {
      await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
    }
  };
  async function load(width, height) {
    const reset = await fetch(new URL('/api/reset', server.url), { method: 'POST' });
    assert.ok(reset.ok, `could not reset the draft (HTTP ${reset.status})`);
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    assert.equal((await send('Page.navigate', { url: server.url })).errorText, undefined);
    await until(() => evaluate(`document.readyState === 'complete' && document.fonts.status === 'loaded'
      && document.querySelector('bp-agility')?.readOnly === false && !!document.querySelector(${JSON.stringify(VIEW)})
      && !!${LAST}`), 'the editor');
    await frame();
  }

  await load(390, 844);
  // Empty state: nothing selected. Width's tools open over the canvas, under the bar, which has its own room now.
  const rest = await evaluate(SIGHT);
  assert.equal(rest.expanded, 'false');
  await click(VIEW);
  await frame();
  const empty = await evaluate(SIGHT);
  assert.deepEqual([empty.expanded, empty.canvasTop, empty.inTools], ['true', rest.canvasTop + empty.bar, true],
    'opening View makes room for the bar and nothing more, and focus goes into its tools');
  await shot('390-empty-view.png');
  await press(200, 800);
  await gone('a press outside to fold the tools');
  await until(() => evaluate(`${SIGHT}.canvasTop === ${rest.canvasTop}`), 'the canvas to be back where it was');

  // The last block: the page scrolls it clear of the sheet, and the field being edited shows in the sheet.
  await evaluate(`${LAST}.scrollIntoView({ block: 'end' })`);
  await frame();
  const middle = () => evaluate(`(({ x, y, width, height }) => ({ x: x + width / 2, y: y + height / 2 }))(
    ${LAST}.getBoundingClientRect())`);
  const chosen = () => until(() => evaluate(`${LAST}.getAttribute('aria-selected') === 'true'
    && getComputedStyle(document.querySelector('.inspector')).position === 'sticky'`), 'the sheet');
  await send('Emulation.setTouchEmulationEnabled', { enabled: true });
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [await middle()] });
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await chosen();
  await frame();
  const sheet = await evaluate(SIGHT);
  // A short article can fit entirely in less than half the viewport. In that case every row must be visible.
  assert.ok(sheet.room >= Math.min(844 / 2, sheet.canvasHeight), `the sheet leaves ${sheet.room} px of canvas`);
  assert.ok(sheet.block, 'the selected block is in sight above the sheet');
  await evaluate(`[...document.querySelectorAll('.inspector :is(input, textarea):not([readonly])')]
    .filter((node) => node.checkVisibility()).at(-1).focus()`);
  await frame();
  assert.deepEqual([(await evaluate(SIGHT)).field, (await evaluate(SIGHT)).block], [true, true],
    'the field being edited and the block are both in sight');
  await shot('390-sheet-field.png');
  await send('Emulation.setTouchEmulationEnabled', { enabled: false });

  // A window as narrow on a computer: what is pressed with a mouse stays under it, and scrolls clear of the sheet.
  await load(390, 844);
  await evaluate(`${LAST}.scrollIntoView({ block: 'end' })`);
  await frame();
  const at = await middle();
  await press(at.x, at.y);
  await chosen();
  await frame();
  assert.deepEqual(await middle(), at, 'a press with the mouse leaves the page where it was');
  await shot('390-mouse.png');
  const under = await evaluate(`Math.ceil(${LAST}.getBoundingClientRect().bottom
    - document.querySelector('.inspector').getBoundingClientRect().top)`);
  t.diagnostic(`pressed with a mouse at 390 px: ${under} px of the last block are under the sheet`);
  const wheel = { type: 'mouseWheel', x: 200, y: 300, deltaX: 0, deltaY: under };
  if (under > 0) await send('Input.dispatchMouseEvent', wheel);
  await until(() => evaluate(`${SIGHT}.block`), 'the block that was pressed to scroll clear of the sheet');

  // View is at the top of the editor: scroll up to it, as a person would, and open it with the keyboard.
  await evaluate(`document.querySelector(${JSON.stringify(VIEW)}).scrollIntoView({ block: 'nearest' })`);
  await evaluate(`document.querySelector(${JSON.stringify(VIEW)}).focus()`);
  await keyboard(send).press('Enter');
  await until(() => evaluate(`${SIGHT}.expanded === 'true'`), 'View to open');
  await frame();
  const view = await evaluate(SIGHT);
  assert.deepEqual([view.inTools, view.ring, view.activeInWindow], [true, true, true], 'focus shows in the tools');
  await shot('390-view-open.png');

  // Escape closes the innermost thing first: an open list, then the tools.
  const item = `document.querySelector('[data-slot=agility-viewport-tools] [data-slot=select-item][value=rtl]')`;
  const trigger = '[data-slot=agility-viewport-tools] [data-slot=select-trigger]';
  const inList = `!!document.activeElement?.closest('[data-slot=select-content]')`;
  await click(trigger);
  // Wait for focus in the list, not only for the list to show, so a slow machine presses Escape in it.
  await until(() => evaluate(`!!${item}?.checkVisibility() && ${inList}`), 'the list to open with focus in it');
  // An Escape from the open list's trigger, as when focus has not reached the list yet, leaves the tools open.
  await evaluate(`document.querySelector(${JSON.stringify(trigger)})
    .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))`);
  await frame();
  assert.equal((await evaluate(SIGHT)).expanded, 'true', 'Escape on the open list\'s trigger leaves the tools open');
  if (await evaluate(`!!${item}?.checkVisibility()`)) await key('Escape');
  await until(() => evaluate(`!${item}?.checkVisibility()`), 'the list to close');
  assert.equal((await evaluate(SIGHT)).expanded, 'true', 'Escape in the open list closes only the list');
  await key('Escape');
  await gone('Escape to fold the tools');
  const shut = await evaluate(SIGHT);
  assert.deepEqual([shut.expanded, shut.onView, shut.ring, shut.activeInWindow], ['false', true, true, true],
    'Escape folds the tools and focus returns to View, in sight');

  // At 1440 it is the same menu: shut, over the canvas when open, and shut again by a press outside.
  await load(1440, 900);
  const still = await evaluate(SIGHT);
  assert.equal(still.expanded, 'false');
  await click(VIEW);
  await frame();
  assert.deepEqual([(await evaluate(SIGHT)).expanded, (await evaluate(SIGHT)).canvasTop], ['true', still.canvasTop]);
  await press(1300, 880);
  await gone('a press outside to fold them at 1440 px too');
});
