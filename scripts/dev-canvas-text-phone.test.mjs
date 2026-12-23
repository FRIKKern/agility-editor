// View's Test text box at phone width with 200 % text, by keys, with a block selected: the box, its focus ring and
// the list it opens stay inside the window, the box covers nothing (Delete block lay under it at 390), and the chosen
// value shows whole. On main it was 384 px wide from x 24, past 320 and 390. At 1440 it keeps BarkUI's 12 rem.
// With AGILITY_EVIDENCE_DIR set it saves canvas-text-<step>-<look>.png there.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pressWhenStill } from '../test-support/chrome-env.mjs';
import { keepFormOpen } from '../test-support/details.mjs';
import { devLooks, lookName } from '../test-support/dev-looks.mjs';
import { findChrome } from './lib/chrome.mjs';
import { keyboard } from './lib/keyboard-journey.mjs';
import { VIEW } from '../test-support/view-tools.mjs';

/** @type {[number, string, 'light' | 'dark', number][]} */
const PHONES = [[320, 'compact', 'light', 32], [320, 'compact', 'dark', 32], [390, 'compact', 'light', 32],
  [390, 'compact', 'dark', 32]];
const PICK = '[data-slot=agility-viewport-tools] [data-slot=select-trigger]';
const BLOCK = 'bp-agility [data-slot=agility-canvas] [data-slot=agility-block]';
const DELETE = '.inspector ui-button[aria-label="Delete block"] [data-slot=button]';
const q = (/** @type {string} */ selector) => `document.querySelector(${JSON.stringify(selector)})`;
// The ring is BarkUI's box-shadow, 8 px out from the box (base.css), so the box keeps 8 px from each window edge.
const RING = 8;

// The Test text box and its list: their edges, the room past them, and what lies at Delete block's centre.
const READ = `(() => {
  const width = document.documentElement.clientWidth;
  const pick = ${q(PICK)}, box = pick.getBoundingClientRect();
  const list = [...document.querySelectorAll('[data-slot=select-content]')].find((el) => el.checkVisibility());
  const del = ${q(DELETE)}, at = del?.checkVisibility() && del.getBoundingClientRect();
  const over = at && at.bottom > 0 && at.top < innerHeight
    && document.elementFromPoint(at.left + at.width / 2, at.top + at.height / 2);
  const value = pick.querySelector('ui-select-value');
  return { width, left: box.left, right: box.right, focused: document.activeElement === pick,
    ring: pick.matches(':focus-visible'), sideways: document.documentElement.scrollWidth - width,
    list: list && [list.getBoundingClientRect().left, list.getBoundingClientRect().right],
    deleteShown: !!at, underPick: !!over && pick.contains(over),
    value: value.textContent.trim(), cut: value.scrollWidth > value.clientWidth + 0.5 };
})()`;

for (const look of PHONES) {
  test(`at ${lookName(look)} View's Test text box, its ring and its list stay in the window`, {
    skip: !findChrome(), timeout: 120000,
  }, async (t) => {
    const tab = await devLooks(t);
    const { evaluate, wait, still, open, shot } = tab;
    const { press } = keyboard(tab.send);
    // The form open, so that Delete block is up, as a person editing can have it.
    await keepFormOpen(tab);
    await open(look);
    await evaluate(`${q(BLOCK)}.scrollIntoView({ block: 'center' })`);
    await pressWhenStill(tab, BLOCK, { name: 'the first block' });
    await tab.closeText();
    await wait(`!!${q(DELETE)}?.checkVisibility()`);
    // View by keys, then Tab to Test text.
    await evaluate(`${q(VIEW)}.scrollIntoView({ block: 'nearest' }); ${q(VIEW)}.focus()`);
    await press('Enter');
    await wait(`${q(VIEW)}.getAttribute('aria-expanded') === 'true'`);
    for (let i = 0; i < 6 && !(await evaluate(`document.activeElement === ${q(PICK)}`)); i++) await press('Tab');
    await still();
    const focused = await evaluate(READ);
    await shot('canvas-text-focused');
    assert.ok(focused.focused && focused.ring, 'Tab reaches Test text, ringed');
    assert.ok(focused.left >= RING && focused.right <= focused.width - RING,
      `the box and its ring run ${focused.left - RING}–${focused.right + RING} in a ${focused.width} px window`);
    assert.ok(focused.sideways <= 0, `the page scrolls ${focused.sideways} px sideways`);
    assert.ok(!focused.underPick, 'Delete block is not under the Test text box');

    await press('Enter');
    await wait(`!!document.activeElement?.closest('[data-slot=select-content]')`);
    await still();
    const listed = await evaluate(READ);
    await shot('canvas-text-list');
    assert.ok(listed.list && listed.list[0] >= 0 && listed.list[1] <= listed.width,
      `the list runs ${listed.list} in a ${listed.width} px window`);

    await press('ArrowDown');
    await press('Enter');
    await wait(`${q(PICK)}.textContent.includes('Text 40% longer') && document.activeElement === ${q(PICK)}`);
    await still();
    const chosen = await evaluate(READ);
    await shot('canvas-text-chosen');
    assert.ok(chosen.left >= RING && chosen.right <= chosen.width - RING,
      `the chosen box runs ${chosen.left}–${chosen.right} in a ${chosen.width} px window`);
    assert.ok(!chosen.cut, `"${chosen.value}" shows whole`);
    assert.ok(!chosen.underPick, 'Delete block is not under the Test text box');
  });
}

test('at 1440 the Test text box keeps its 12 rem minimum', { skip: !findChrome(), timeout: 120000 }, async (t) => {
  const { evaluate, open } = await devLooks(t);
  await open([1440, 'wide', 'light', 16]);
  await evaluate(`${q(VIEW)}.click()`);
  const [min, rem] = await evaluate(`[getComputedStyle(${q(PICK)}).minWidth,
    parseFloat(getComputedStyle(document.documentElement).fontSize)]`);
  assert.equal(min, `${12 * rem}px`);
});
