// The note beside the page, on keys and moves (../src/element/key-note.js), never lies over what the page says of
// saving, or over Reset's line, wherever the page is scrolled.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clearAnywhere, open, options, REASON } from '../test-support/save-words.mjs';
import { ALT } from '../test-support/text-owner-author.mjs';

/** A heading, and more under it than the window has room for. */
const ARTICLE = [{ id: 'h1', type: 'heading', level: 2, heading: 'Oil for the lamp that stands by the window' },
  ...Array.from({ length: 9 }, (_, i) => ({ id: `p${i + 1}`, type: 'paragraph',
    text: `${i + 1}. The lamp stands by the window and burns until the oil is gone. `.repeat(5).trim() }))];
const NOTE = `(() => { const note = document.querySelector('[data-slot=agility-key-note]');
  return { text: note.textContent, shown: note.getBoundingClientRect().width > 2 }; })()`;
const HINT = /goes on in a paragraph below/;
const refused = { how: 422, body: { error: `${REASON} ${REASON} ${REASON}` } };
/** @param {any} a @param {RegExp} words @param {string} name */
async function noteClear(a, words, name) {
  await a.evaluate('scrollTo(0, 0)');
  await a.react(300);
  const { text, shown } = await a.evaluate(NOTE);
  assert.match(text, words);
  assert.equal(shown, true, 'the note is in sight');
  await clearAnywhere(a, name);
}

for (const [width, px] of [[1440, 16], [768, 16], [390, 16], [1440, 32], [768, 32], [390, 32]]) {
  const at = `at ${width} with ${px} px text`;
  test(`a heading’s hint stands clear of a refusal, ${at}`, options, async (t) => {
    const a = await open(t, width, px, ARTICLE);
    a.server.answer(refused);
    await a.write(' More');
    await a.rest();
    await a.open('h1');
    await noteClear(a, HINT, 'hint-and-refusal');
  });

  test(`the words after a move stand clear of a refusal, ${at}`, options, async (t) => {
    const a = await open(t, width, px, ARTICLE);
    a.server.answer(refused);
    await a.pressOn(a.block('h1'), 1, 5);
    for (const key of ['ArrowDown', 'ArrowUp']) {
      await a.press(key, ALT);
      await a.rest();
    }
    await noteClear(a, /^Moved/, 'move-and-refusal');
  });

  test(`a heading’s hint stands clear of the line that Undo starts over, ${at}`, options, async (t) => {
    const a = await open(t, width, px, ARTICLE);
    await a.write(' Mine');
    await a.rest();
    await a.server.elsewhere((section) => { section.blocks[2].text = 'From someone else.'; });
    await a.reload();
    assert.match(await a.evaluate(`document.querySelector('#reset-status').textContent`), /^Undo starts over/);
    await a.open('h1');
    await noteClear(a, HINT, 'hint-and-reset-line');
  });

  test(`a heading’s hint stands clear of what must be fixed, ${at}`, options, async (t) => {
    const a = await open(t, width, px, ARTICLE);
    a.server.answer({ change: (draft) => { draft.toFix = { text: 'The picture has no description.', blocks: [] }; } });
    await a.write(' More');
    await a.rest();
    await a.open('h1');
    await noteClear(a, HINT, 'hint-and-to-fix');
  });
}
