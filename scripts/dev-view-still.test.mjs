// Nothing in the editor's bar or in View's menu moves when something in the menu is switched on, in headless Chrome
// against the dev server at 390 and 1440, light and dark: the author's next press lands where they aim. The button
// says what is on, the first alone on a phone. The menu stands under its button, and the page under it stays where it
// was. The bar stays at the window's top when the page scrolls, also over a canvas wider than the window.
// With AGILITY_EVIDENCE_DIR set it saves view-<step>-<look>.png there.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { devLooks, lookName } from '../test-support/dev-looks.mjs';
import { openView, VIEW } from '../test-support/view-tools.mjs';
import { findChrome } from './lib/chrome.mjs';

/** @type {[number, string, 'light' | 'dark', number][]} */
const LOOKS = [[390, 'compact', 'light', 16], [390, 'compact', 'dark', 16], [1440, 'wide', 'light', 16],
  [1440, 'wide', 'dark', 16]];
const q = (/** @type {string} */ selector) => `document.querySelector(${JSON.stringify(selector)})`;
const MENU = '[data-slot=agility-view] [data-slot=popover-content]';
const item = (/** @type {string} */ name, /** @type {string} */ value) =>
  `[data-slot=agility-view] [aria-label="${name}"] [value="${value}"]`;
// Where each control stands. View's own button may grow at its end, so only its start counts.
const PLACES = `[...document.querySelectorAll('[data-slot=agility-bar] :is([role=radio], [data-slot=select-trigger], '
  + '[data-slot=button]), .top :is(button, [role=radio])')].filter((node) => node.checkVisibility()).map((node) => {
    const { left, top, right } = node.getBoundingClientRect(), view = node.matches(${JSON.stringify(VIEW)});
    return [view ? 'View' : node.textContent.trim() || node.id, left, top, ...view ? [] : [right]].join(' '); })`;

for (const look of LOOKS) {
  test(`nothing in the bar or in View's menu moves when something is switched on at ${lookName(look)}`, {
    skip: !findChrome(), timeout: 120000,
  }, async (t) => {
    const { evaluate, click, wait, still, open, shot } = await devLooks(t);
    const phone = look[0] < 600;
    await open(look);
    const top = await evaluate(`${q('[data-slot=agility-canvas]')}.getBoundingClientRect().top`);
    await openView({ evaluate, click });
    await still();
    const at = await evaluate(`(() => { const menu = ${q(MENU)}.getBoundingClientRect(),
      view = ${q(VIEW)}.getBoundingClientRect(); return [menu.left - view.left, menu.top - view.bottom]; })()`);
    assert.ok(Math.abs(at[0]) < 1 || phone && at[0] < 0, `the menu starts under its button, ${at}`);
    assert.ok(at[1] >= 0 && at[1] <= 12, `and right below it, ${at}`);
    assert.equal(await evaluate(`${q('[data-slot=agility-canvas]')}.getBoundingClientRect().top`), top);
    const before = await evaluate(PLACES);
    await shot('view-open');
    // A phone's Compact page keeps its layout: 430 px is one of its widths.
    const width = phone ? '430' : '768';
    for (const [name, value, said] of [['Grid guides', 'on', 'View: grid'],
      ['Preview width', width, `View: ${width} px${phone ? '' : ', grid'}`]]) {
      await click(item(name, value));
      await wait(`${q(VIEW)}.textContent === ${JSON.stringify(said)}`);
      await still();
      assert.deepEqual(await evaluate(PLACES), before, `${name} ${value}`);
      assert.equal(await evaluate(`${q(item(name, value))}.getAttribute('aria-checked')`), 'true');
      await shot(`view-${value}`);
    }
  });
}

test('the bar stays at the window\'s top over a page wider than the window, at the same place', {
  skip: !findChrome(), timeout: 120000,
}, async (t) => {
  const { evaluate, click, wait, still, open } = await devLooks(t);
  await open([390, 'compact', 'light', 16]);
  const bar = `(() => { const { left, top, right } = ${q('[data-slot=agility-bar]')}.getBoundingClientRect();
    return [left, top, right]; })()`;
  const rest = await evaluate(bar);
  await click('[data-slot=agility-bar] > [data-slot=segmented-control] [value=wide]');
  await wait(`${q('bp-agility')}.frame === 'wide'`);
  await still();
  assert.deepEqual(await evaluate(bar), rest, 'the wide page moves nothing in the bar');
  await evaluate('scrollTo(0, 250)');
  await still();
  assert.deepEqual(await evaluate(bar), [rest[0], 0, rest[2]]);
  await evaluate('scrollTo(0, 0)');
  await still();
  assert.deepEqual(await evaluate(bar), rest);
});
