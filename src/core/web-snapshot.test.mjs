import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import { buildWebSnapshot } from './web-snapshot.js';

/** @typedef {import('../model/types.js').Section} Section */

/** @returns {Section} */
function section() {
  return {
    id: 'story', type: 'section',
    blocks: [
      { id: 'body', type: 'paragraph', text: 'Opening paragraph' },
      { id: 'hero', type: 'heading', level: 1, heading: 'Headline', intent: { priority: 2 } },
      { id: 'art', type: 'figure' },
      { id: 'note', type: 'text' },
    ],
    layout: {
      mode: 'place', grid: { row: 'token:row.s', gap: 'token:gap.s' },
      relations: [{ rel: 'lead', block: 'hero' }],
      frames: {
        compact: { cols: 2, places: { art: { area: [2, 1, 3, 3], focal: [1, 0] }, hero: { area: [1, 1, 2, 3] } } },
        wide: { cols: 4, ref: true, places: {
          art: { area: [4, 3, 5, 5], focal: [0.25, 0.75] },
          hero: { area: [1, 2, 3, 5], z: 2 },
          body: { area: [2, 1, 4, 3], z: -1 },
        } },
      },
    },
  };
}

test('snapshots use the three canonical Web widths and the responsive source frame', () => {
  const { surface, sectionId, frames } = buildWebSnapshot(section());
  assert.equal(surface, 'web');
  assert.equal(sectionId, 'story');
  assert.deepEqual(Object.entries(frames).map(([view, { viewportWidth, width, sourceFrame, pinned, cols, height }]) =>
    [view, viewportWidth, width, sourceFrame, pinned, cols, height]), [
    ['wide', 1280, 1280, 'wide', true, 4, 192],
    ['sheet', 768, 768, 'wide', true, 4, 192],
    ['compact', 360, 360, 'compact', true, 2, 152],
  ]);
  assert.deepEqual(frames.wide.blocks.map(({ box }) => box), [
    { x: 0, y: 40, width: 636, height: 72 },
    { x: 322, y: 0, width: 958, height: 72 },
    { x: 644, y: 120, width: 636, height: 32 },
    { x: 0, y: 160, width: 1280, height: 32 },
  ]);
  assert.deepEqual(frames.sheet.blocks[1].box, { x: 194, y: 0, width: 574, height: 72 });
  assert.deepEqual(frames.compact.blocks.map(({ id, area }) => [id, area]), [
    ['body', [3, 1, 4, 3]], ['hero', [1, 1, 2, 3]], ['art', [2, 1, 3, 3]], ['note', [4, 1, 5, 3]],
  ]);
  assert.deepEqual(frames.compact.blocks[0].box, { x: 0, y: 80, width: 360, height: 32 });
});

test('authored reading order, overlap and focal points are retained independently of visual order', () => {
  const { frames } = buildWebSnapshot(section());
  for (const frame of Object.values(frames)) {
    assert.deepEqual(frame.blocks.map(({ id, readingOrderIndex }) => [id, readingOrderIndex]),
      [['body', 0], ['hero', 1], ['art', 2], ['note', 3]]);
  }
  assert.deepEqual(frames.wide.blocks.map(({ z, focal }) => [z, focal]),
    [[-1, null], [2, null], [0, [0.25, 0.75]], [0, null]]);
  assert.deepEqual(frames.sheet.blocks[2].focal, [0.25, 0.75]);
  assert.deepEqual(frames.compact.blocks[2].focal, [1, 0]);
  assert.equal(frames.compact.blocks[1].z, 0);
});

test('focal weights reflect frame geometry, authored priority and the lead relation', () => {
  const { frames } = buildWebSnapshot(section());
  for (const { blocks } of Object.values(frames)) {
    const emphasis = [1, 6, 1, 1];
    const areas = blocks.map(({ box }, index) => box.width * box.height * emphasis[index]);
    const sum = areas.reduce((total, area) => total + area, 0);
    for (const [index, { focalWeight }] of blocks.entries()) {
      assert.ok(Math.abs(focalWeight - areas[index] / sum) < 1e-12);
    }
  }
  assert.notEqual(frames.wide.blocks[1].focalWeight, frames.compact.blocks[1].focalWeight);
  assert.ok(frames.compact.blocks[1].focalWeight > frames.compact.blocks[0].focalWeight);
});

test('derived geometry uses the reference stack and focal points while indices follow authored order', () => {
  const input = section();
  delete input.layout.frames.compact.places;
  const { compact } = buildWebSnapshot(input).frames;
  assert.equal(compact.sourceFrame, 'compact');
  assert.equal(compact.pinned, false);
  assert.deepEqual(compact.blocks.map(({ id, area, focal }) => [id, area, focal]), [
    ['body', [1, 1, 3, 3], null], ['hero', [3, 1, 5, 3], null],
    ['art', [5, 1, 6, 3], [0.25, 0.75]], ['note', [6, 1, 7, 3], null],
  ]);
  assert.equal(compact.height, 232);
});

test('an absent compact frame is the derived one wide implies; an empty pin stacks at its own column count', () => {
  const input = section();
  input.layout.frames.compact.places = {};
  const pinned = buildWebSnapshot(input).frames.compact;
  assert.equal(pinned.pinned, true);
  assert.deepEqual(pinned.blocks.map(({ area }) => area), [[1, 1, 2, 3], [2, 1, 3, 3], [3, 1, 4, 3], [4, 1, 5, 3]]);
  delete input.layout.frames.compact;
  // A wide-only section: the phone gets the M0 suggestion in 8 columns, never the wide boxes.
  const implied = buildWebSnapshot(input).frames.compact;
  assert.equal(implied.sourceFrame, 'compact');
  assert.equal(implied.pinned, false);
  assert.equal(implied.cols, 8);
  assert.deepEqual(implied.blocks.map(({ id, area, focal }) => [id, area, focal]), [
    ['body', [1, 1, 3, 9], null], ['hero', [3, 1, 5, 9], null],
    ['art', [5, 1, 6, 9], [0.25, 0.75]], ['note', [6, 1, 7, 9], null],
  ]);
  const stored = structuredClone(input);
  stored.layout.frames.compact = { cols: 8 };
  assert.deepEqual(buildWebSnapshot(input), buildWebSnapshot(stored));
});

test('resolved tracks capture nonuniform columns, grown rows and independent gutters', () => {
  const { wide, sheet } = buildWebSnapshot(section(), { wide: {
    width: 241, columnGap: 2, rowGap: 3,
    columnWidths: [40, 50, 65, 80], rowHeights: [30, 68, 44, 25, 20],
  } }).frames;
  assert.equal(wide.viewportWidth, 1280);
  assert.equal(wide.width, 241);
  assert.equal(wide.height, 199);
  assert.equal(sheet.width, 768);
  assert.deepEqual(wide.blocks.map(({ box }) => box), [
    { x: 0, y: 33, width: 92, height: 115 },
    { x: 42, y: 0, width: 199, height: 101 },
    { x: 94, y: 151, width: 147, height: 25 },
    { x: 0, y: 179, width: 241, height: 20 },
  ]);
});

test('typography describes the canvas heading scale and body size', () => {
  const input = section();
  delete input.layout.frames.compact;
  input.layout.frames.wide.places = {};
  input.layout.relations = [];
  input.blocks = [1, 2, 3, 4, 5, 6, -2, 8, 2.6, '1', NaN, undefined].map((level, index) =>
    ({ id: String(index), type: 'heading', level }));
  input.blocks.push({ id: 'copy', type: 'paragraph' }, { id: 'legacy', type: 'hero', heading: 'Lead', level: 1 });
  const { compact } = buildWebSnapshot(input).frames;
  assert.deepEqual(compact.blocks.map(({ typographyScale }) => typographyScale),
    [2, 1.5, 1.17, 1, 0.83, 0.67, 2, 0.67, 1.17, 1.5, 1.5, 1.5, 1, 2]);
});

test('binding markers preserve paths for unresolved fields and coalesce legacy and intent references', () => {
  const input = section();
  Object.assign(input.blocks[1], {
    binding: { field: 'story.title', mode: 'text', fallback: 'fallback copy' },
    boundFieldRefs: ['story.title', 'story.kicker', 'bad path'],
    intent: { priority: 2, boundFieldRefs: ['story.title', 'story.subtitle'] },
  });
  input.blocks[2].binding = { field: 'cover.asset', mode: 'media' };
  input.blocks[3].intent = { boundFieldRefs: ['note.final'] };
  for (const { blocks } of Object.values(buildWebSnapshot(input).frames)) {
    assert.deepEqual(blocks.map(({ boundFieldRefs }) => boundFieldRefs), [
      [], ['story.kicker', 'story.subtitle', 'story.title'], ['cover.asset'], ['note.final'],
    ]);
    assert.equal(JSON.stringify(blocks).includes('fallback copy'), false);
  }
});

test('snapshots are detached and byte-stable when layout maps and reference lists are reordered', () => {
  const input = section();
  input.blocks[2].intent = { boundFieldRefs: ['story.title', 'cover.asset'] };
  const original = structuredClone(input);
  const snapshot = buildWebSnapshot(input);
  assert.deepEqual(input, original);
  const reverse = (object) => Object.fromEntries(Object.entries(object).reverse());
  input.layout.frames = reverse(input.layout.frames);
  input.layout.frames.wide.places = reverse(input.layout.frames.wide.places);
  input.blocks[2].intent = { boundFieldRefs: ['cover.asset', 'story.title'] };
  assert.equal(JSON.stringify(buildWebSnapshot(input)), JSON.stringify(snapshot));
  const art = snapshot.frames.wide.blocks[2];
  art.area[0] = 3;
  art.box.x = 0;
  art.focal[0] = 1;
  art.boundFieldRefs.pop();
  assert.deepEqual(input.layout.frames.wide.places.art, original.layout.frames.wide.places.art);
  assert.deepEqual(snapshot.frames.sheet.blocks[2].area, [4, 3, 5, 5]);
  assert.deepEqual(snapshot.frames.sheet.blocks[2].focal, [0.25, 0.75]);
  assert.deepEqual(snapshot.frames.sheet.blocks[2].boundFieldRefs, ['cover.asset', 'story.title']);
});

test('prototype-named block ids remain ordinary ids across explicit and derived layouts', () => {
  const input = section();
  input.blocks = [{ id: '__proto__', type: 'text' }, { id: 'constructor', type: 'text' }];
  input.layout.relations = [];
  input.layout.frames.wide.places = { ['__proto__']: { area: [2, 2, 4, 4] } };
  delete input.layout.frames.compact.places;
  const { wide, compact } = buildWebSnapshot(input).frames;
  assert.deepEqual(wide.blocks.map(({ area }) => area), [[2, 2, 4, 4], [4, 1, 5, 5]]);
  assert.deepEqual(compact.blocks.map(({ area }) => area), [[1, 1, 3, 3], [3, 1, 4, 3]]);
});

test('a valid empty section still describes all frames with zero height', () => {
  const input = section();
  input.blocks = [];
  input.layout.relations = [];
  input.layout.frames.wide.places = {};
  delete input.layout.frames.compact.places;
  const { frames } = buildWebSnapshot(input);
  for (const { blocks, height } of Object.values(frames)) {
    assert.deepEqual(blocks, []);
    assert.equal(height, 0);
  }
});

test('rejects ambiguous block identity, invalid grid boxes and unusable metrics', () => {
  const input = section();
  assert.throws(() => buildWebSnapshot({ ...input, blocks: [input.blocks[0], input.blocks[0]] }), /unique/);
  assert.throws(() => buildWebSnapshot(input, { wide: { columnGap: -1 } }), /nonnegative gaps/);
  assert.throws(() => buildWebSnapshot(input, { wide: { width: NaN } }), /positive grid width/);
  assert.throws(() => buildWebSnapshot(input, { wide: { columnWidths: [10] } }), /4 resolved column tracks/);
  assert.throws(() => buildWebSnapshot(input, { wide: { rowHeights: [1, 2, 3, Infinity, 5] } }), /5 resolved row/);
  input.layout.frames.wide.places.hero.area[3] = 6;
  assert.throws(() => buildWebSnapshot(input), /past the last line/);
});

test('the editor starting section snapshots every block at each preview width', () => {
  const input = createM1Page();
  const { frames } = buildWebSnapshot(input);
  for (const { blocks, width, height } of Object.values(frames)) {
    assert.deepEqual(blocks.map(({ id }) => id), input.blocks.map(({ id }) => id));
    for (const { box } of blocks) {
      assert.ok(box.x >= 0 && box.x + box.width <= width + 1e-10);
      assert.ok(box.y >= 0 && box.y + box.height <= height);
    }
  }
});
