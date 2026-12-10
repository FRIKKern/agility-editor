import { equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { instantiateTemplate } from '../core/block-templates.js';
import { createM1Page } from '../model/m1-page.js';
import { createSurfaceParity, proofNoteText } from './surface-parity-checks.js';

const EMPTY = { schema: { type: 'document', fields: [] }, doc: {} };
/** @param {object[]} blocks */
const note = (blocks) => proofNoteText(createSurfaceParity({ id: 's', type: 'section', blocks })(80), 80);

test('a Hero names each of its blocks in page order, in the proof note after what readers miss', () => {
  const { state, blockIds } = instantiateTemplate('hero', { section: createM1Page(), ...EMPTY });
  const hero = state.section.blocks.filter(({ id }) => blockIds.includes(id));
  equal(note([{ id: 'gap', type: 'figure', caption: 'A study' }, ...hero]),
    '“A study” has no picture yet. Readers won’t see it. '
    + 'Heading “Introduce your page” still says its starter words. '
    + 'Paragraph “Explain what readers will find here.” still says its starter words. '
    + 'Action “Learn more” still says its starter words and links to example.com.');
});

test('an image is named once it has a source but keeps its starter caption; without one it is a reader gap', () => {
  const figure = { id: 'pic', type: 'figure', caption: 'Add an image' };
  equal(note([figure]), '“Add an image” has no picture yet. Readers won’t see it.');
  // The picture differs on Email and Terminal; the note's surface counts follow the starter sentence.
  const src = 'https://example.test/trail.png';
  ok(note([{ ...figure, src }]).startsWith('Figure “Add an image” still says its starter words. Email shows'));
  ok(note([{ ...figure, src, caption: 'The trail at dawn' }]).startsWith('Email shows'));
});
