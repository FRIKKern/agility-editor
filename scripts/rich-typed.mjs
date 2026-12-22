// What a writer types is what is saved, character for character, and formatting comes only from Cmd/Ctrl+I and
// Cmd/Ctrl+K. In a real Chrome with the real editor, its own aids switched off. Each case prints what was typed, what
// the page showed and what was saved. It has a CI job of its own while the editor's file is a trial; then it joins the
// other tests as scripts/dev-rich-typed.test.mjs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EDITOR, until } from '../test-support/dev-editor-tab.mjs';
import { CTRL, writing } from '../test-support/rich-writing.mjs';
import { portableParagraph } from '../src/model/paragraph-runs.js';

const WORDS = 'The lamp stands here';
/** Typed before the words. */
const FIRST = ['``` ', '[ ] ', '[] ', '[x] ', '# ', '## ', '- ', '* ', '1. ', '> '];
/** Typed in a new, empty paragraph after them. */
const NEW = ['``` x', '```js x', '[ ] x', '[] x', '# x', '- x', '1. x', '> x', '--- x', '"it" x', '*it* x'];
/** Typed after them. */
const LAST = [' *it* x', ' _it_ x', ' **it** x', ' `it` x', ' ~~it~~ x', ' ==it== x', ' example.com x',
  ' https://example.com x', ' me@example.com x', ' "it" x', ' \'it\' x', ' it\'s x', ' a -- b', ' a --- b', ' a -> b',
  ' a <- b', ' a => b', ' and ... x', ' 1/2 x', ' 2x3 x', ' (c) x', ' (r) x', ' (tm) x', ' +/- x', ' [[it]] x'];
/** Shortcuts the editor or its aids would take, pressed in the middle of the words, then typing. */
const SHIFT = 8, MID = 'The lamp'.length;
/** @type {[string, string, number, boolean, string][]} name, key, modifiers, on a selected word, the words after */
const KEYS = [
  ['bold at the caret', 'b', CTRL, false, 'The lampxy stands here'],
  ['bold on a selected word', 'b', CTRL, true, 'The xy stands here'],
  ['command list', 'p', CTRL, false, 'The lampxy stands here'],
  ['copy of the block', 'd', CTRL, false, 'The lampxy stands here'],
  ['Markdown view', 'm', CTRL | SHIFT, false, 'The lampxy stands here'],
  ['block up', 'ArrowUp', CTRL | SHIFT, false, 'xy stands here'],
  ['block down', 'ArrowDown', CTRL | SHIFT, false, 'The lampxy'],
];

test('typed characters are saved as they were typed', { timeout: 240000 }, async (t) => {
  const page = await writing(t, 1440, 'light', WORDS);
  const { evaluate, press, type, move, open, saved, settled } = page;
  await page.loaded();
  const start = JSON.stringify((await saved()).blocks), count = JSON.parse(start).length;
  /** @type {[string, string, string[]][]} */ const cases = [
    ...FIRST.map((typed) => /** @type {[string, string, string[]]} */ ([typed, 'Home', [typed + WORDS]])),
    ...NEW.map((typed) => /** @type {[string, string, string[]]} */ ([typed, 'Enter', [WORDS, typed]])),
    ...LAST.map((typed) => /** @type {[string, string, string[]]} */ ([typed, 'End', [WORDS + typed]])),
  ];
  /** @param {string} name @param {string} typed @param {unknown[]} want what is saved
   * @param {() => Promise<void>} place @param {unknown} [shown] the words in the open box, the last paragraph */
  const one = (name, typed, want, place, shown = want.at(-1)) => t.test(name, async (s) => {
    await open(3);
    await place();
    await type(typed);
    const page = await evaluate(`[...document.querySelectorAll('.ProseMirror > *')].map((n) => n.innerText)`);
    await press('Escape');
    await until(() => evaluate(`!document.querySelector('.ProseMirror')`), 'the text to close');
    await until(async () => JSON.stringify((await saved()).blocks) !== start, 'the save');
    const { blocks } = await saved();
    await settled(JSON.stringify(blocks));
    // The next case starts from the same page, whatever this one saved.
    for (let now = JSON.stringify(blocks); now !== start; now = JSON.stringify((await saved()).blocks)) {
      const last = now;
      assert.ok(await evaluate(`${EDITOR}.undo()`), 'back to the start');
      await until(async () => JSON.stringify((await saved()).blocks) !== last, 'the undo');
      await settled(JSON.stringify((await saved()).blocks));
    }
    const words = blocks.filter((b) => b.type === 'paragraph').map((b) => b.text ?? b.content);
    s.diagnostic(JSON.stringify({ typed, page, saved: words }));
    assert.deepEqual(words, want);
    assert.deepEqual(page.map((text) => text.trimEnd()), [String(shown).trimEnd()], 'as the page showed');
    assert.equal(blocks.length, count + want.length - 1, 'no block of another kind');
  });
  for (const [typed, key, want] of cases) await one(`${key}, then ${JSON.stringify(typed)}`, typed, want, async () => {
    await move(key === 'Home' ? 'Home' : 'End', 1);
    if (key === 'Enter') await move('Enter', 1);
  });
  for (const [name, key, modifiers, word, want] of KEYS) await one(`${name}, then typing`, 'xy', [want], async () => {
    await move('Home', 1);
    await move('ArrowRight', word ? 'The '.length : MID);
    if (word) await move('ArrowRight', 'lamp'.length, SHIFT);
    await move(key, 1, modifiers);
  });
  const here = async () => { await move('Home', 1); await move('ArrowRight', MID); };
  const kept = 'The lampxy stands here';
  await one('bold twice at the caret, then typing', 'xy', [kept], async () => {
    await here();
    await move('b', 2, CTRL);
  });
  await one('bold on a selected word, then typing after it', 'xy', [kept], async () => {
    await here();
    await move('ArrowLeft', 'lamp'.length, SHIFT);
    await move('b', 1, CTRL);
    await move('ArrowRight', 1);
  });
  await one('italic at the caret, then typing', 'xy', [portableParagraph([{ text: 'The lamp' },
    { text: 'xy', italic: true }, { text: ' stands here' }])], async () => {
    await here();
    await move('i', 1, CTRL);
  }, kept);
});
