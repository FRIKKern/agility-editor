// An app says no to an author's words, and puts in another page while the text is open. The bar says that the text is
// gone only when the page surely hasn't got it, also when the author writes on, and quotes what the author must write
// again. Without a browser.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { portableParagraph } from '@agility/editor';
import { later, slow } from '../test-support/slow-app.mjs';

const TEXT = 'Another paragraph', ALL = `${TEXT}!`;
const GONE = 'The text it was in is gone.', CLOSED = 'The text was no longer open.';

/** What can be seen in the bar of lost words. @param {any} me @returns {string[]} */
const bar = (me) => [...me.editor.querySelectorAll('[data-slot=agility-said-line] > div')]
  .filter((/** @type {HTMLElement} */ at) => !at.closest('[hidden]'))
  .map((/** @type {HTMLElement} */ at) => at.textContent.trim()).filter((said) => said.startsWith('Not saved: '));

/** p1 gets a letter, and the app says no to it. @param {any} t */
async function refused(t) {
  const me = await slow(t);
  await me.open('p1');
  await me.type('!');
  await me.key('Escape');
  me.fail('no');
  for (let i = 0; i < 5 && me.waiting(); i++) { await me.answer(); await later(); }
  me.fail('');
  equal(me.waiting(), 0, 'nothing is asked any more');
  deepEqual([me.boxes(), bar(me)], [[ALL], []], 'the words are in the box, and nothing is lost yet');
  return me;
}

const rich = portableParagraph([{ text: TEXT, italic: true }]), HEADING = { type: 'heading', level: 2, heading: TEXT };
const PICTURE = { type: 'figure', src: 'https://a.example/a.png', alt: 'A pier' };
/** The block p1 in the page that comes: none, or what it is there.
 * @type {[string, Record<string, any> | null, string, string][]} */
const PAGES = [
  ['the same page again', { type: 'paragraph', text: TEXT }, '!', CLOSED],
  ['the text with other words', { type: 'paragraph', text: 'Theirs' }, ALL, CLOSED],
  ['the text without words', { type: 'paragraph', text: '' }, ALL, CLOSED],
  ['the text as a heading', HEADING, '!', CLOSED],
  // These take no words on the canvas.
  ['the text in italics', { type: 'paragraph', content: rich }, '!', CLOSED],
  ['the text filled from a field', { type: 'paragraph', text: TEXT, binding: { field: 'intro', mode: 'text' } }, ALL,
    CLOSED],
  ['the text as a callout', { type: 'callout', text: TEXT }, '!', CLOSED],
  ['the text as a callout with a title', { type: 'callout', title: 'Note', text: TEXT }, '!', CLOSED],
  ['the text as a heading in italics', { ...HEADING, heading: rich }, '!', CLOSED],
  ['the text as a quote in italics', { type: 'quote', content: rich }, '!', CLOSED],
  // It can be the text with other words, and nobody can tell. So it isn't called gone, and all of it is quoted, not
  // less what the other block says.
  ['the text as a list', { type: 'list', items: [TEXT] }, ALL, CLOSED],
  ['a heading with the same id and more words', { ...HEADING, heading: `${TEXT} here` }, ALL, CLOSED],
  ['a heading with the same id and a number', { ...HEADING, heading: 42 }, ALL, CLOSED],
  ['a picture with the same id and other words', { ...PICTURE, caption: 'Another' }, ALL, CLOSED],
  ['a button with the same id', { type: 'action', label: 'Another', href: '/go' }, ALL, CLOSED],
  // Nothing of the text is there.
  ['a page without the text', null, ALL, GONE],
  ['a picture with the same id and no words', PICTURE, ALL, GONE],
];
for (const [what, block, letters, why] of PAGES) for (const locked of [false, true]) {
  test(`the app puts in ${what}${locked ? ', locked' : ''}`, async (t) => {
    const me = await refused(t), { section } = me.editor;
    t.after(() => { me.editor.readOnly = false; });
    if (locked) me.editor.readOnly = true;
    me.editor.section = { ...section, blocks: [section.blocks[0], ...block ? [{ id: 'p1', ...block }] : []] };
    await later(60);
    equal(me.editor.section.blocks[1]?.type, block?.type, 'the page is in');
    deepEqual([me.boxes(), bar(me)], [[], [`Not saved: “${letters}”. ${why}`]]);
  });
}

test('the words that were lost stand in a callout in the page that comes: they aren’t called lost', async (t) => {
  const me = await refused(t), { section } = me.editor;
  me.editor.section = { ...section, blocks: [section.blocks[0], { id: 'p1', type: 'callout', text: ALL }] };
  await later(60);
  deepEqual([me.boxes(), bar(me)], [[], []]);
});

/** A step that nobody is asked about. @param {any} me @param {any} op */
async function step(me, op) {
  me.editor.accept = null;
  ok(me.editor.apply(op, 'Changed'));
  await later(60);
}
/** p1 is taken out, and put in as another kind of block. @param {any} me @param {Record<string, any>} block */
async function turns(me, block) {
  await step(me, { op: 'remove-block', id: 'p1' });
  await step(me, { op: 'insert-after', afterId: 'h1', block: { id: 'p1', ...block } });
}
const told = (/** @type {string} */ why) => [`Not saved: “!”. ${why}`];

test('the text comes as a heading, and the author writes on in it: it is still there', async (t) => {
  const me = await refused(t), { section } = me.editor;
  me.editor.section = { ...section, blocks: [section.blocks[0], { id: 'p1', ...HEADING }] };
  await later(60);
  deepEqual(bar(me), told(CLOSED));
  await me.open('p1');
  await me.type(' now');
  await me.key('Escape');
  await me.all();
  await later(60);
  deepEqual([me.texts(), bar(me)], [['Draft', `${TEXT} now`], told(CLOSED)]);
});

test('the text is deleted, comes back with Undo, and is a heading with new words: it is still there', async (t) => {
  const me = await refused(t);
  await step(me, { op: 'remove-block', id: 'p1' });
  deepEqual(bar(me), told(GONE));
  me.undo();
  await later(60);
  deepEqual(bar(me), told(CLOSED));
  await turns(me, HEADING);
  deepEqual(bar(me), told(CLOSED));
  await step(me, { op: 'patch-block', id: 'p1', set: { heading: 'Quite other words' } });
  deepEqual(bar(me), told(CLOSED));
  for (const side of /** @type {const} */ (['undo', 'redo'])) {
    me[side]();
    await later(60);
    deepEqual(bar(me), told(CLOSED), side);
  }
});

test('the text comes back, becomes a callout and gets new words: it is gone only when that is deleted', async (t) => {
  const me = await refused(t), { section } = me.editor;
  me.editor.section = { ...section };
  await later(60);
  await turns(me, { type: 'callout', text: TEXT });
  deepEqual(bar(me), told(CLOSED));
  await step(me, { op: 'patch-block', id: 'p1', set: { text: 'New' } });
  deepEqual(bar(me), told(CLOSED));
  await step(me, { op: 'remove-block', id: 'p1' });
  deepEqual(bar(me), told(GONE));
});
