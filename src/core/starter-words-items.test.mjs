// A list item keeps its starter words however it is stored: as plain text, or as the object it becomes once the
// author checks it. The words are read as the page reads them (../model/list-items.js).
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
  item: `List “${first}”`, words: true, ...field });
const SECOND = { fix: 'list-item', fieldIndex: 1 };

test('a task keeps its starter note when the author checks it, and when they uncheck it', () => {
  const done = mark(STARTER, true), open = mark(done, false);
  deepEqual([done, open], [{ text: STARTER, checked: true }, { text: STARTER, checked: false }]);
  for (const item of [STARTER, done, open]) {
    deepEqual(starterNotes([list(['Milk', item, 'Bread'])]), [note('Milk', SECOND)], JSON.stringify(item));
  }
});

test('starter words count in every form an item is stored in, at the item\'s place in the list', () => {
  const forms = [STARTER, { text: ` ${STARTER} ` }, { content: STARTER, checked: true }, { text: '', content: STARTER },
    { text: [{ text: 'Second ' }, { text: 'point', marks: ['strong'] }] }, [{ text: STARTER }], 'Second  point'];
  for (const item of forms) {
    const block = list(['Milk', item, 'Bread']), said = JSON.stringify(item);
    deepEqual(starterNotes([block]), [note('Milk', SECOND)], said);
    deepEqual([...starterWords(block)], [STARTER], said);
  }
  // A blank item is not drawn, but it has its place in the stored list and its row in the panel.
  deepEqual(starterNotes([list(['Milk', ' ', { text: STARTER }])]), [note('Milk', { ...SECOND, fieldIndex: 2 })]);
  deepEqual(starterNotes([list([{ text: 'First point', checked: true }, { text: STARTER }])]), [note('First point')],
    'two items to write name no single field');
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

test('starter words in a nested list count as deep as the page draws it, and lead to the block', () => {
  const nested = (/** @type {number} */ levels) => {
    /** @type {unknown} */ let item = STARTER;
    for (let i = 0; i < levels; i++) item = { text: 'Pack', children: [{ type: 'list', items: [item] }] };
    return item;
  };
  for (const levels of [1, 6]) {
    const block = list(['Milk', nested(levels)]);
    deepEqual(starterNotes([block]), [note('Milk')], `${levels} levels down`);
    deepEqual([...starterWords(block)], [STARTER]);
  }
  deepEqual(starterNotes([list(['Milk', nested(7)])]), [], 'no surface draws the seventh');
  const parent = { text: STARTER, children: [{ type: 'list', items: ['Bring water'] }] };
  deepEqual(starterNotes([list(['Milk', parent])]), [note('Milk', SECOND)], 'its own words have its field');
});

test('items no reader sees stay uncounted: under a bound list, and where the items are no list', () => {
  const item = { text: STARTER, checked: true };
  const bound = list(['Milk', item], { binding: { field: 'steps' } });
  deepEqual(starterNotes([bound], { steps: 'Water the beds' }), []);
  deepEqual(starterNotes([bound], {}), []);
  deepEqual(starterNotes([list(item)]), []);
  equal(starterNotes([list([STARTER])]).length, 1, 'the same words in a list are counted');
});

test('a list with starter words is no preview text for the email, checked or not', () => {
  const next = { id: 'next', type: 'paragraph', text: 'Beds open on Monday.' };
  const preview = (/** @type {unknown} */ item) => planMailPreview({ id: 's', type: 'section',
    blocks: [list(['Milk', item]), next] }).checkpoint.preheader.text;
  equal(preview('Eggs'), 'Milk');
  equal(preview(STARTER), next.text);
  equal(preview(mark(STARTER, true)), next.text);
});
