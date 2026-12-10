import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import { COMPOSITIONS } from './block-template-catalog.js';
import { instantiateTemplate } from './block-templates.js';
import { starterNotes } from './starter-words.js';

const LINK = 'https://example.com/';
const EMPTY = { schema: { type: 'document', fields: [] }, doc: {} };

test('every catalogue block with words or a link is named as inserted, Basics and Layouts alike', () => {
  const ids = COMPOSITIONS.map(({ metadata }) => metadata.id);
  ok(['heading', 'paragraph', 'image', 'quote', 'action', 'hero', 'split-feature'].every((id) => ids.includes(id)));
  for (const { metadata, members } of COMPOSITIONS) {
    for (const { key, block } of members) {
      if (block.type === 'form') continue; // a form's words are its kind's, not the author's to replace
      const placed = { id: `${metadata.id}-${key}`, src: 'https://example.test/a.png', ...block };
      equal(starterNotes([placed]).length, 1, `${metadata.id} ${key}`);
    }
  }
});

test('the Basics Action names its starter words and its link, and goes quiet once both change', () => {
  const { state, blockIds } = instantiateTemplate('action', { section: createM1Page(), ...EMPTY });
  const [id] = blockIds;
  deepEqual(starterNotes(state.section.blocks),
    [{ blockId: id, alone: 'Action “Name this link” still says its starter words and links to example.com.' }]);
  const action = { id, type: 'action', label: 'Name this link', href: LINK };
  deepEqual(starterNotes([{ ...action, label: 'Book a visit' }]).map(({ alone }) => alone),
    ['Action “Book a visit” still links to example.com.']);
  deepEqual(starterNotes([{ ...action, href: 'https://trail.example.test/' }]).map(({ alone }) => alone),
    ['Action “Name this link” still says its starter words.']);
  deepEqual(starterNotes([{ ...action, label: 'Book a visit', href: 'https://trail.example.test/' }]), []);
  deepEqual(starterNotes(createM1Page().blocks), [], 'the starting page carries no starter words');
});

test('one starter among changed words still counts; words that merely contain them do not', () => {
  deepEqual(starterNotes([
    { id: 'q', type: 'quote', text: 'Walk slowly.', attribution: 'Name who said it' },
    { id: 'l', type: 'list', items: ['Bring water', 'Second point'] },
    { id: 'p', type: 'paragraph', text: 'Write a paragraph. Then another.' },
    { id: 'h', type: 'paragraph', text: 'Write a heading' },
  ]).map(({ blockId }) => blockId), ['q', 'l'], 'a starter counts only in the slot and type it came from');
});

test('never throws on what it cannot read', () => {
  for (const blocks of [undefined, null, 'x', [null, 1, 'a', [], { type: 'action', href: 7 }]]) {
    deepEqual(starterNotes(blocks), []);
  }
});
