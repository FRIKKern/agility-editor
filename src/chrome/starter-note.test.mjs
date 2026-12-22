import { equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { instantiateTemplate } from '../core/block-templates.js';
import { createM1Page } from '../model/m1-page.js';
import { blockNames } from './block-name.js';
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

test('a Hero names each of its blocks in page order, in the proof note after what readers miss', () => {
  equal(note([{ id: 'gap', type: 'figure', caption: 'A study' }, ...inserted('hero')]),
    '“A study” has no picture yet. Readers won’t see it.\n'
    + 'Heading “Introduce your page” still says its starter words.\n'
    + 'Paragraph “Explain what readers will find here” still says its starter words.\n'
    + 'Action “Name this link” still says its starter words and links to example.com. '
    + 'Write your own before you publish.\n'
    + 'Email shows 4 differences and Terminal shows 4 differences at 80 characters.\n'
    + 'The other Email and Terminal differences don’t block publishing. See the Email and Terminal previews.');
});

test('past three starter blocks the note names them in one sentence, before the surface counts', () => {
  const text = note([...inserted('hero'), ...inserted('metric-strip')]);
  ok(text.startsWith('6 blocks still have their starter words: Heading “Introduce your page”, '
    + 'Paragraph “Explain what readers will find here”, Action “Name this link” (also links to example.com), '
    + 'Metric “00%”, Metric “00 min”, Metric “00 h”. Write your own before you publish.'), text);
});

test('the Image basic starts without a caption: a reader gap once, never a starter caption', () => {
  const [image] = inserted('image');
  equal(image.caption, '');
  // The counts are the ones the headline and the previews give, the gap included.
  equal(note([image]), 'An image has no picture yet. Readers won’t see it.\n'
    + 'Email shows 1 difference and Terminal shows 1 difference at 80 characters.\n'
    + 'Email and Terminal differences don’t block publishing. See the Email and Terminal previews.');
  ok(note([{ ...image, src: 'https://example.test/trail.png' }]).startsWith('Email shows'));
});

test('two images with no picture are each named, Image 1 and Image 2, as Email and Terminal name them', () => {
  const blocks = [{ id: 'i1', type: 'image' }, { id: 'p', type: 'paragraph', text: 'Walk.' },
    { id: 'i2', type: 'image' }];
  const parity = createSurfaceParity({ id: 's', type: 'section', blocks })(80);
  const names = blockNames(blocks, (block) => /** @type {any} */ (block).id, parity.doc, undefined, parity.gaps);
  ok(proofNoteText(parity, 80, names).startsWith('Image 1 has no picture yet. Readers won’t see it.\n'
    + 'Image 2 has no picture yet. Readers won’t see it.\n'), proofNoteText(parity, 80, names));
  ok(note([blocks[0]]).startsWith('An image has no picture yet.'), 'one image needs no number');
});

test('when starter words are all that differs, nothing says that the differences don’t block publishing', () => {
  const text = note(inserted('heading'));
  ok(text.endsWith('at 80 characters.\nSee the Email and Terminal previews.'), text);
  ok(!text.includes('don’t block'), text);
});
