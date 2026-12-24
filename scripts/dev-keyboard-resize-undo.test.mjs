import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ALT, EDITOR, SHIFT, keyboard, openEditor, until } from '../test-support/dev-editor-tab.mjs';

const CANVAS = '[data-slot=agility-canvas]';
const BLOCKS = `[...document.querySelectorAll('bp-agility ${CANVAS} > [data-block-id]')]`;
const AREAS = `Object.fromEntries(${BLOCKS}.map(node => [node.dataset.blockId, node.dataset.area]))`;
const undo = `document.querySelector('.top ui-button[aria-label=Undo] [data-slot=button]')`;
const focus = 'document.activeElement?.dataset.blockId';
const NOTE = `${EDITOR}.querySelector('[data-slot=agility-key-note]')?.textContent`;

function fixture(section) {
  section.blocks = [
    { type: 'heading', id: 'h1', level: 1, heading: 'Welcome' },
    { type: 'paragraph', id: 'p1', text: 'The next row' },
  ];
  for (const { cols, places } of Object.values(section.layout.frames)) {
    const split = Math.floor(cols / 2) + 1;
    delete places.img;
    delete places.a1;
    places.h1 = { area: [1, 1, 5, split] };
    places.p1 = { area: [5, split, 7, cols + 1] };
  }
}

for (const [width, frame] of /** @type {const} */ ([[390, 'compact'], [1280, 'wide']])) {
  for (const scheme of /** @type {const} */ (['light', 'dark'])) {
    test(`three keyboard resizes are one undo at ${width} in ${scheme}`, { timeout: 90000 }, async (t) => {
      const tab = await openEditor(t, width, scheme, fixture, process.env.AGILITY_RESIZE_EVIDENCE_DIR);
      const { evaluate, send, shot } = tab;
      const { press } = keyboard(tab);
      assert.deepEqual(await evaluate(`[innerWidth, matchMedia('(prefers-color-scheme: ${scheme})').matches]`),
        [width, true]);
      await evaluate(`${EDITOR}.frame = '${frame}'; ${EDITOR}.focusBlock('h1');
        document.querySelector('${CANVAS}').scrollIntoView({ block: 'center' }); true`);
      const before = await tab.draft(), start = await evaluate(AREAS);
      assert.equal(await evaluate(focus), 'h1');
      await evaluate('window.resizeTarget = document.activeElement');
      await shot('01-before');

      // Keep both modifiers down across three separate arrow presses.
      const key = (type, key, code, modifiers) => send('Input.dispatchKeyEvent', { type, key, code, modifiers });
      await key('rawKeyDown', 'Alt', 'AltLeft', ALT);
      await key('rawKeyDown', 'Shift', 'ShiftLeft', ALT | SHIFT);
      for (let i = 1; i <= 3; i++) {
        await key('rawKeyDown', 'ArrowUp', 'ArrowUp', ALT | SHIFT);
        await key('keyUp', 'ArrowUp', 'ArrowUp', ALT | SHIFT);
        assert.equal(await evaluate('document.activeElement === window.resizeTarget'), true);
        const preview = await evaluate(AREAS);
        assert.equal(preview.h1.split(',')[2], String(5 - i));
        assert.equal(preview.p1, start.p1, 'vacant rows are closed on release');
      }
      assert.equal((await tab.draft()).rev, before.rev, 'the preview sends no save');
      await key('keyUp', 'Shift', 'ShiftLeft', ALT);
      await key('keyUp', 'Alt', 'AltLeft', 0);
      const settled = (offset) => until(() =>
        evaluate(`!${EDITOR}.readOnly && ${EDITOR}.rev === '${Number(before.rev) + offset}'`), 'the revision to save');
      await settled(1);
      const after = structuredClone(before.section);
      const { h1, p1 } = after.layout.frames[frame].places;
      h1.area[2] = 2;
      p1.area[0] = 2;
      p1.area[2] = 4;
      assert.deepEqual((await tab.draft()).section, after);
      assert.equal(await evaluate(`${undo}.title`), 'Undo: resize Heading “Welcome”');
      assert.equal(await evaluate(focus), 'h1');
      await shot('02-after-three');

      await press('z', 2);
      await settled(2);
      assert.deepEqual((await tab.draft()).section, before.section);
      assert.deepEqual(await evaluate(AREAS), start);
      assert.equal(await evaluate(`${undo}.title`), 'Undo');
      assert.equal(await evaluate(`${EDITOR}.redoTitle()`), 'Redo Resized Heading “Welcome”');
      assert.equal(await evaluate(focus), 'h1');
      assert.equal(await evaluate(NOTE), 'Undid: resized Heading “Welcome”.', 'the polite note says the step');
      await shot('03-after-undo');
      await press('z', 2 | SHIFT);
      await settled(3);
      assert.equal(await evaluate(NOTE), 'Redid: resized Heading “Welcome”.');
      assert.equal(await evaluate(focus), 'h1');
    });
  }
}

test('moving focus to another block commits the open keyboard gesture', { timeout: 90000 }, async (t) => {
  const tab = await openEditor(t, 1280, 'light', fixture);
  const { evaluate, send } = tab;
  const { press } = keyboard(tab);
  const { rev } = await tab.draft();
  await evaluate(`${EDITOR}.focusBlock('h1')`);
  await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'ArrowUp', code: 'ArrowUp', modifiers: ALT | SHIFT });
  assert.equal(await evaluate(`${EDITOR}.rev`), rev);
  await press('ArrowDown');
  assert.equal(await evaluate(focus), 'p1');
  assert.equal(await evaluate(`${EDITOR}.rev`), String(Number(rev) + 1));
  assert.equal(await evaluate(`${undo}.title`), 'Undo: resize Heading “Welcome”');
});
