import { equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { instantiateTemplate } from '../core/block-templates.js';
import { createM1Page } from '../model/m1-page.js';
import { createSurfaceParity } from './surface-parity-checks.js';
import { proofNoteText } from './surface-parity-words.js';

const EMPTY = { schema: { type: 'document', fields: [] }, doc: {} };
/** @param {object[]} blocks */
const note = (blocks) => proofNoteText(createSurfaceParity({ id: 's', type: 'section', blocks })(80), 80);
/** @param {string} id */
const inserted = (id) => {
  const { state, blockIds } = instantiateTemplate(id, { section: createM1Page(), ...EMPTY });
  return state.section.blocks.filter((block) => blockIds.includes(block.id));
};

test('the Image basic starts without a caption: a reader gap once, never a starter caption', () => {
  const [image] = inserted('image');
  equal(image.caption, '');
  // The counts are the ones the headline and the previews give, the gap included.
  equal(note([image]), 'An image has no picture yet. Readers won’t see it.\n'
    + 'Email shows 1 difference and Terminal shows 1 difference at 80 characters.\n'
    + 'Email and Terminal differences don’t block publishing. See the Email and Terminal previews.');
  ok(note([{ ...image, src: 'https://example.test/trail.png' }]).startsWith('Email shows'));
});
