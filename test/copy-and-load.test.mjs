// Somebody else has saved. Whether Copy my edit is there, what it takes, and whether Load's question says the same: the
// button is there exactly when the copy has something of the author's, and the question offers it for just that
// (docs/TEXT-OWNER.md, "Refused: someone else's version"). Whole, and without a browser.
import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { conflict } from '../test-support/both-saved.mjs';
import { settled } from '../test-support/own-page.mjs';

/** @typedef {Awaited<ReturnType<typeof conflict>>} Page */
const MORE = [{ id: 'f1', type: 'figure', src: '/a.png', alt: 'A shape' }, { id: 'q1', type: 'form', title: 'Ask',
  questions: [{ id: 'a', type: 'text', prompt: 'Your name' }, { id: 'b', type: 'text', prompt: 'Your town' }] }];
const FORM = 'Edit paragraph on “Another paragraph', TARGET = 'Link target on “Welcome”: opening hours';
const GOOD = 'This can’t be undone.', KEEP = 'Press Copy my edit first to keep';
const EMPTIED = ' Not in the copy: what you have emptied in a form or field.';
const PICTURE = ' Not in the copy: the picture from your computer.';

async function fill(/** @type {Page} */ p, /** @type {string} */ id, /** @type {string} */ name, words = '') {
  p.editor.focusBlock(id);
  await settled();
  await p.fill(p.field(name), words);
}

/** What the author has begun, what of it is in the copy (`mine`: the paragraph's name goes on so), and what the bar
 * says besides. @type {[string, (p: Page) => unknown, (mine: string) => string[], string?][]} */
const BEGUN = [
  ['nothing', () => {}, () => []],
  ['words in the form', (p) => p.openForm('In the form'), (mine) => [`${FORM}${mine}”: In the form`]],
  ['both', async (p) => { await p.target(); await p.openForm('In the form'); },
    (mine) => [`${FORM}${mine}”: In the form`, TARGET]],
  ['a form that is emptied', (p) => p.openForm(' '), () => [], EMPTIED],
  ['a refused field, and a question that is emptied',
    async (p) => { await p.target(); await fill(p, 'q1', 'form-label-0'); }, () => [TARGET], EMPTIED],
  ['a picture in a refused address', (p) => fill(p, 'f1', 'src', 'data:image/svg+xml,<svg>'), () => [], PICTURE],
];

/** Load's question. `begun`: something isn't applied; `taken`: the copy has it; `kept`: Undo reset has a page. */
function asks(/** @type {boolean} */ changed, /** @type {boolean} */ begun, /** @type {boolean} */ taken,
  /** @type {boolean} */ kept) {
  const page = begun ? 'the page before Reset' : 'the page from before Reset';
  const all = [changed && 'your unsaved edit', begun && 'words you haven’t applied', kept && page].filter(Boolean);
  if (!all.length) return '';
  const lost = `${all.slice(0, -1).join(', ')}${all.length > 1 ? ' and ' : ''}${all.at(-1)} will be lost.`;
  const what = changed ? taken ? kept ? 'those words too' : 'your words' : all.length > 1 ? 'the edit’s words'
    : 'its words' : kept ? 'those words' : 'them';
  return `${lost[0].toUpperCase()}${lost.slice(1)} ${changed || taken ? `${KEEP} ${what}.` : GOOD}`;
}

/** Each with one state of the page: [with an edit, Undo reset has a page].
 * @type {Record<string, [boolean, boolean]>} */
const PAGES = { nothing: [false, true], 'words in the form': [true, true], both: [false, false],
  'a form that is emptied': [false, false], 'a refused field, and a question that is emptied': [true, false],
  'a picture in a refused address': [true, true] };
for (const [what, begin, copied, besides = ''] of BEGUN) {
  const [changed, kept] = PAGES[what];
  test(`${what}: page ${changed ? 'with an edit' : 'as saved'}${kept ? ', and Undo reset has one' : ''}`, async (t) => {
    const mine = changed ? ' mine' : '', p = await conflict(t, MORE, mine, kept), words = copied(mine);
    await begin(p);
    await settled();
    const there = changed || words.length > 0;
    equal(p.byId('copy-edit').hidden, !there);
    if (there) deepEqual([await p.copy(), p.note()], [[changed && 'Another paragraph mine',
      words.length && ['Not applied:', ...words].join('\n')].filter(Boolean).join('\n\n'), `Copied.${besides}`]);
    await p.press(p.byId('load-newer'));
    equal(p.question(), asks(changed, what !== 'nothing', words.length > 0, kept));
  });
}

test('an Undo reset that is refused leaves the page as saved: only the words in the form are copied', async (t) => {
  const p = await conflict(t, [], null, true);
  equal(p.byId('copy-edit').hidden, true);
  await p.openForm('In the form');
  equal(await p.copy(), 'Not applied:\nEdit paragraph on “Another paragraph”: In the form');
  await p.press(p.byId('load-newer'));
  equal(p.question(), `Words you haven’t applied and the page before Reset will be lost. ${KEEP} those words.`);
});
