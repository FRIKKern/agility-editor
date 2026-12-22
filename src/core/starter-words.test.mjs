import { deepEqual, doesNotMatch, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import { applyBlockPatch } from '../ops/patch-block.js';
import { patchSet } from './block-content.js';
import { COMPOSITIONS } from './block-template-catalog.js';
import { instantiateTemplate } from './block-templates.js';
import { formBoxes } from './form-content.js';
import { starterNotes, starterText } from './starter-words.js';

const LINK = 'https://example.com/';
const EMPTY = { schema: { type: 'document', fields: [] }, doc: {} };
const alone = (/** @type {unknown} */ blocks) => starterNotes(blocks).map((note) => note.alone);

test('every catalogue block with words or a link is named as inserted, Basics and Layouts alike', () => {
  const ids = COMPOSITIONS.map(({ metadata }) => metadata.id);
  ok(['heading', 'paragraph', 'image', 'quote', 'action', 'hero', 'split-feature'].every((id) => ids.includes(id)));
  for (const { metadata, members } of COMPOSITIONS) {
    for (const { key, block } of members) {
      if (block.type === 'form') continue; // a form's words are its kind's, not the author's to replace
      const placed = { id: `${metadata.id}-${key}`, src: 'https://example.test/a.png', ...block };
      // An image starts with no caption, its one word slot: its canvas says "No image yet" until it has a picture.
      equal(starterNotes([placed]).length, block.type === 'figure' ? 0 : 1, `${metadata.id} ${key}`);
    }
  }
});

test('rewriting a palette heading through the inspector clears its starter note', () => {
  const { state, blockIds: [id] } = instantiateTemplate('heading', { section: createM1Page(), ...EMPTY });
  const block = state.section.blocks.find((entry) => entry.id === id);
  deepEqual(alone([block]), ['Heading “Write a heading” still says its starter words.']);
  const set = patchSet(block, 'heading', 'Plan your visit');
  const { section } = applyBlockPatch(state.section, { op: 'patch-block', id, set });
  deepEqual(starterNotes(section.blocks), []);
});

test('starter notes follow visible words in older drafts and after edits to prose and Actions', () => {
  const past = { id: 'h', type: 'heading', text: 'Write a heading' };
  deepEqual(alone([past]), ['Heading “Write a heading” still says its starter words.']);
  deepEqual(alone([{ ...past, heading: 'Plan your visit' }]), []);
  deepEqual(alone([{ ...past, heading: 'Write a heading', text: 'Old words' }]),
    ['Heading “Write a heading” still says its starter words.']);
  deepEqual(alone([
    { id: 'p', type: 'paragraph', text: 'A quiet trail.', content: 'Write a paragraph.' },
    { id: 'q', type: 'quote', text: 'Bring water.', content: 'Add a quotation' },
    { id: 'c', type: 'callout', text: 'Pack food.', slots: { body: 'Add a key detail.' } },
    { id: 'a', type: 'action', text: 'Read the guide', label: 'Name this link', href: '/guide' },
  ]), []);
  deepEqual(alone([{ id: 'a', type: 'action', text: 'Name this link', label: 'Old label', href: '/guide' }]),
    ['Action “Name this link” still says its starter words.']);
});

test('the Basics Action names its starter words and its link, and goes quiet once both change', () => {
  const { state, blockIds } = instantiateTemplate('action', { section: createM1Page(), ...EMPTY });
  const [id] = blockIds;
  deepEqual(starterNotes(state.section.blocks), [{
    blockId: id, name: 'Action “Name this link”',
    alone: 'Action “Name this link” still says its starter words and links to example.com.',
    item: 'Action “Name this link” (also links to example.com)', words: true, fix: 'label',
  }]);
  const action = { id, type: 'action', label: 'Name this link', href: LINK };
  deepEqual(alone([{ ...action, label: 'Book a visit' }]), ['Action “Book a visit” still links to example.com.']);
  equal(starterNotes([{ ...action, label: 'Book a visit' }])[0].fix, 'href', 'Show goes to its field');
  deepEqual(alone([{ ...action, href: 'https://trail.example.test/' }]),
    ['Action “Name this link” still says its starter words.']);
  deepEqual(starterNotes([{ ...action, label: 'Book a visit', href: 'https://trail.example.test/' }]), []);
  deepEqual(starterNotes(createM1Page().blocks), [], 'the starting page carries no starter words');
});

test('the starter link counts as the browser reads it, and only on the type and field it came from', () => {
  for (const href of ['https://example.com', ' HTTPS://EXAMPLE.COM/ ', 'https://example.com:443/']) {
    deepEqual(alone([{ id: 'a', type: 'action', label: 'Book a visit', href }]),
      ['Action “Book a visit” still links to example.com.'], href);
  }
  deepEqual(starterNotes([
    { id: 'l', type: 'link', label: 'Our sponsor', href: LINK },
    { id: 'b', type: 'button', label: 'Visit', href: LINK },
    { id: 'p', type: 'action', label: 'Book a visit', src: LINK },
    { id: 'x', type: 'action', label: 'Book a visit', href: 'https://example.com/visit' },
    { id: 'y', type: 'action', label: 'Book a visit', href: 'not a url' },
  ]), []);
});

test('a metric reads as the palette names it, by its figure; Optional fields start empty, so never count', () => {
  const { state, blockIds } = instantiateTemplate('metric-strip', { section: createM1Page(), ...EMPTY });
  deepEqual(alone(state.section.blocks.filter(({ id }) => blockIds.includes(id))), [
    'Metric “00%” still says its starter words.', 'Metric “00 min” still says its starter words.',
    'Metric “00 h” still says its starter words.',
  ]);
  deepEqual(alone([{ id: 'm', type: 'callout', tone: 'metric', title: '48%', text: 'Say what this figure counts' }]),
    ['Metric “48%” still says its starter words.']);
  deepEqual(alone([{ id: 'c', type: 'callout', title: '', text: 'Add a key detail.' }]),
    ['Callout “Add a key detail” still says its starter words.']);
  deepEqual(starterNotes([
    { id: 'f', type: 'figure', src: '/a.png', caption: '' },
    { id: 'q', type: 'quote', text: 'Walk slowly.', attribution: '' },
    { id: 'n', type: 'callout', title: '', text: 'Ready.' },
  ]), [], 'an empty caption, attribution or title is no starter');
});

test('one starter among changed words still counts; words that merely contain them do not', () => {
  deepEqual(starterNotes([
    { id: 'q', type: 'quote', text: 'Add a quotation', attribution: 'Ada' },
    { id: 'l', type: 'list', items: ['Bring water', 'Write the second point.'] },
    { id: 'p', type: 'paragraph', text: 'Write a paragraph. Then another.' },
    { id: 'h', type: 'paragraph', text: 'Write a heading' },
  ]).map(({ blockId }) => blockId), ['q', 'l'], 'a starter counts only in the slot and type it came from');
});

test('up to three blocks get a sentence each; past three, one sentence names them all in order', () => {
  const blocks = [
    { id: 'h', type: 'heading', text: 'Introduce your page', level: 2 },
    { id: 'p', type: 'paragraph', text: 'Explain what readers will find here.' },
    { id: 'a', type: 'action', label: 'Name this link', href: LINK },
    { id: 'b', type: 'action', label: 'Book a visit', href: LINK },
  ];
  equal(starterText(starterNotes(blocks.slice(0, 3))), 'Heading “Introduce your page” still says its starter words.\n'
    + 'Paragraph “Explain what readers will find here” still says its starter words.\n'
    + 'Action “Name this link” still says its starter words and links to example.com. '
    + 'Write your own before you publish.');
  equal(starterText(starterNotes(blocks.slice(0, 3).concat({ id: 'q', type: 'quote', text: 'Add a quotation' }))),
    '4 blocks still have their starter words: Heading “Introduce your page”, '
    + 'Paragraph “Explain what readers will find here”, '
    + 'Action “Name this link” (also links to example.com), Quote “Add a quotation”. '
    + 'Write your own before you publish.');
  equal(starterText(starterNotes(blocks)), '4 blocks still have their starter words or link: '
    + 'Heading “Introduce your page”, Paragraph “Explain what readers will find here”, '
    + 'Action “Name this link” (also links to example.com), Action “Book a visit” (links to example.com). '
    + 'Write your own before you publish.');
  equal(starterText([]), '');
});

test('never throws on what it cannot read', () => {
  for (const blocks of [undefined, null, 'x', [null, 1, 'a', [], { type: 'action', href: 7 }]]) {
    deepEqual(starterNotes(blocks), []);
  }
});

test('a list keeps its commas and full stop outside the quoted words, never “Describe the feature.”,', () => {
  const words = ['Write a heading', 'Write a paragraph.'];
  const blocks = [
    { id: 'h1', type: 'heading', text: words[0] }, { id: 'p', type: 'paragraph', text: words[1] },
    { id: 'c', type: 'callout', title: '', text: 'Add a key detail.' }, { id: 'h3', type: 'heading', text: words[0] },
  ];
  const text = starterText(starterNotes(blocks.slice(0, 4)));
  equal(text, '4 blocks still have their starter words: Heading “Write a heading”, Paragraph “Write a paragraph”, '
    + 'Callout “Add a key detail”, Heading “Write a heading”. Write your own before you publish.');
  doesNotMatch(starterText(starterNotes(blocks.slice(0, 3))), /\.”/);
  ok(starterText(starterNotes(blocks.slice(1, 4).concat({ id: 'p2', type: 'paragraph', text: words[1] })))
    .endsWith('Paragraph “Write a paragraph”. Write your own before you publish.'));
});

test('a form’s starter title or intro leads to the field that the form’s panel has for it', () => {
  const form = { id: 'f', type: 'form', kind: 'questionnaire', title: 'Form title', intro: 'Tell us if you can come.' };
  const names = formBoxes(/** @type {any} */ (form), []).map(({ name }) => name);
  for (const [block, fix] of /** @type {const} */ ([[form, 'form-title'],
    [{ ...form, title: 'Trail day', intro: 'Add form instructions.' }, 'form-intro']])) {
    equal(starterNotes([block])[0].fix, fix);
    ok(names.includes(fix), fix);
  }
});
