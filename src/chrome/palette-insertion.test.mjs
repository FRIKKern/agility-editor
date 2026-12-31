import assert from 'node:assert/strict';
import { test } from 'node:test';
import { instantiateTemplate } from '../core/block-templates.js';
import { createM1Page } from '../model/m1-page.js';
import { applyInsertAfter } from '../ops/insert-after.js';
import { applyOp } from '../ops/place.js';
import { insertionOps } from './palette-insertion.js';

test('insertionOps inserts after the whole saved group when a middle block is selected', () => {
  const initial = { section: createM1Page(), doc: {}, schema: { type: 'page', fields: [] } };
  const split = instantiateTemplate('split-feature', initial);
  // Keep a following block in the draft so appending to the section would also fail.
  const following = instantiateTemplate('callout-card', split.state);
  const [title, detail, media] = split.blockIds;
  const [callout] = following.blockIds;
  const { section } = following.state;
  const { wide } = section.layout.frames;
  // In wide, a member before the selection in reading order can reach beyond the final member's box.
  const mediaBottom = wide.places[media].area[2];
  wide.places[title].area = [mediaBottom, 1, mediaBottom + 2, 11];
  for (const { places } of Object.values(section.layout.frames)) {
    const bottom = Math.max(...split.blockIds.map((id) => places[id].area[2]));
    const [, left, , right] = places[callout].area;
    places[callout].area = [bottom, left, bottom + 4, right];
  }
  const plan = instantiateTemplate('list', following.state);
  const ops = insertionOps(section, plan, detail);
  const next = ops.reduce((current, op) => op.op === 'insert-after'
    ? applyInsertAfter(current, op).section : applyOp(current, op).section, section);
  assert.deepEqual(next.blocks.slice(-5).map(({ id }) => id), [title, detail, media, 'list-items-1', callout]);
  for (const { places } of Object.values(next.layout.frames)) {
    const cut = Math.max(...split.blockIds.map((id) => places[id].area[2]));
    assert.equal(places['list-items-1'].area[0], cut);
    assert.equal(places[callout].area[0], places['list-items-1'].area[2]);
  }
});

const placesOf = (ops, id) => Object.fromEntries(ops.flatMap((op) => op.op === 'place' && op.id === id
  ? [[op.frame, op.area]] : []));

test('insertionOps starts a new group at the leftmost column a placed block starts at, in each frame', () => {
  const initial = { section: createM1Page(), doc: {}, schema: { type: 'page', fields: [] } };
  for (const id of ['hero', 'heading', 'paragraph', 'image', 'quote', 'action']) {
    const plan = instantiateTemplate(id, initial);
    const { wide, compact } = placesOf(insertionOps(initial.section, plan), plan.blockIds[0]);
    assert.deepEqual([wide.slice(0, 3), compact], [[10, 2, 11], [14, 1, 15, 9]], `${id}: a new row at the left edge`);
  }
});

test('on a pinned frame with unplaced blocks, "+ Block" starts where the planner does', () => {
  const section = createM1Page();
  // a block wide never placed: the planner lays it out as a full-width row from column 1, which is not a place
  section.blocks.push({ id: 'loose', type: 'paragraph', text: 'Not placed in wide.' });
  section.layout.frames.wide.pin = { by: 'owner', reason: 'Keep the boxes where they are.' };
  const initial = { section, doc: {}, schema: { type: 'page', fields: [] } };
  const plan = instantiateTemplate('hero', initial);
  const planned = plan.state.section.layout.frames.wide.places;
  assert.deepEqual([planned.loose.area[1], planned.loose.area[3]], [1, 25], 'the plan has a full-width fallback row');
  const { wide } = placesOf(insertionOps(section, plan), plan.blockIds[0]);
  assert.equal(wide[1], planned[plan.blockIds[0]].area[1], 'both start the group at column 2');
  assert.equal(wide[1], 2);
});

test('+ Block → Heading is the main heading, else a sibling of the heading above; layout templates keep theirs', () => {
  const page = createM1Page();
  const state = (section) => ({ section, doc: {}, schema: { type: 'page', fields: [] } });
  /** The level of the lone heading the palette inserts after `after` (the section's last block without one). */
  const level = (section, after) => insertionOps(section, instantiateTemplate('heading', state(section)), after)
    .find(({ op }) => op === 'insert-after')?.['block']?.level;
  // The new author's path: the starter "Welcome" heading is gone, so the new heading is the page's main one.
  const noTitle = structuredClone(page);
  noTitle.blocks = noTitle.blocks.filter(({ id }) => id !== 'h1');
  for (const frame of Object.values(noTitle.layout.frames)) delete frame.places?.h1;
  assert.equal(level(noTitle), 1);
  assert.equal(level(page), 2, 'below the level-1 title');
  assert.equal(level(page, 'h1'), 2);
  const sub = { ...page, blocks: [...page.blocks, { id: 'h2', type: 'heading', heading: 'Harbour notes', level: 2 }] };
  assert.equal(level(sub), 2, 'a sibling of the nearest heading above, never deeper');
  const deep = { ...sub, blocks: sub.blocks.map((block) => block.id === 'h2' ? { ...block, level: 3 } : block) };
  assert.equal(level(deep), 3, 'a sibling of a level-3 heading');
  assert.equal(level(deep, 'p1'), 2, 'only headings above the insertion point count');
  // A level-2 heading with no level-1 heading above it still leaves the page without its main heading.
  const second = { ...page, blocks: page.blocks.map((block) => block.id === 'h1' ? { ...block, level: 2 } : block) };
  assert.equal(level(second), 1);
  const hero = insertionOps(page, instantiateTemplate('hero', state(page)));
  assert.equal(hero.find(({ op }) => op === 'insert-after')?.['block']?.level, 2, "the Hero's own rule");
});
