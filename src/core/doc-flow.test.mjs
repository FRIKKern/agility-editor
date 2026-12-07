import assert from 'node:assert/strict';
import test from 'node:test';
import { createStack } from '../history/stack.js';
import { resolveBlockValue, validateBindings } from '../model/binding.js';
import { validateSection } from '../model/place.js';
import {
  applyFlowOp, clampFlowCursor, insertFlowBlock, mergeFlowBlocks, moveFlowBlock,
  projectCanvasToDocFlow, projectDocFlowToCanvas, splitFlowBlockAt,
} from './doc-flow.js';

/** @returns {import('../model/types.js').Section & { fields: Record<string, unknown> }} */
const fixture = () => ({
  type: 'section',
  id: 'body',
  _rev: '7',
  fields: { article: { title: 'Live title', photo: { src: '/photo.png' } } },
  boundFieldRefs: ['article.title', 'article.photo'],
  blocks: [
    { id: 'intro', type: 'paragraph', text: 'A😀B', content: 'A😀B', align: 'start' },
    {
      id: 'title', type: 'heading', heading: 'Local title', level: 2,
      binding: { field: 'article.title', mode: 'text', fallback: 'Missing title' },
      boundFieldRefs: ['article.title'],
    },
    { id: 'photo', type: 'figure', binding: { field: 'article.photo', mode: 'media' } },
    { id: 'end', type: 'text', content: 'End' },
  ],
  layout: {
    mode: 'place',
    grid: { row: 'token:row.m', gap: 'token:gap.m' },
    frames: {
      wide: {
        cols: 12, ref: true,
        places: {
          photo: { area: [1, 2, 4, 6], z: 2, focal: [0.25, 0.75] },
          title: { area: [3, 6, 5, 13] },
          intro: { area: [8, 4, 10, 9] },
        },
      },
      compact: {
        cols: 6, pin: { by: 'owner', reason: 'Authored layout' },
        places: { photo: { area: [2, 1, 6, 7] }, intro: { area: [6, 2, 9, 7] } },
      },
    },
    relations: [
      { rel: 'lead', block: 'intro' },
      { rel: 'align', blocks: ['title', 'photo'], edge: 'top' },
    ],
  },
});

const cursor = (blockId, offset = 0) => ({ blockId, offset });
const ids = ({ blocks }) => blocks.map(({ id }) => id);
const areas = ({ places = {} }) => Object.fromEntries(Object.entries(places).map(([id, { area }]) => [id, area]));

function assertBindings(doc) {
  const original = fixture();
  assert.deepEqual(doc.boundFieldRefs, original.boundFieldRefs);
  assert.deepEqual(doc.fields, original.fields);
  assert.deepEqual(validateBindings(doc, doc.fields, {
    type: 'page',
    fields: [
      { name: 'article.title', title: 'Title', type: 'string' },
      { name: 'article.photo', title: 'Photo', type: 'image' },
    ],
  }), []);
  for (const block of original.blocks.filter((entry) => entry.binding)) {
    assert.deepEqual(doc.blocks.find(({ id }) => id === block.id), block);
  }
  assert.equal(resolveBlockValue(doc.blocks.find(({ id }) => id === 'title'), doc.fields), 'Live title');
}

test('projection preserves reading order and canvas placements', () => {
  const doc = fixture();
  const flow = projectCanvasToDocFlow(doc);
  assert.deepEqual(flow.blocks, doc.blocks);
  assert.deepEqual(ids(flow), ['intro', 'title', 'photo', 'end']);
  assert.deepEqual(areas(flow), {
    intro: [1, 1, 3, 13], title: [3, 1, 5, 13], photo: [5, 1, 8, 13], end: [8, 1, 9, 13],
  });
  const roundTrip = projectDocFlowToCanvas(flow, doc);
  assert.deepEqual(roundTrip, doc);
  const stacked = projectDocFlowToCanvas(flow, doc, { reflow: true });
  assert.deepEqual(areas(stacked.layout.frames.wide), {
    intro: [1, 4, 3, 9], title: [3, 6, 5, 13], photo: [5, 2, 8, 6], end: [8, 1, 9, 13],
  });
  flow.blocks[0].text = 'Changed';
  assert.equal(doc.blocks[0].text, 'A😀B');
  assert.deepEqual(projectDocFlowToCanvas(flow, doc).layout, doc.layout);
});

test('compact flow uses pinned or derived grid dimensions', () => {
  const doc = fixture();
  const options = { frame: 'compact' };
  const pinned = projectCanvasToDocFlow(doc, options);
  assert.deepEqual(areas(pinned), {
    intro: [1, 1, 4, 7], title: [4, 1, 5, 7], photo: [5, 1, 9, 7], end: [9, 1, 10, 7],
  });
  doc.layout.frames.compact = { cols: 6 };
  const derived = projectCanvasToDocFlow(doc, options);
  assert.deepEqual(areas(derived), {
    intro: [1, 1, 3, 7], title: [3, 1, 5, 7], photo: [5, 1, 8, 7], end: [8, 1, 9, 7],
  });
  assert.deepEqual(projectDocFlowToCanvas(derived, doc), doc);
  const moved = moveFlowBlock(derived, 'end', 0);
  const canvas = projectDocFlowToCanvas(moved.state, doc);
  assert.deepEqual(canvas.layout.frames.wide, doc.layout.frames.wide);
  assert.deepEqual(validateSection(canvas), []);
});

test('Enter splits mirrored text and Backspace rejoins it', () => {
  const doc = fixture();
  const original = projectCanvasToDocFlow(doc);
  const split = splitFlowBlockAt(original, cursor('intro', 2), 'part');
  assert.deepEqual(split.cursor, cursor('part'));
  assert.deepEqual(split.state.blocks.slice(0, 2), [
    { id: 'intro', type: 'paragraph', text: 'A', content: 'A', align: 'start' },
    { id: 'part', type: 'paragraph', text: '😀B', content: '😀B', align: 'start' },
  ]);
  assert.deepEqual(areas(split.state), {
    intro: [1, 1, 3, 13], part: [3, 1, 4, 13], title: [4, 1, 6, 13], photo: [6, 1, 9, 13], end: [9, 1, 10, 13],
  });
  assert.deepEqual(mergeFlowBlocks(split.state, cursor('part', 2)).ops, []);
  const merged = mergeFlowBlocks(split.state, split.cursor);
  assert.deepEqual(merged.cursor, cursor('intro', 1));
  assert.deepEqual(merged.state, original);
  assert.deepEqual(projectDocFlowToCanvas(merged.state, doc), doc);
  assert.deepEqual(doc, fixture());
});

test('text gestures preserve attached fields', () => {
  const doc = fixture();
  const flow = projectCanvasToDocFlow(doc);
  const before = splitFlowBlockAt(flow, cursor('title'), 'before');
  const after = splitFlowBlockAt(before.state, cursor('title', Infinity), 'after');
  assert.deepEqual(ids(after.state), ['intro', 'before', 'title', 'after', 'photo', 'end']);
  assert.equal(after.state.blocks[3].text, '');
  for (const id of ['title', 'after', 'photo', 'end']) {
    assert.deepEqual(mergeFlowBlocks(after.state, cursor(id)).ops, []);
  }
  assertBindings(projectDocFlowToCanvas(after.state, doc));

  const refsOnly = { ...doc.blocks[0], boundFieldRefs: ['article.title'] };
  doc.blocks[0] = refsOnly;
  const split = splitFlowBlockAt(projectCanvasToDocFlow(doc), cursor('intro', 2), 'part');
  assert.deepEqual(split.state.blocks.slice(0, 2), [refsOnly, { id: 'part', type: 'paragraph', text: '' }]);
});

test('structured content and unknown right-block data survive text gestures', () => {
  const doc = fixture();
  const structured = { id: 'rich', type: 'rich-text', content: { blocks: [{ type: 'text', text: 'Words' }] } };
  const custom = { id: 'custom', type: 'paragraph', text: 'Body', annotation: 'Keep' };
  doc.blocks.push(structured, custom);
  const flow = projectCanvasToDocFlow(doc);
  assert.deepEqual(clampFlowCursor(flow, cursor('rich', 99)), cursor('rich', 1));
  assert.deepEqual(mergeFlowBlocks(flow, cursor('rich')).ops, []);
  const split = splitFlowBlockAt(flow, cursor('rich', 1), 'part');
  assert.deepEqual(split.state.blocks.slice(-3), [structured, { id: 'part', type: 'paragraph', text: '' }, custom]);
  assert.deepEqual(mergeFlowBlocks(split.state, cursor('custom')).ops, []);
});

test('insert and move clamp indices and reflow rows', () => {
  const doc = fixture();
  const flow = projectCanvasToDocFlow(doc);
  const block = { id: '__proto__', type: 'paragraph', text: 'Append' };
  const inserted = insertFlowBlock(flow, Infinity, block);
  block.text = 'Changed';
  assert.deepEqual(inserted.cursor, cursor('__proto__'));
  assert.equal(inserted.state.blocks.at(-1).text, 'Append');
  assert.throws(() => insertFlowBlock(flow, 0, { ...block, id: 'intro' }), { code: 'id' });
  assert.throws(() => splitFlowBlockAt(flow, cursor('intro'), 'title'), { code: 'id' });
  const moved = moveFlowBlock(inserted.state, '__proto__', -20);
  assert.deepEqual(ids(moved.state), ['__proto__', 'intro', 'title', 'photo', 'end']);
  assert.deepEqual(moveFlowBlock(moved.state, '__proto__', -1).ops, []);
  assert.deepEqual(moveFlowBlock(moved.state, 'missing', 2).ops, []);
  const canvas = projectDocFlowToCanvas(moved.state, doc);
  assert.deepEqual(validateSection(canvas), []);
  assert.deepEqual(areas(canvas.layout.frames.wide), {
    ['__proto__']: [1, 1, 2, 13], intro: [2, 4, 4, 9], title: [4, 6, 6, 13],
    photo: [6, 2, 9, 6], end: [9, 1, 10, 13],
  });
  assert.deepEqual(canvas.layout.frames.wide.places.photo, { area: [6, 2, 9, 6], z: 2, focal: [0.25, 0.75] });
  assertBindings(canvas);
});

test('cursor boundaries are deterministic', () => {
  const doc = fixture();
  const flow = projectCanvasToDocFlow(doc);
  for (const [offset, expected] of [[-Infinity, 0], [NaN, 0], [2.9, 1], [3.9, 3], [Infinity, 4]]) {
    assert.deepEqual(clampFlowCursor(flow, cursor('intro', offset)), cursor('intro', expected));
  }
  assert.deepEqual(clampFlowCursor(flow, cursor('gone', 15)), cursor('intro'));
  assert.deepEqual(clampFlowCursor(flow, cursor('photo', 80)), cursor('photo', 1));
  assert.deepEqual(splitFlowBlockAt(flow, cursor('gone'), 'part').ops, []);
  const empty = projectCanvasToDocFlow({ ...doc, blocks: [], layout: {
    ...doc.layout, frames: { wide: { cols: 12, ref: true, places: {} } }, relations: [],
  } });
  assert.equal(clampFlowCursor(empty), null);
  assert.deepEqual(mergeFlowBlocks(empty, cursor('gone')).ops, []);
  const first = insertFlowBlock(empty, -10, { id: 'first', type: 'paragraph', text: '' });
  assert.deepEqual(areas(first.state), { first: [1, 1, 2, 13] });
  assert.deepEqual(clampFlowCursor(first.state, cursor('first', 40)), cursor('first'));
});

test('merge prunes placements and relation endpoints and undo restores them', () => {
  const doc = fixture();
  doc.blocks.splice(1, 0, { id: 'tail', type: 'paragraph', text: 'Tail' });
  doc.layout.frames.wide.places.tail = { area: [10, 4, 11, 9] };
  doc.layout.frames.compact.places.tail = { area: [9, 2, 10, 7] };
  doc.layout.relations.push(
    { rel: 'lead', block: 'tail' },
    { rel: 'align', blocks: ['intro', 'tail', 'photo'], edge: 'top' },
    { rel: 'align', blocks: ['tail', 'intro'], edge: 'left' },
  );
  const merged = mergeFlowBlocks(projectCanvasToDocFlow(doc), cursor('tail'));
  const history = createStack({ apply: applyFlowOp });
  const { section } = history.gesture(doc, 'Joined paragraphs', merged.ops);
  assert.equal(merged.ops.length, 1);
  assert.equal(history.steps().length, 1);
  assert.deepEqual(section, projectDocFlowToCanvas(merged.state, doc));
  assert.deepEqual(validateSection(section), []);
  assert.deepEqual(section.layout.relations, [
    ...doc.layout.relations.slice(0, 2), { rel: 'align', blocks: ['intro', 'photo'], edge: 'top' },
  ]);
  assert.equal(Object.hasOwn(section.layout.frames.compact.places, 'tail'), false);
  assert.deepEqual(history.undo(section).section, doc);
  assert.deepEqual(history.redo(doc).section, section);
});

test('history composes gestures and refuses stale edits atomically', () => {
  const doc = fixture();
  const flow = projectCanvasToDocFlow(doc);
  const split = splitFlowBlockAt(flow, cursor('intro', 1), 'part');
  const moved = moveFlowBlock(split.state, 'photo', 0);
  const history = createStack({ apply: applyFlowOp });
  const { section: middle } = history.gesture(doc, 'Split paragraph', split.ops);
  const { section: end } = history.gesture(middle, 'Moved photo', moved.ops);
  assertBindings(end);
  assert.deepEqual(history.undo(end).section, middle);
  assert.deepEqual(history.undo(middle).section, doc);
  assert.deepEqual(history.redo(doc).section, middle);
  assert.deepEqual(history.redo(middle).section, end);

  const newer = { ...doc, _rev: '8', fields: { ...doc.fields, subtitle: 'Live edit' } };
  const accepted = applyFlowOp(newer, split.ops[0]);
  assert.equal(accepted.section._rev, '8');
  assert.deepEqual(accepted.section.fields, newer.fields);
  assert.deepEqual(applyFlowOp(accepted.section, accepted.inverse).section, newer);

  const stale = structuredClone(middle);
  stale.blocks[0].text = 'New text';
  const steps = history.steps();
  assert.throws(() => history.gesture(stale, 'Moved photo', moved.ops), { code: 'stale' });
  assert.deepEqual(history.steps(), steps);
  assert.equal(history.isOpen(), false);
});
