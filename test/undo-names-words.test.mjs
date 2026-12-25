// Undo in the bar takes back what its name says, also when the page has steps and a text is open: the open words go
// first, so the name is theirs from the first letter until they are stored or given up. Then it is the step's again.
import { deepEqual, equal, match } from 'node:assert/strict';
import { test } from 'node:test';
import { undoneWords } from '../src/chrome/picture-said.js';
import { view } from '../test-support/held-saves.mjs';
import { file, pictures } from '../test-support/new-picture.mjs';
import { ownPage, settled } from '../test-support/own-page.mjs';

const ADD = 'Undo: add picture', WROTE = 'Undo: what you wrote', EDIT = /^Undo: edit to Paragraph “DraftXY”/;
/** The page with its own look and a step of its own: words in its first text. @param {any} t */
async function edited(t) {
  const own = await ownPage(t, undefined, {}, { sheet: true, header: true }), button = () => own.bar('Undo');
  const [first, text] = own.words();
  await own.write('h1', 'XY');
  await own.s.settle();
  /** Each new name, as a screen reader is told of it. @type {string[]} */ const names = [];
  const seen = new view.MutationObserver((all) => {
    for (const { oldValue } of all) {
      const now = button().getAttribute('aria-description') ?? '';
      if (now !== oldValue && now !== names.at(-1)) names.push(now);
    }
  });
  seen.observe(button(), { attributeFilter: ['aria-description'], attributeOldValue: true });
  t.after(() => seen.disconnect());
  const says = () => button().hasAttribute('data-disabled') ? 'off' : button().title;
  match(says(), EDIT);
  const box = () => /** @type {any} */ (view.document.querySelector('[data-slot=agility-text]'));
  return { ...own, first, text, names, says, box,
    async take() { button().click(); await settled(); },
    /** The text has these words now. @param {string} words */
    async put(words) {
      box().value = words;
      box().dispatchEvent(new view.Event('input', { bubbles: true }));
      await settled();
    } };
}

test('words in an open text: their name, and then the step’s', async (t) => {
  const p = await edited(t);
  await p.write('p1', 'abc', '');
  equal(p.says(), WROTE);
  await p.take();
  deepEqual([p.box().value, p.words()], [p.text, [`${p.first}XY`, p.text, ...p.words().slice(2)]], 'the step stands');
  match(p.says(), EDIT);
  await p.take();
  equal(p.words()[0], p.first);
});

test('the name changes at the first letter, and not again until the text is closed', async (t) => {
  const p = await edited(t);
  await p.write('p1', '', '');
  match(p.says(), EDIT, 'only opened');
  await p.key('Escape');
  deepEqual(p.names, [], 'opened and closed');
  await p.write('p1', 'abcdef', '');
  deepEqual(p.names, [WROTE]);
  await p.key('Escape');
  await p.s.settle();
  match(p.says(), /^Undo: edit to Paragraph “Another/, 'stored, they are a step');
  equal(p.names.at(-1), p.says());
});

test('words taken away by hand, and space alone, leave the step its name', async (t) => {
  const p = await edited(t);
  await p.write('p1', 'a', '');
  equal(p.says(), WROTE);
  await p.put(p.text);
  match(p.says(), EDIT);
  await p.put(`${p.text} `);
  match(p.says(), EDIT);
  await p.take();
  deepEqual(p.words().slice(0, 2), [p.first, p.text], 'and the press takes the step');
});

test('a text that is emptied: Undo gives its words back, and says so', async (t) => {
  const p = await edited(t);
  await p.write('p1', '', '');
  await p.put('');
  equal(p.says(), WROTE);
  await p.take();
  deepEqual(p.words().slice(0, 2), [`${p.first}XY`, p.text]);
  match(p.says(), EDIT);
});

test('a new paragraph below: its words, and then the step', async (t) => {
  const p = await edited(t), ids = p.editor.section.blocks.length;
  await p.write('p1', '', '');
  await p.key('Enter');
  match(p.says(), EDIT, 'nothing is written in it yet');
  await p.type('new');
  equal(p.says(), WROTE);
  await p.take();
  equal(p.editor.section.blocks.length, ids);
  match(p.says(), EDIT);
});

test('a picture on its way goes before the words, and the words before the step', async (t) => {
  const p = await edited(t), q = pictures(t, p), open = q.slow();
  // Pictures are read in turn: one left waiting would hold up the next test's.
  t.after(() => open().catch(() => {}));
  await q.drop('h1', file(), 20);
  await p.write('p1', 'abc', '');
  equal(p.says(), ADD);
  await p.take();
  q.said(undoneWords('shot.png'));
  deepEqual([p.box()?.value, p.says()], [`${p.text}abc`, WROTE]);
  await p.take();
  equal(p.words()[1], p.text);
  match(p.says(), EDIT);
});

test('after Reset the name and the press are still Undo reset’s', async (t) => {
  const p = await edited(t);
  await p.reset();
  await p.s.settle();
  await p.write('p1', 'abc', '');
  equal(p.says(), 'Undo: reset');
  await p.take();
  match(p.question(), /./, 'it asks before the words go');
  await p.say('');
});
