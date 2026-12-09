import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import { applyAppendBlock } from './append-block.js';
import { applyInsertAfter } from './insert-after.js';
import { OpRefused } from './place.js';
import { applyRemoveBlock } from './remove-block.js';
import { idTree, patchPage, withSection } from '../../test-support/barkpark-patch.mjs';

const ids = (section) => section.blocks.map(({ id }) => id);
const para = (id, value) => ({ content: [{ type: 'text', value }], id, type: 'paragraph' });

/** A place section around `blocks`, every frame derived; the element edits one such section of a page. */
const sectionOf = (id, blocks) => /** @type {import('../model/types.js').Section} */ ({
  type: 'section', id, blocks: structuredClone(blocks),
  layout: { mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
    frames: { wide: { cols: 24, ref: true } }, relations: [] },
});

// Barkpark's goldens (api/priv/portable_doc/goldens/ops/<verb>.json) as they are: each op as it is there, and the
// page it acts on before and after as an id tree. Each page nests a section between top-level blocks, as the
// goldens do, because that is where append-block and insert-after differ: append-block lands after the section.
const GOLDENS = {
  'insert-after': {
    op: { afterId: 'ob-intro', block: { ...para('ob-note', 'This takes about five minutes.'), title: 'Heads up',
      tone: 'info', type: 'callout' }, op: 'insert-after' },
    before: ['ob-heading', ['ob-steps', ['ob-intro', 'ob-list']]],
    after: ['ob-heading', ['ob-steps', ['ob-intro', 'ob-note', 'ob-list']]],
  },
  'append-block': {
    op: { block: { id: 'rn-divider', type: 'divider' }, op: 'append-block' },
    before: ['rn-heading', ['rn-body', ['rn-intro', 'rn-cta']]],
    after: ['rn-heading', ['rn-body', ['rn-intro', 'rn-cta']], 'rn-divider'],
  },
  'remove-block': {
    op: { expectedVersion: '12', id: 'cl-doomed', op: 'remove-block' },
    before: ['cl-heading', ['cl-section', ['cl-kept', 'cl-doomed']], 'cl-divider'],
    after: ['cl-heading', ['cl-section', ['cl-kept']], 'cl-divider'],
  },
};
/** @type {Record<string, (section: any, op: any) => { section: any, inverse: any }>} */
const VERBS = { 'insert-after': applyInsertAfter, 'append-block': applyAppendBlock, 'remove-block': applyRemoveBlock };

/** A page from an id tree: top-level ids are paragraphs, [id, ids] is a place section. */
const pageOf = (tree) => ({ version: 1, blocks: tree.map((node) => (Array.isArray(node)
  ? sectionOf(node[0], node[1].map((id) => para(id, id))) : para(node, node))) });
const sectionIn = (page) => page.blocks.find(({ type }) => type === 'section');

test('the Patch model in test-support turns each golden page into its after page', () => {
  for (const [verb, { op, before, after }] of Object.entries(GOLDENS))
    assert.deepEqual(idTree(patchPage(pageOf(before), op).blocks), after, verb);
});

test('on a page, the element does to its section what Barkpark does to the page, or refuses', () => {
  for (const [verb, { op, before }] of Object.entries(GOLDENS)) {
    const page = pageOf(before);
    const section = sectionIn(page);
    const frozen = structuredClone(section);
    if (verb === 'append-block') {
      // Patch puts it after the section, which the element cannot reach; applying it inside would diverge
      assert.throws(() => VERBS[verb](section, structuredClone(op)), OpRefused, verb);
      assert.ok(!idTree(sectionIn(patchPage(page, op)).blocks).includes(op.block.id), 'the host leaves s1 alone');
      continue;
    }
    const { section: next, inverse } = VERBS[verb](section, structuredClone(op));
    assert.deepEqual(idTree(withSection(page, next).blocks), idTree(patchPage(page, op).blocks), verb);
    if (op.block) assert.deepEqual(next.blocks.find(({ id }) => id === op.block.id), op.block);
    assert.deepEqual(section, frozen, `${verb} never changes its input`);
    // the inverse goes to the host too (undo is saved like any edit), so it must mean the same there
    const back = VERBS[inverse.op](next, inverse);
    assert.deepEqual(back.section, section, `${verb}: its inverse puts the section back`);
    const host = patchPage(patchPage(page, op), inverse);
    assert.deepEqual(idTree(host.blocks), idTree(page.blocks), `${verb}: its inverse puts the host's page back`);
  }
  assert.deepEqual(applyInsertAfter(sectionOf('s1', [para('a', 'a')]), { op: 'insert-after', afterId: 'a',
    block: { id: 'b', type: 'divider' } }).inverse, { op: 'remove-block', id: 'b' }, 'plain data');
});

test('an insert at the end of a section goes after its last block, which keeps it inside on the host', () => {
  const page = pageOf(GOLDENS['append-block'].before);
  const block = { id: 'rn-divider', type: 'divider' };
  const op = { op: 'insert-after', section: 'rn-body', afterId: 'rn-cta', block };
  const { section } = applyInsertAfter(sectionIn(page), op);
  assert.deepEqual(idTree(withSection(page, section).blocks), idTree(patchPage(page, op).blocks));
  assert.deepEqual(idTree(patchPage(page, op).blocks),
    ['rn-heading', ['rn-body', ['rn-intro', 'rn-cta', 'rn-divider']]]);
});

test('remove-block refuses what its inverse could not put back on the host, and its inverse is plain data', () => {
  const section = createM1Page();
  const frozen = structuredClone(section);
  // h1 is first: putting it back would need a verb Barkpark does not have (append-block goes to the top level)
  assert.throws(() => applyRemoveBlock(section, { op: 'remove-block', section: 's1', id: 'h1' }), { code: 'first' });
  // p1 has places in pinned frames, and Patch would ignore places on the insert-after that puts it back
  assert.throws(() => applyRemoveBlock(section, { op: 'remove-block', section: 's1', id: 'p1' }),
    { code: 'places', message: 'Paragraph has a custom placement. Clear it before deleting.' });
  assert.deepEqual(section, frozen);

  for (const frame of Object.values(section.layout.frames)) delete frame.places.p1;
  const { section: next, inverse } = applyRemoveBlock(section, { op: 'remove-block', section: 's1', id: 'p1' });
  assert.deepEqual(ids(next), ['h1', 'img', 'a1']);
  assert.deepEqual(inverse, { op: 'insert-after', section: 's1', afterId: 'h1', block: frozen.blocks[1] },
    'no at, no places: nothing Patch would ignore');
  assert.deepEqual(applyInsertAfter(next, inverse).section, section);
});

test('the block verbs refuse what would break the section or diverge from Patch, and never change their input', () => {
  const section = createM1Page();
  const frozen = structuredClone(section);
  const block = { type: 'paragraph', id: 'x1', text: 'New' };
  /** @type {[(section: unknown, op: unknown) => unknown, Record<string, unknown>][]} */
  const bad = [
    [applyInsertAfter, { op: 'insert-after', afterId: 'nope', block }],
    [applyInsertAfter, { op: 'insert-after', afterId: 'p1', block: { ...block, id: 'h1' } }],
    [applyInsertAfter, { op: 'insert-after', afterId: 'p1', block: { id: 'x2' } }],
    [applyInsertAfter, { op: 'insert-after', section: 'other', afterId: 'p1', block }],
    [applyInsertAfter, { op: 'append-block', block }],
    [applyInsertAfter, { op: 'insert-after', afterId: 'p1', block, places: { wide: { area: [1, 1, 2, 2] } } }],
    [applyAppendBlock, { op: 'append-block', block }],
    [applyAppendBlock, { op: 'append-block', section: 's1', block }],
    [applyRemoveBlock, { op: 'remove-block', id: 'nope' }],
  ];
  for (const [apply, op] of bad) assert.throws(() => apply(section, op), OpRefused, JSON.stringify(op));
  assert.deepEqual(section, frozen);

  const { section: next } = applyInsertAfter(section, { op: 'insert-after', afterId: 'h1', block });
  assert.deepEqual(ids(next), ['h1', 'x1', 'p1', 'img', 'a1']);
  assert.equal('x1' in next.layout.frames.wide.places, false, 'a block with no place stacks after the placed ones');

  const related = sectionOf('s1', [para('a', 'a'), para('b', 'b')]);
  related.layout.relations = [{ rel: 'lead', block: 'b' }];
  assert.throws(() => applyRemoveBlock(related, { op: 'remove-block', id: 'b' }), { code: 'invalid' },
    'the lead relation would name a missing block');
});
