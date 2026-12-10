// The catalogue's own rules: the one-block basics, the spare row by a tall member, and the left edge a group starts at.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import { COMPOSITIONS } from './block-template-catalog.js';
import { instantiateTemplate } from './block-templates.js';

/** @type {[id: string, type: string, words: Record<string, unknown>][]} */
const BASICS = [
  ['heading', 'heading', { text: 'Write a heading', level: 2 }],
  ['paragraph', 'paragraph', { text: 'Write a paragraph.' }],
  ['image', 'figure', { caption: 'Add an image' }],
  ['quote', 'quote', { text: 'Add a quotation', attribution: 'Name who said it' }],
  ['action', 'action', { label: 'Name this link', href: 'https://example.com/' }],
];

const draft = (section = createM1Page()) => ({ section, doc: {}, schema: { type: 'page', fields: [] } });

test('each basic adds one block, one row tall, with words that say what to write', () => {
  for (const [id, type, fields] of BASICS) {
    const plan = instantiateTemplate(id, draft());
    const [block] = plan.state.section.blocks.slice(4);
    assert.deepEqual(plan.blockIds, [`${id}-block-1`]);
    assert.deepEqual(block, { type, id: `${id}-block-1`, ...fields });
    const { wide, compact } = plan.state.section.layout.frames;
    assert.equal(wide.places[block.id].area[2] - wide.places[block.id].area[0], 1, id);
    assert.deepEqual(compact.places[block.id].area, [14, 1, 15, 9], id);
  }
});

test('a member across several rows leaves a spare row only it covers', () => {
  for (const { metadata: { id }, areas } of COMPOSITIONS) {
    for (const [frame, boxes] of Object.entries(areas)) {
      for (const [index, [top, , bottom]] of boxes.entries()) {
        if (bottom - top < 2) continue;
        const others = boxes.filter((_, other) => other !== index);
        const spare = Array.from({ length: bottom - top }, (_, step) => top + step)
          .some((row) => others.every(([r0, , r1]) => row < r0 || r1 <= row));
        assert.ok(spare, `${id} ${frame}: member ${index} spans rows ${top}-${bottom} with no row of its own`);
      }
    }
  }
});

test('a preset starts at the leftmost column a placed block starts at', () => {
  const plan = instantiateTemplate('hero', draft());
  const { wide, compact } = plan.state.section.layout.frames;
  assert.deepEqual(wide.places[plan.blockIds[0]].area, [10, 2, 11, 22]);
  assert.deepEqual(compact.places[plan.blockIds[0]].area, [14, 1, 15, 9]);
  // Three boxes at column 5 and one at 3: the leftmost (3), not the most common (5); unplaced rows do not count.
  const section = createM1Page();
  section.blocks.push({ id: 'loose', type: 'paragraph', text: 'Not placed in wide.' });
  section.layout.frames.wide.places = {
    h1: { area: [1, 5, 2, 15] }, p1: { area: [2, 5, 3, 15] }, img: { area: [2, 16, 4, 24] }, a1: { area: [4, 3, 5, 9] },
  };
  section.layout.frames.wide.pin = { by: 'owner', reason: 'Keep the boxes where they are.' };
  const pinned = instantiateTemplate('heading', draft(section));
  assert.deepEqual(pinned.state.section.layout.frames.wide.places[pinned.blockIds[0]].area, [6, 3, 7, 23]);
});
