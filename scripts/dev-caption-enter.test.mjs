// A picture's caption or a button's words, Enter, a sentence, by keyboard only in headless Chrome: the new paragraph is
// in sight right below, every letter lands in it and is stored, at 1440 and 390.
// With AGILITY_EVIDENCE_DIR set it saves caption-enter-<block>-<width>-<scheme>.png there.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { EDITOR, keyboard, openEditor, until } from '../test-support/dev-editor-tab.mjs';
import { findChrome } from './lib/chrome.mjs';

const SENTENCE = 'Seen from the pier.';
const RECTS = (/** @type {string} */ id, /** @type {string} */ words) => `(() => {
  const box = document.activeElement.getBoundingClientRect(), seen = document.elementFromPoint(box.x + 4, box.y + 4);
  return { left: box.left,
    above: document.querySelector('[data-block-id=${id}] ${words}').getBoundingClientRect().bottom,
    top: box.top, width: box.width, height: box.height, seen: seen === document.activeElement,
    wide: document.documentElement.scrollWidth <= innerWidth }; })()`;

for (const [width, scheme] of /** @type {const} */ ([[1440, 'light'], [390, 'dark']])) {
  for (const [id, words, field] of [['img', 'figcaption', 'caption'], ['a1', 'a', 'label']]) {
    test(`${field}, ${width}: Enter, and a sentence below`, { skip: !findChrome(), timeout: 90000 }, async (t) => {
      const tab = await openEditor(t, width, scheme, undefined, process.env.AGILITY_EVIDENCE_DIR);
      const { evaluate, draft, shot } = tab, { press } = keyboard(tab);
      const before = (await draft()).section.blocks, at = before.findIndex((/** @type {any} */ b) => b.id === id);
      await evaluate(`${EDITOR}.focusBlock('${id}')`);
      await press('Enter');
      await until(() => evaluate(`document.activeElement.localName === 'textarea'`), 'the words open');
      for (const letter of '!') await press(letter);
      await press('Enter');
      await until(() => evaluate(`document.activeElement.matches('textarea[data-draft]')`), 'a new paragraph');
      for (const letter of SENTENCE) await press(letter);
      const { left, above, top, seen, wide, ...size } = await evaluate(RECTS(id, words));
      ok(top >= above - 1 && size.width > 100 && size.height > 10, JSON.stringify({ above, top, ...size }));
      deepEqual({ seen, wide }, { seen: true, wide: true });
      await shot(`caption-enter-${id}`);
      await press('Escape');
      await until(async () => (await draft()).section.blocks.length === before.length + 1, 'the paragraph is stored');
      const { blocks } = (await draft()).section;
      equal(blocks[at][field], `${before[at][field]}!`);
      deepEqual([blocks[at + 1].type, blocks[at + 1].text], ['paragraph', SENTENCE]);
      const stands = await evaluate(`document.querySelector('[data-block-id="${blocks[at + 1].id}"] p')
        .getBoundingClientRect().left`);
      ok(Math.abs(left - stands) <= 0.5, `written at ${left}, and it stands at ${stands}`);
    });
  }
}
