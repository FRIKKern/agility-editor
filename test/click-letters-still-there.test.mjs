// The author clicks in a text and types while an app takes its time to answer, and the app puts in another page before
// the text opens. The bar says that the text is gone only when the page surely hasn't got it, and quotes every
// letter, so that they can be written again. Without a browser.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { portableParagraph } from '@agility/editor';
import { sentAs } from '../src/canvas/words-went.js';
import { settle, textGone } from '../src/element/clicks-left.js';
import { open } from '../test-support/clicks-out.mjs';
import { later } from '../test-support/slow-app.mjs';

const TEXT = 'Another paragraph', CAPTION = 'By the pier';
const GONE = 'The text it was for is gone.', CLOSED = 'The text was no longer open.';
const FIRST = { id: 'h1', type: 'paragraph', text: 'Draft' };
const PICTURE = { type: 'figure', src: 'https://a.example/a.png', alt: 'A pier' };
const said = (/** @type {string} */ why) => `Not written: “ab”. ${why}`;

/** `ab` is typed right after a click in p1, and the app puts in a page where p1 is `block`, or isn't there.
 * @param {any} t @param {Record<string, any>} was p1 as it was clicked @param {Record<string, any> | null} block
 * @param {{ out?: boolean, locked?: boolean }} [how] `out`: the author has gone on to a field outside the page */
async function comes(t, was, block, { out = true, locked = false } = {}) {
  const me = await open(t, [FIRST, { id: 'p1', ...was }]);
  t.after(() => { me.editor.readOnly = false; });
  await me.click('h1', '!');
  await me.click('p1', 'ab');
  if (out) await me.out();
  equal(me.waiting(), 1, 'the app has not answered for the first letter');
  if (locked) me.editor.readOnly = true;
  const { section } = me.editor;
  me.editor.section = { ...section, blocks: [section.blocks[0], ...block ? [{ id: 'p1', ...block }] : []] };
  await me.all(35);
  equal(me.editor.section.blocks[1]?.type, block?.type, 'the page is in');
  return me;
}

const P = { type: 'paragraph', text: TEXT }, C = { ...PICTURE, caption: CAPTION };
const rich = portableParagraph([{ text: TEXT, italic: true }]), HEADING = { type: 'heading', level: 2, heading: TEXT };
/** p1 as it was clicked, and in the page that comes.
 * @type {[string, Record<string, any>, Record<string, any> | null, string][]} */
const PAGES = [
  ['the same page again', P, P, CLOSED],
  ['the text with other words', P, { type: 'paragraph', text: 'Theirs' }, CLOSED],
  ['the text without words', P, { type: 'paragraph', text: '' }, CLOSED],
  ['the text as a heading', P, HEADING, CLOSED],
  // These take no words on the canvas.
  ['the text in italics', P, { type: 'paragraph', content: rich }, CLOSED],
  ['the text filled from a field', P, { ...P, binding: { field: 'intro', mode: 'text' } }, CLOSED],
  ['the picture with its caption', C, C, CLOSED],
  ['the text as a callout', P, { type: 'callout', text: TEXT }, CLOSED],
  ['the text as a heading in italics', P, { ...HEADING, heading: rich }, CLOSED],
  ['the text as a quote in italics', P, { type: 'quote', content: rich }, CLOSED],
  // It can be the text with other words, and nobody can tell.
  ['a heading with the same id and other words', P, { ...HEADING, heading: 'Theirs' }, CLOSED],
  ['a picture with the same id and other words', P, { ...PICTURE, caption: 'Another' }, CLOSED],
  ['a button with the same id', P, { type: 'action', label: 'Another', href: '/go' }, CLOSED],
  // The text is surely gone.
  ['a page without the text', P, null, GONE],
  ['a picture with the same id and no words', P, PICTURE, GONE],
  ['the picture without its caption', C, PICTURE, GONE],
];
for (const [what, was, block, why] of PAGES) for (const locked of [false, true]) {
  test(`the app puts in ${what}${locked ? ', locked' : ''}`, async (t) => {
    const me = await comes(t, was, block, { locked });
    ok(me.note().endsWith(said(why)), me.note());
    equal(me.note().split('Not written').length, 2, 'and once');
    deepEqual(me.boxes(), []);
  });
}

for (const [block, why] of /** @type {[typeof P | null, string][]} */ ([[P, CLOSED], [null, GONE]])) {
  test(`the author is still in the page, and the text is ${block ? '' : 'not '}in the one that comes`, async (t) => {
    const me = await comes(t, P, block, { out: false });
    ok(me.said().includes(said(why)), me.said());
  });
}

test('the text is deleted in the page that came, and Undo brings it back: the bar says what is true', async (t) => {
  const me = await comes(t, P, P);
  ok(me.note().endsWith(said(CLOSED)), me.note());
  me.editor.accept = null;
  ok(me.editor.apply({ op: 'remove-block', id: 'p1' }, 'Deleted'));
  await later(60);
  ok(me.note().endsWith(said(GONE)), me.note());
  me.undo();
  await later(60);
  ok(me.note().endsWith(said(CLOSED)), me.note());
});

test('the text becomes a heading and gets other words: it is still there', async (t) => {
  const me = await comes(t, P, P);
  me.editor.accept = null;
  ok(me.editor.apply({ op: 'remove-block', id: 'p1' }, 'Deleted'));
  ok(me.editor.apply({ op: 'insert-after', afterId: 'h1', block: { id: 'p1', ...HEADING } }, 'Added'));
  ok(me.editor.apply({ op: 'patch-block', id: 'p1', set: { heading: 'Quite other words' } }, 'Changed'));
  await later(60);
  ok(me.note().endsWith(said(CLOSED)), me.note());
});

test('the caption is in the page that comes, and is emptied there: it isn’t called gone', async (t) => {
  const me = await comes(t, C, C);
  me.editor.accept = null;
  ok(me.editor.apply({ op: 'patch-block', id: 'p1', set: { caption: '' } }, 'Changed'));
  await later(60);
  ok(me.note().endsWith(said(CLOSED)), me.note());
});

/** The page as the app has it now. @param {any[]} blocks @returns {any} */
const page = (blocks) => ({ rawSection: { blocks }, hasBlock: (/** @type {string} */ id) =>
  blocks.some((at) => at.id === id) });

test('a heading became two texts, and the second was clicked: the first is another text', () => {
  const box = /** @type {any} */ ({ isConnected: false }), words = 'Draft\nNew';
  sentAs(box, ['Draft', 'New'], ['h1', 'n1']);
  const press = /** @type {any} */ ({ id: 'h1', box, words, at: words.length, letters: 'ab' });
  settle([press]);
  deepEqual([press.id, press.words, press.at], ['n1', 'New', 3]);
  equal(textGone(page([{ id: 'n1', type: 'paragraph', text: 'Theirs' }]), press)[0], said(CLOSED));
  equal(textGone(page([{ id: 'h1', type: 'heading', level: 1, heading: 'Draft' }]), press)[0], said(GONE));
});

test('a new paragraph that never got a block is gone, also when the block above it is there', () => {
  const box = /** @type {any} */ ({ isConnected: false });
  const press = /** @type {any} */ ({ id: 'h1', draft: true, box, words: '', at: 0, letters: 'ab' });
  settle([press]);
  equal(press.id, '');
  equal(textGone(page([FIRST]), press)[0], said(GONE));
});
