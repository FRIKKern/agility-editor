// + Block beside Block content, in a long article in headless Chrome: five blocks cost no trip to the top, each lands
// after the chosen block and is chosen and in view, the palette is the header's and fits a phone with large text, and
// the panel is one line under the page. With AGILITY_EVIDENCE_DIR set it saves panel-add-<what>-<look>.png there.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { author, block, box, EDITOR, PALETTE, PANEL, TOP } from '../test-support/article-author.mjs';
import { DETAILS } from '../test-support/details.mjs';
import { lookName } from '../test-support/dev-looks.mjs';
import { findChrome } from './lib/chrome.mjs';

/** @typedef {import('../test-support/dev-looks.mjs').LOOKS[number]} Look */
const skip = !findChrome();
const CONTENT = `document.querySelector('${PALETTE}').closest('[data-slot=popover-content]')`;

for (const look of /** @type {Look[]} */ ([[1440, 'wide', 'light', 16], [390, 'compact', 'light', 16]])) {
  test(`at ${lookName(look)} five blocks through a long article cost no trip to the top`, {
    skip, timeout: 180000,
  }, async (t) => {
    const me = await author(t, look), { evaluate, press } = me;
    await evaluate(`(() => { let at = scrollY; window.__moved = 0; addEventListener('scroll', () => {
      window.__moved += Math.abs(scrollY - at); at = scrollY; }); })()`);
    /** @type {string[]} */ const wrong = [];
    let total = 0;
    for (const [after, kind, type] of [['p2-3', 'hea', 'heading'], ['p4-2', 'lis', 'list'], ['p6-3', 'quo', 'quote'],
      ['p8-2', 'hea', 'heading'], ['p9-3', 'lis', 'list']]) {
      await me.choose(after);
      const { rev, section: { blocks: { length } } } = await me.draft();
      await evaluate('window.__moved = 0');
      await me.openWith(PANEL);
      await me.type(kind);
      await press('Enter');
      await me.saved(rev);
      await me.settle();
      const added = await me.after(after), moved = Math.round(await evaluate('window.__moved'));
      const { top, bottom } = await evaluate(box(block(added.id)));
      const end = await evaluate(`document.querySelector('.inspector').getBoundingClientRect().top`);
      total += moved;
      console.log(`COST ${lookName(look)} ${type} after ${after}: 2 clicks, 5 keys, ${moved} px; new block ${
        Math.round(top)}-${Math.round(bottom)}, panel from ${Math.round(end)}`);
      await me.shot(`panel-add-${type}-${after}`);
      if (added.type !== type || (await me.draft()).section.blocks.length !== length + 1) wrong.push(`${after}: order`);
      if (await evaluate(`${EDITOR}.selected.join()`) !== added.id) wrong.push(`${after}: the new block isn't chosen`);
      if (top < 0 || bottom > end + 1) wrong.push(`${after}: the new ${type} is not in view`);
      if (moved > 900) wrong.push(`${after}: ${moved} px of scrolling`);
      await press('Escape');
      await me.settle();
    }
    console.log(`COST ${lookName(look)} in all: 10 clicks, 25 keys, ${total} px`);
    equal(wrong.join('\n'), '');
  });
}

for (const look of /** @type {Look[]} */ ([[1440, 'wide', 'light', 16], [1440, 'wide', 'dark', 16],
  [390, 'compact', 'light', 16], [390, 'compact', 'dark', 16], [390, 'compact', 'light', 32],
  [320, 'compact', 'light', 16], [320, 'compact', 'light', 32], [1900, 'wide', 'light', 16]])) {
  test(`at ${lookName(look)} the button and its palette fit, and the panel is one line`, {
    skip, timeout: 120000,
  }, async (t) => {
    const me = await author(t, look), { evaluate } = me, scale = look[3] / 16;
    await me.choose('p5-3');
    await me.shot('panel-add-closed');
    const panel = await evaluate(`(() => {
      const title = document.getElementById('block-inspector-label'), range = document.createRange();
      range.selectNodeContents(title);
      const words = range.getBoundingClientRect(), button = document.querySelector('${PANEL}');
      const { left, right, top, bottom, width, height } = button.getBoundingClientRect();
      const field = title.closest('.panel').querySelector('[data-block-type]:not([hidden])').getBoundingClientRect();
      const line = title.getBoundingClientRect();
      return { heading: line.right, words: words.right, start: field.top, under: line.bottom,
        high: title.closest('.inspector').getBoundingClientRect().height,
        left, right, top, bottom, width, height,
        text: button.textContent, wide: document.documentElement.clientWidth,
        sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth };
    })()`);
    console.log(`PANEL ${lookName(look)} ${JSON.stringify(panel)}`);
    // Under the page it is one line: a button, half a rem over and under it, and the edge. With large text on a phone
    // the name stands on a row over it. In the column the fields start right under the button.
    const under = look[0] < 1660, two = look[0] / look[3] < 17;
    const off = under ? panel.high - (two ? 88 : 52) * scale - 1 : panel.start - panel.bottom - 8 * scale;
    ok(Math.abs(off) <= 1, `${under ? 'one line' : 'the fields right under the button'}: ${off} px off`);
    ok((two ? panel.top >= panel.under : panel.left >= panel.heading + 4) && panel.right <= panel.wide - 4,
      `the button is ${two ? 'under' : 'beside'} the heading, whole`);
    ok(panel.words <= panel.heading + 0.5, 'the heading is whole');
    if (under) {
      const read = async (/** @type {string[]} */ ...ids) => {
        await evaluate(`${EDITOR}.select(${JSON.stringify(ids)})`);
        await me.settle();
        return evaluate(`(() => { const box = (at) => document.querySelector(at).getBoundingClientRect();
          return { high: Math.round(box('.inspector').height),
            buttons: ['${PANEL}', '${DETAILS}'].map(box).map(({ left, top }) => [left, top]) }; })()`);
      };
      const first = await read('p5-3'), none = await read(), both = await read('p5-3', 'p5-4');
      console.log(`HEIGHTS ${lookName(look)} none, two, one: ${none.high}, ${both.high}, ${first.high}`);
      equal(both.high, first.high, 'as high with two blocks as with one');
      // With large text on a phone the words for nothing chosen need no row for a name, and the page gets the room.
      ok(two ? none.high < first.high : none.high === first.high, `with nothing chosen: ${none.high} px`);
      deepEqual((await read('p5-3')).buttons, first.buttons, 'the buttons come back on the same px');
      await me.choose('p5-3');
    }
    ok(Math.abs(panel.height - 36 * scale) <= 0.5 && panel.width >= 24, `as high as the others: ${panel.height} px`);
    ok(panel.sideways <= 0, 'nothing scrolls sideways');
    const y = await evaluate('scrollY');
    await me.openWith(PANEL);
    await me.settle();
    await me.shot('panel-add-open');
    const open = await evaluate(`(() => { const { left, right, top, bottom } = ${CONTENT}.getBoundingClientRect();
      const filter = document.activeElement.getBoundingClientRect();
      return { left, right, top, bottom, filter: [filter.top, filter.bottom], high: innerHeight, y: scrollY }; })()`);
    console.log(`PALETTE ${lookName(look)} ${JSON.stringify(open)}`);
    ok(open.left >= 0 && open.right <= panel.wide && open.top >= 0 && open.bottom <= open.high, 'whole in the window');
    ok(open.bottom - open.top >= 200, `there is room to choose in: ${open.bottom - open.top} px`);
    ok(open.filter[0] >= open.top && open.filter[1] <= open.bottom, 'the filter shows');
    equal(open.y, y, 'the page stands still');
    // Opened and closed, the button looks as it did.
    await me.press('Escape');
    await me.settle();
    const { width, height } = await evaluate(box(`document.querySelector('${PANEL}')`));
    equal(`${width} × ${height}`, `${panel.width} × ${panel.height}`);
    await me.openWith(PANEL);
    // The last layout can be reached and pressed.
    const last = `${PALETTE} li:last-child [data-slot=button]`;
    const at = await evaluate(`(() => { const all = document.querySelectorAll('${last}'), el = all[all.length - 1];
      el.scrollIntoView({ block: 'nearest' }); const r = el.getBoundingClientRect();
      return [(r.left + r.right) / 2, (r.top + r.bottom) / 2, el.contains(document.elementFromPoint(
        (r.left + r.right) / 2, (r.top + r.bottom) / 2))]; })()`);
    ok(at[2], 'the last layout can be pressed');
    const { rev } = await me.draft();
    await me.mouse(at[0], at[1]);
    await me.saved(rev);
    ok((await me.after('p5-3')).id !== 'p5-4', 'it lands after the chosen block');
    ok(await evaluate(`document.querySelector('${TOP}') !== null`));
  });
}

test('an Undo by keys that takes the chosen block away closes the palette opened for it', {
  skip, timeout: 60000,
}, async (t) => {
  const me = await author(t, [1440, 'wide', 'light', 16]), { evaluate, press, wait } = me;
  // Added from the header with no block chosen, so an Undo goes back to none.
  equal(await evaluate(`${EDITOR}.selected.length`), 0);
  await me.openWith(TOP);
  await me.type('hea');
  const { rev, section: { blocks: { length } } } = await me.draft();
  await press('Enter');
  await me.saved(rev);
  await me.settle();
  // The new heading is open for typing, and the panel is away until its text is closed (panel-away.js).
  await me.closeText();
  await me.settle();
  await me.openWith(PANEL);
  // From the filter to a button: in a text box the keys are the box's own Undo.
  for (let i = 0; i < 4 && await evaluate("document.activeElement.localName === 'input'"); i++) await press('Tab');
  ok(await evaluate(`!!document.activeElement?.closest('${PALETTE}')`), 'focus is on a block to add');
  const added = (await me.draft()).rev;
  await press('z', 2);
  await wait(`${EDITOR}.rev !== ${JSON.stringify(added)} && !${EDITOR}.readOnly`);
  await me.settle();
  const left = await evaluate(`({ chosen: ${EDITOR}.selected.length, button: document.querySelector('${PANEL}')
    .checkVisibility(), palette: document.querySelector('${PALETTE}').checkVisibility(),
    focus: document.activeElement.outerHTML.slice(0, 90) })`);
  console.log(`UNDONE ${JSON.stringify(left)}`);
  equal((await me.draft()).section.blocks.length, length, 'the added block is gone');
  deepEqual([left.chosen, left.button, left.palette], [0, false, false], 'no block, no button and no palette');
  ok(!left.focus.startsWith('<body'), 'focus is somewhere');
});
