import assert from 'node:assert/strict';
import { test } from 'node:test';
import { instantiateTemplate } from '../core/block-templates.js';
import { createM1Page } from '../model/m1-page.js';
import { applyInsertAfter } from '../ops/insert-after.js';
import { applyOp } from '../ops/place.js';
import { insertionOps } from './palette-mount.js';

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

test('insertionOps starts a new group at the page left edge in each frame', () => {
  const initial = { section: createM1Page(), doc: {}, schema: { type: 'page', fields: [] } };
  const plan = instantiateTemplate('hero', initial);
  const lefts = insertionOps(initial.section, plan)
    .flatMap((op) => op.op === 'place' && op.id === plan.blockIds[0] ? [[op.frame, op.area[1]]] : []);
  assert.deepEqual(Object.fromEntries(lefts), { wide: 2, compact: 1 });
});
