// What a writer types is what is saved, character for character, and formatting comes only from Cmd/Ctrl+I and
// Cmd/Ctrl+K. In a real Chrome with the real editor, whose typing rules have no switch yet: until they do, some of
// these fail, in a CI job of their own. Then this joins the other tests as scripts/dev-rich-typed.test.mjs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EDITOR, until } from '../test-support/dev-editor-tab.mjs';
import { writing } from '../test-support/rich-writing.mjs';

const WORDS = 'The lamp stands here';
/** Typed before the words. */
const FIRST = ['``` ', '[ ] ', '[] ', '[x] ', '# ', '## ', '- ', '* ', '1. ', '> '];
/** Typed in a new, empty paragraph after them. */
const NEW = ['``` x', '```js x', '[ ] x', '[] x', '# x', '- x', '1. x', '> x', '--- x', '"it" x', '*it* x'];
/** Typed after them. */
const LAST = [' *it* x', ' _it_ x', ' **it** x', ' `it` x', ' ~~it~~ x', ' ==it== x', ' example.com x',
  ' https://example.com x', ' me@example.com x', ' "it" x', ' \'it\' x', ' it\'s x', ' a -- b', ' a --- b', ' a -> b',
  ' a <- b', ' a => b', ' and ... x', ' 1/2 x', ' 2x3 x', ' (c) x', ' (r) x', ' (tm) x', ' +/- x', ' [[it]] x'];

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
  for (const [typed, key, want] of cases) await t.test(`${key}, then ${JSON.stringify(typed)}`, async () => {
    await open(3);
    await move(key === 'Home' ? 'Home' : 'End', 1);
    if (key === 'Enter') await move('Enter', 1);
    await type(typed);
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
    assert.deepEqual(blocks.filter((b) => b.type === 'paragraph').map((b) => b.text ?? b.content), want);
    assert.equal(blocks.length, count + want.length - 1, 'no block of another kind');
  });
});
