// Move up and Move down in a browser: on a phone they are in sight in the panel's line as soon as a block is chosen,
// big enough for a finger, with everything else in the line, and a press moves the block one step. On a wide window
// they are in the line, in one place for every block, and beside the page above Layout. They dim at the first and the
// last block. With AGILITY_EVIDENCE_DIR set it saves <what>-<width>-light.png there.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { EDITOR, keyboard, openEditor, until } from '../test-support/dev-editor-tab.mjs';
import { OPEN_DETAILS } from '../test-support/details.mjs';
import { movePage } from '../test-support/move-page.mjs';
import { findChrome } from './lib/chrome.mjs';
import { reloadAt } from './lib/preview-dock-probes.mjs';

const OPTIONS = { skip: !findChrome(), timeout: 120000 };
/** @param {import('node:test').TestContext} t @param {number} width */
async function open(t, width) {
  const tab = await openEditor(t, width, 'light', (section) => { Object.assign(section, movePage()); },
    process.env.AGILITY_EVIDENCE_DIR);
  return { ...tab, ...keyboard(tab) };
}

const slot = (/** @type {string} */ label) => `document.querySelector('.inspector ui-button[aria-label="${label}"] `
  + "[data-slot=button]')";
/** The top of each block, by its id, from the highest. */
const ORDER = `[...document.querySelectorAll('bp-agility [data-slot=agility-block]')]
  .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top).map((at) => at.dataset.blockId)`;

for (const width of [390, 320]) {
  test(`at ${width} px the arrows are in the line, and move the chosen block`, OPTIONS, async (t) => {
    const { evaluate, click, shot } = await open(t, width);
    await evaluate(`${EDITOR}.select(['p1'])`);
    await shot('moves');
    const boxes = await evaluate(`['Move up', 'Move down', 'Details'].map((label) => {
      const at = document.querySelector('.inspector ui-button[aria-label="' + label + '"] [data-slot=button]');
      const { left, right, top, bottom, width, height } = at.getBoundingClientRect();
      return { label, width, height, whole: left >= 0 && right <= innerWidth && bottom <= innerHeight,
        there: at.contains(document.elementFromPoint((left + right) / 2, (top + bottom) / 2)) }; })`);
    for (const { label, width: wide, height, whole, there } of boxes) {
      ok(wide >= 24 && height >= 24, `${label}: ${wide} × ${height}`);
      deepEqual([whole, there], [true, true], label);
    }
    equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, 'nothing goes out at the side');
    // The name says what the buttons are about, so it is never cut. Paragraph is the longest.
    for (const id of ['h1', 'img', 'a1', 'p1']) {
      await evaluate(`${EDITOR}.select(['${id}'])`);
      const [name, words, room] = await evaluate(`(() => {
        const title = document.getElementById('block-inspector-label'), range = document.createRange();
        range.selectNodeContents(title);
        return [title.textContent, range.getBoundingClientRect().right, title.getBoundingClientRect().right]; })()`);
      t.diagnostic(`${width} ${name}: ends at ${words}, has room to ${room}`);
      ok(words <= room + 0.5, `${name} is whole`);
    }
    const before = await evaluate(ORDER), at = before.indexOf('p1');
    await click('.inspector ui-button[aria-label="Move down"] [data-slot=button]');
    await until(async () => (await evaluate(ORDER)).indexOf('p1') === at + 1, 'the step down');
    await until(() => evaluate(`!${EDITOR}.readOnly
      && !${slot('Move up')}.closest('ui-button').hasAttribute('disabled')`), 'the saved page');
    deepEqual(await evaluate(`${EDITOR}.selected`), ['p1']);
    await click('.inspector ui-button[aria-label="Move up"] [data-slot=button]');
    await until(async () => (await evaluate(ORDER)).join() === before.join(), 'the step up');
  });
}

/** Where the line's buttons stand, and how wide the field beside them is. */
const LINE = `(() => { const field = document.querySelector('.inspector [data-in-line]:not([hidden]) > ui-field');
  return { at: ['Move up', 'Move down', 'Details', 'Layout', 'Delete block'].map((label) => {
    const r = document.querySelector('.inspector ui-button[aria-label="' + label + '"] [data-slot=button]')
      .getBoundingClientRect(); return [r.left, r.top, r.right].map(Math.round); }),
    field: Math.round(field?.getBoundingClientRect().width ?? 0),
    over: document.documentElement.scrollWidth > innerWidth }; })()`;

for (const [width, words] of /** @type {const} */ ([[1440, 'Move up'], [960, 'Move up'], [900, '↑'], [768, '↑']])) {
  test(`at ${width} px they are "${words}" in the line, in the same place for every block`, OPTIONS, async (t) => {
    const { evaluate, shot } = await open(t, width);
    const seen = [];
    for (const id of ['p1', 'img', 'a1', 'h1']) {
      await evaluate(`${EDITOR}.select(['${id}'])`);
      const { at, field, over } = await evaluate(LINE);
      seen.push(at);
      equal(over, false, id);
      t.diagnostic(`${width} ${id}: ${JSON.stringify(at)}, the field ${field} px`);
      await shot(`moves-${id}`);
    }
    for (const at of seen) deepEqual(at, seen[0]);
    equal(await evaluate(`${slot('Move up')}.textContent`), words);
  });
}

test('at 1700 px, beside the page, they are in sight with Layout closed', OPTIONS, async (t) => {
  const { evaluate, shot } = await open(t, 1700);
  await evaluate(`${EDITOR}.select(['p1'])`);
  equal(await evaluate("document.querySelector('.inspector').hasAttribute('data-line')"), false);
  const [up, layout] = await evaluate(`[${slot('Move up')}, ${slot('Layout')}].map((at) =>
    [at.checkVisibility({ visibilityProperty: true }), Math.round(at.getBoundingClientRect().top)])`);
  deepEqual([up[0], layout[0]], [true, true]);
  ok(up[1] < layout[1], 'above Layout');
  equal(await evaluate(`${slot('Layout')}.getAttribute('aria-expanded')`), 'false');
  await shot('moves');
});

test('by key, press after press goes all the way, and the button keeps the focus as it dims', OPTIONS, async (t) => {
  const { evaluate, press } = await open(t, 1440);
  await evaluate(`${EDITOR}.select(['h1'])`);
  const last = (await evaluate(ORDER)).length - 1, down = slot('Move down');
  equal(await evaluate(`${slot('Move up')}.getAttribute('aria-disabled')`), 'true', 'the first block');
  await evaluate(`${down}.focus()`);
  let presses = 0;
  for (; presses < 20 && await evaluate(`${down}.getAttribute('aria-disabled')`) !== 'true'; presses++) {
    const was = (await evaluate(ORDER)).join();
    await press('Enter');
    await until(async () => (await evaluate(ORDER)).join() !== was, `step ${presses + 1}`);
    equal(await evaluate(`document.activeElement === ${down}`), true, `the focus after press ${presses + 1}`);
  }
  equal((await evaluate(ORDER)).indexOf('h1'), last, `${presses} presses`);
  const page = await evaluate(`JSON.stringify(${EDITOR}.section)`);
  await press('Enter');
  await new Promise((done) => setTimeout(done, 200));
  equal(await evaluate(`JSON.stringify(${EDITOR}.section)`), page, 'one press more changes nothing');
  equal(await evaluate(`document.activeElement === ${down}`), true);
});

test('on a phone with 200 % text nothing in the panel is wider than it is', OPTIONS, async (t) => {
  const tab = await open(t, 390), { evaluate, shot } = tab;
  // Under 384 px they are words in the form, one under the other if need be. From there they are arrows in the line.
  for (const width of [320, 360, 384, 390]) {
    const words = width < 384 ? 'Move down' : '↓';
    await reloadAt(tab, width, 844, 32);
    for (const id of ['h1', 'img', 'a1', 'p1']) {
      await evaluate(`${EDITOR}.select(['${id}'])`);
      await evaluate(OPEN_DETAILS);
      const [scroll, client, text, whole] = await evaluate(`(() => {
        const aside = document.querySelector('.inspector'), { left, right } = aside.getBoundingClientRect();
        return [aside.scrollWidth, aside.clientWidth, ${slot('Move down')}.textContent,
          [${slot('Move up')}, ${slot('Move down')}].every((at) => { const r = at.getBoundingClientRect();
            return r.left >= left && r.right <= right && at.scrollWidth <= at.clientWidth; })]; })()`);
      t.diagnostic(`${width} px, 200 %, ${id}: ${scroll} in ${client}`);
      deepEqual([scroll <= client, text, whole], [true, words, true], `${width} px, ${id}`);
    }
    await shot(`moves-large-${width}`);
  }
});
