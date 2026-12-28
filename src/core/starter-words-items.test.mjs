// A list item keeps its starter words when the author checks it: its plain text is then stored in an object. Only the
// items a reader sees as a list's own count, and lists inside lists and rich text do not (docs/FAULTS.md, 131).
import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { itemDraft, writeItem } from './list-content.js';
import { planMailPreview } from './mail-preview.js';
import { starterNotes, starterWords } from './starter-words.js';

const STARTER = 'Second point';
/** @param {unknown} items @param {object} [more] */
const list = (items, more) => ({ id: 'l', type: 'list', task: true, items, ...more });
/** The item as the panel stores it when only its check changes. @param {unknown} stored @param {boolean} checked */
const mark = (stored, checked) => {
  const draft = itemDraft(stored);
  return writeItem(draft, draft.text, checked);
};
/** The note of a list whose first item says `first`. @param {string} first @param {object} [field] */
const note = (first, field) => ({ blockId: 'l', alone: `List “${first}” still says its starter words.`,
  item: `List “${first}”`, words: true, objectOnly: true, fix: undefined, fieldIndex: undefined, ...field });
const SECOND = { objectOnly: false, fix: 'list-item', fieldIndex: 1 };
const NESTED = { text: 'Pack', children: [{ type: 'list', items: [STARTER] }] };
/** What the check could look up in its own finds. */
const KEYS = ['nested', 'plain'];

test('a task keeps its starter note when the author checks it, and when they uncheck it', () => {
  const done = mark(STARTER, true), open = mark(done, false);
  deepEqual([done, open], [{ text: STARTER, checked: true }, { text: STARTER, checked: false }]);
  deepEqual(starterNotes([list(['Milk', STARTER, 'Bread'])]), [note('Milk', SECOND)]);
  for (const item of [done, open]) {
    deepEqual(starterNotes([list(['Milk', item, 'Bread'])]), [note('Milk')], 'and leads to the list, not to Milk');
  }
});

test('starter words count under either key the page reads, also with a list below them', () => {
  for (const item of [{ text: ` ${STARTER} ` }, { content: STARTER, checked: true }, { text: ' ', content: STARTER },
    { text: STARTER, children: [{ type: 'list', items: ['Bring water'] }] }]) {
    const block = list(['Milk', item, 'Bread']), said = JSON.stringify(item);
    deepEqual(starterNotes([block]), [note('Milk')], said);
    deepEqual([...starterWords(block)], [STARTER], said);
  }
});

test('one plain item with starter words is still the one to open, beside a checked one', () => {
  const done = { text: 'First point', checked: true }, third = { text: 'Third point', checked: true };
  deepEqual(starterNotes([list([done, STARTER, third])]), [note('First point', SECOND)]);
  deepEqual(starterNotes([list(['First point', STARTER, third])]),
    [note('First point', { objectOnly: false })], 'two plain ones are not');
});

test('an item with the author\'s own words is quiet, checked or not', () => {
  const written = writeItem(itemDraft({ text: STARTER, checked: true }), 'Buy eggs', true);
  deepEqual(written, { text: 'Buy eggs', checked: true });
  const own = [written, { text: `${STARTER} of the plan`, checked: true }, { text: 'Eggs', content: STARTER },
    { title: STARTER }, { heading: STARTER }, { text: [{ text: `${STARTER}s` }] }];
  for (const item of own) {
    deepEqual(starterNotes([list(['Milk', item])]), [], JSON.stringify(item));
    equal(starterNotes([list([STARTER, item])]).length, 1, 'the same list is read');
  }
});

test('starter words in a list inside a list, or in rich text, stay uncounted', () => {
  /** @type {unknown} */ let deep = ' of my plan';
  for (let i = 0; i < 70; i++) deep = [deep];
  for (const item of [NESTED, { text: [{ text: STARTER }] }, [{ text: STARTER }], { text: [STARTER, deep] },
    { text: [deep], content: STARTER }]) {
    deepEqual(starterNotes([list(['Milk', item])]), [], JSON.stringify(item));
    equal(starterNotes([list([STARTER, item])]).length, 1, 'the same list is read');
  }
});

test('items the page does not draw stay uncounted: under a field or a heading, and where they are no list', () => {
  const items = ['Milk', { text: STARTER, checked: true }];
  const bound = list(items, { binding: { field: 'steps' } });
  deepEqual(starterNotes([bound], { steps: 'Water the beds' }), []);
  deepEqual(starterNotes([bound], {}), []);
  deepEqual(starterNotes([list(items, { heading: 'Packing' })]), []);
  deepEqual(starterNotes([list(items[1])]), []);
  equal(starterNotes([list([STARTER])]).length, 1, 'the same words in a list are counted');
});

test('a getter an app puts on Object.prototype takes no note away', () => {
  const blocks = [{ id: 'h', type: 'heading', heading: 'Write a heading' }, list(['Milk', STARTER])];
  const before = starterNotes(blocks);
  /** @type {unknown} */ let after;
  const get = () => { throw new Error('read'); };
  try {
    for (const key of KEYS) Object.defineProperty(Object.prototype, key, { get, configurable: true });
    after = starterNotes(blocks);
  } finally {
    for (const key of KEYS) Reflect.deleteProperty(Object.prototype, key);
  }
  deepEqual(before.map(({ blockId, fix }) => [blockId, fix]), [['h', 'heading'], ['l', 'list-item']]);
  deepEqual(after, before);
});

test('a list with starter words of its own is no preview text for the email, checked or not', () => {
  const next = { id: 'next', type: 'paragraph', text: 'Beds open on Monday.' };
  const preview = (/** @type {unknown} */ item) => planMailPreview({ id: 's', type: 'section',
    blocks: [list(['Milk', item]), next] }).checkpoint.preheader.text;
  equal(preview('Eggs'), 'Milk');
  equal(preview(STARTER), next.text);
  equal(preview(mark(STARTER, true)), next.text);
  equal(preview(NESTED), 'Milk', 'the author\'s list stays the preview text');
});
