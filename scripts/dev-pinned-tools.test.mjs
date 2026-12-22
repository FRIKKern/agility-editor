// + Block, Undo, Redo and Check page stay at the window's top in a long article, in headless Chrome. An author adds a
// heading, a list or a quote after the paragraph they chose without scrolling away and back; the strip covers neither
// the new block nor the panel; at 200 % text it takes at most a fifth of the window. With AGILITY_EVIDENCE_DIR set it
// saves pinned-<what>-<look>.png there.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { lookName } from '../test-support/dev-looks.mjs';
import { ADD, block, EDITOR, writer } from '../test-support/pinned-tools.mjs';
import { findChrome } from './lib/chrome.mjs';

/** @typedef {import('../test-support/dev-looks.mjs').LOOKS[number]} Look */
const skip = !findChrome();

for (const look of /** @type {Look[]} */ ([[1440, 'wide', 'light', 16], [390, 'compact', 'light', 16]])) {
  test(`at ${lookName(look)} five blocks through a long article cost no trip to the top`, {
    skip, timeout: 180000,
  }, async (t) => {
    const me = await writer(t, look), { evaluate, press } = me;
    await evaluate(`(() => { let at = scrollY; window.__moved = 0; addEventListener('scroll', () => {
      window.__moved += Math.abs(scrollY - at); at = scrollY; }); })()`);
    /** @type {string[]} */ const wrong = [];
    let total = 0;
    for (const [after, kind, type] of [['p2-3', 'hea', 'heading'], ['p4-2', 'lis', 'list'], ['p6-3', 'quo', 'quote'],
      ['p8-2', 'hea', 'heading'], ['p9-3', 'lis', 'list']]) {
      await me.choose(after);
      const before = await me.draft();
      await evaluate('window.__moved = 0');
      // The least an author can scroll to reach + Block; nothing where it is in view.
      if (!(await me.see()).tools.add.reach) await evaluate(`document.querySelector(${JSON.stringify(ADD)})
        .scrollIntoView({ block: 'nearest', behavior: 'instant' })`);
      await me.settle();
      await me.click(ADD);
      await me.wait(`!!document.activeElement?.closest('[data-slot=agility-block-palette]')`);
      for (const letter of kind) await press(letter);
      if (type === 'quote') {
        await me.settle();
        const palette = await evaluate(`document.activeElement.closest('ui-popover-content')
          .getBoundingClientRect().top`);
        if (palette < (await me.see()).over) wrong.push(`${after}: the palette lies over the strip, from ${palette}`);
        await me.shot('pinned-palette');
      }
      const { rev } = before;
      await press('Enter');
      await me.wait(`${EDITOR}.rev !== ${JSON.stringify(rev)} && !${EDITOR}.readOnly`);
      await me.settle();
      const now = (await me.draft()).section.blocks, at = now.findIndex((/** @type {any} */ b) => b.id === after);
      const { id } = now[at + 1], seen = await me.see();
      const { top, bottom } = await evaluate(`JSON.parse(JSON.stringify(${block(id)}.getBoundingClientRect()))`);
      const moved = Math.round(await evaluate('window.__moved'));
      total += moved;
      await me.shot(`pinned-added-${type}-${after}`);
      console.log(`COST ${lookName(look)} ${type} after ${after}: 2 clicks, 4 keys, ${moved} px; new block ${
        Math.round(top)}-${Math.round(bottom)}, strip to ${seen.over}, sheet from ${Math.round(seen.end)}`);
      if (now[at + 1].type !== type || now.length !== before.section.blocks.length + 1) wrong.push(`${after}: order`);
      if (top < seen.over || bottom > seen.end + 1) wrong.push(`${after}: the new ${type} is not in view`);
      if (moved > seen.high) wrong.push(`${after}: ${moved} px of scrolling`);
      await press('Escape');
      await me.settle();
    }
    console.log(`COST ${lookName(look)} in all: 10 clicks, 20 keys, ${total} px`);
    equal(wrong.join('\n'), '');
  });
}

for (const look of /** @type {Look[]} */ ([[1440, 'wide', 'light', 16], [1440, 'wide', 'dark', 16],
  [390, 'compact', 'light', 16], [390, 'compact', 'dark', 16], [320, 'compact', 'light', 16],
  [1440, 'compact', 'light', 32], [390, 'compact', 'light', 32], [1900, 'wide', 'light', 16]])) {
  test(`at ${lookName(look)} the strip is low, whole and clear of the panel`, { skip, timeout: 120000 }, async (t) => {
    const me = await writer(t, look);
    await me.shot('pinned-top');
    const start = await me.see();
    equal(start.strip, null, 'the header is still there: no strip');
    await me.choose('p5-3');
    const far = await me.see();
    await me.shot('pinned-far');
    console.log(`STRIP ${lookName(look)} ${JSON.stringify(far)}`);
    ok(far.strip, 'the strip shows');
    ok(far.strip.bottom <= far.high / 5, `it takes ${far.strip.bottom} of ${far.high} px`);
    ok(far.sideways <= 0, 'nothing scrolls sideways');
    const tall = await me.evaluate('document.documentElement.scrollHeight');
    const held = Object.values(far.tools).filter(({ reach }) => reach);
    ok(far.tools.add.reach, '+ Block is in reach');
    if (look[0] >= 390) ok(far.tools.history.reach, 'Undo and Redo are in reach');
    if (look[3] === 16 && look[0] >= 390) ok(far.tools.check.reach, 'Check page is in reach');
    for (const { left, right, top, bottom } of held) {
      ok(left >= far.strip.left + 8 && right <= far.strip.right - 8 && top >= 6 && bottom <= far.strip.bottom - 6);
    }
    held.sort((a, b) => a.left - b.left);
    for (let i = 1; i < held.length; i++) ok(held[i].left >= held[i - 1].right + 8, 'two controls stand apart');
    // From 1820 px the inspector is a column beside this canvas, as high as the window; narrower, a sheet below.
    if (look[0] === 1900) {
      ok(far.inspector.top < far.strip.bottom, 'the inspector is a column here');
      ok(far.strip.right <= far.inspector.left + 1, 'the strip ends where the column starts');
    } else ok(far.inspector.top > far.strip.bottom, 'the sheet is below the strip');
    // Back at the top the header has its own controls again, where they were.
    await me.evaluate("scrollTo({ top: 0, behavior: 'instant' })");
    await me.settle();
    const back = await me.see();
    deepEqual([back.strip, back.tools], [null, start.tools]);
    equal(await me.evaluate('document.documentElement.scrollHeight'), tall, 'the strip changes no height');
  });
}
