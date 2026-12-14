import assert from 'node:assert/strict';
import { boxOf } from '../../src/core/gesture/drop.js';
import { startDrag, updateDrag, dropDragOps } from '../../src/core/gesture/drag.js';
import { startResize, updateResize, endResize } from '../../src/core/gesture/resize.js';
import { applyEditorOp } from '../../src/element/proof.js';
import { groupPlaceOps } from '../../src/core/keys/group-lift.js';
import { placeOpFor } from '../../src/core/keys/lift.js';
import { snapshot } from '../../src/geometry/snapshot.js';
import { measureTextBlock } from '../../src/geometry/text-fit.js';
import { createStack } from '../../src/history/stack.js';
import { readingOrder, validateSection } from '../../src/model/place.js';
import { planAlignMiddle, planBulkAlign, planCompactStep, planLayerStep } from '../../src/ops/selection-ops.js';

function fluidGrid({ layout, section, oracle, before }) {
  const phone = layout === 'mobile';
  const tracks = phone ? 8 : 24;
  const width = oracle.frameWidth;
  const inner = phone ? width * 0.88 : Math.min(1400, width * 0.92);
  const margin = (width - inner) / 2 - section.gap;
  const cell = (inner + section.gap) / tracks - section.gap;
  const cols = [margin, ...Array(tracks).fill(cell), margin];
  const rows = Array(before.rows).fill(phone ? 24 : inner * 0.0215);
  return snapshot({ left: 0, cols, rows, columnGap: section.gap, rowGap: section.rowGap });
}

function normalizePhoneText(places, content, grid) {
  let stretch = 0;
  for (const [id, place] of Object.entries(places).sort(([, first], [, second]) => first.area[0] - second.area[0])) {
    const [top, left, bottom, right] = place.area;
    const { html } = content[id];
    const span = bottom - top;
    let height = span;
    if (html) {
      const heading = /^<h[1-6]\b/i.test(html);
      const block = { type: heading ? 'heading' : 'text', text: html.replace(/<[^>]*>/g, '') };
      const width = boxOf(grid, place.area).width - 2 * grid.cg;
      const size = measureTextBlock(block, { width, zoom: heading ? 1.75 : 1 });
      height = Math.max(span, (size.requiredHeight + grid.rg) / grid.pitch);
    }
    const start = top + Math.round(stretch);
    place.area = [start, left, start + Math.ceil(height), right];
    stretch += height - span;
  }
}

function buttonOps(section, frame, ids, button) {
  switch (button) {
    case 'Move Forward': return planLayerStep(section, frame, ids[0], 'forward');
    case 'Move Backward': return planLayerStep(section, frame, ids[0], 'backward');
    case 'Move Down': return planCompactStep(section, ids[0], 'down');
    case 'Move Up': return planCompactStep(section, ids[0], 'up');
    case 'Align Group>Align Left': return planBulkAlign(section, frame, ids, 'left');
    case 'Align Group>Align Vertical Center': return planAlignMiddle(section, frame, ids);
    default: throw new Error(`unknown trace button: ${button}`);
  }
}

function heldScroll(view, offset) {
  if (!view) return 0;
  const remaining = view.innerHeight - view.blockTop - offset;
  return remaining >= 0 && remaining <= 60 ? 10 * (1 + Math.floor(remaining / 10)) : 0;
}

function gestureOps(section, frame, grid, gesture, view) {
  const { target, also = [], kind, by, handle, grab = [0.5, 0.5] } = gesture;
  const ids = [target, ...also];
  const places = section.layout.frames[frame].places;
  for (const id of ids) assert.ok(Object.hasOwn(places, id), 'selection must be placed');
  if (kind === 'button') return buttonOps(section, frame, ids, gesture.button);
  if (kind === 'key') {
    assert.equal(gesture.keys.length, 1);
    const event = { key: gesture.keys[0], shiftKey: gesture.shift, altKey: gesture.alt,
      ctrlKey: gesture.ctrl, metaKey: gesture.meta };
    if (also.length) return groupPlaceOps(section, { frame, ids }, event);
    return [placeOpFor(section, { frame, id: target }, event)].filter(Boolean);
  }
  assert.ok(kind === 'resize' || kind === 'drag', 'unsupported gesture');
  const box = boxOf(grid, places[target].area);
  const press = { x: box.x + grab[0] * box.width, y: box.y + grab[1] * box.height,
    shift: gesture.shift, alt: gesture.alt };
  const horizontal = by.cols * (grid.colStart[2] - grid.colStart[1]);
  const vertical = by.rows * grid.pitch;
  const scroll = kind === 'drag' ? heldScroll(view, grab[1] * box.height + vertical) : 0;
  const point = { ...press, x: press.x + horizontal, y: press.y + vertical + scroll };
  if (kind === 'resize') {
    const pull = startResize(section, frame, target, handle, press, grid);
    return [endResize(updateResize(pull, point))].filter(Boolean);
  }
  const drag = startDrag(section, frame, ids, press, grid);
  assert.ok(drag);
  return dropDragOps(section, updateDrag(drag, point));
}

// The pinned drops describe the free pull and the translated box. Check both verbatim in a separate
// control, then require the editor's modifier semantics for the same pointer travel.
function modifiedDrop(before, after, gesture, grid) {
  const { target } = gesture;
  const home = before.blocks[target];
  const landed = after.blocks[target];
  if (gesture.kind === 'drag' && gesture.alt) {
    const front = Math.max(...Object.values(before.blocks).map(place => place.z ?? 0));
    const blocks = {};
    for (const [id, place] of Object.entries(before.blocks)) {
      blocks[id] = place;
      if (id === target) blocks[`${id}-copy`] = { ...landed, z: front + 1 };
    }
    return { rows: after.rows, blocks };
  }
  assert.equal(gesture.kind, 'resize');
  assert.equal(gesture.shift, true);
  assert.equal(gesture.handle, 'se');
  const original = boxOf(grid, home.area);
  const width = boxOf(grid, landed.area).width;
  const height = original.height * width / original.width;
  const [top, left, , right] = landed.area;
  const bottom = top + Math.max(1, Math.round((height + grid.rg) / grid.pitch));
  const blocks = { ...after.blocks, [target]: { ...landed, area: [top, left, bottom, right] } };
  return { rows: Math.max(before.rows, ...Object.values(blocks).map(place => place.area[2] - 1)), blocks };
}

export function replay({ id, layout, section, oracle, content, before, gesture, view, after, undo, nativeGrid }) {
  assert.ok(layout === 'mobile' || layout === 'desktop');
  const frame = layout === 'mobile' ? 'compact' : 'wide';
  const grid = nativeGrid ?? fluidGrid({ layout, section, oracle, before });
  const places = structuredClone(before.blocks);
  assert.ok(Object.keys(places).length);
  if (!nativeGrid && frame === 'compact' && gesture.kind !== 'button') normalizePhoneText(places, content, grid);
  /** @type {import('../../src/model/types.js').Section} */
  const initial = {
    id: section.id, type: 'section',
    blocks: Object.keys(places).map(key => ({ id: key, type: content[key].type })),
    layout: { mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [],
      frames: { wide: { cols: 24 }, compact: { cols: 8 }, [frame]: { ref: true, cols: grid.cols.length, places } } },
  };
  assert.deepEqual(validateSection(initial), []);
  const context = { initial, frame, grid, view, id, before, undo };
  const ratioPull = gesture.kind === 'resize' && gesture.shift;
  const dragCopy = gesture.kind === 'drag' && gesture.alt;
  if (!nativeGrid && (ratioPull || dragCopy)) {
    const { kind, target, by, grab, handle } = gesture;
    checkCycle(context, { kind, target, by, grab, handle }, after);
    return checkCycle(context, gesture, modifiedDrop(before, after, gesture, grid));
  }
  return checkCycle(context, gesture, after);
}

function checkCycle({ initial, frame, grid, view, id, before, undo }, gesture, after) {
  const baseline = structuredClone(initial);
  const history = createStack({ apply: applyEditorOp });
  const ops = gestureOps(initial, frame, grid, gesture, view);
  const result = history.gesture(initial, id, ops).section;
  function check(actual, expected, phase) {
    assert.deepEqual(validateSection(actual), []);
    const wanted = structuredClone(baseline);
    if (gesture.kind === 'drag' && gesture.alt && phase !== 'undo') {
      const index = wanted.blocks.findIndex(block => block.id === gesture.target);
      wanted.blocks.splice(index + 1, 0, { ...wanted.blocks[index], id: `${gesture.target}-copy` });
    }
    assert.deepEqual(readingOrder(actual), Object.keys(expected.blocks), `${id} ${phase} order`);
    wanted.layout.frames[frame].places = expected.blocks;
    assert.deepEqual(actual, wanted, `${id} ${phase} placements`);
    const boxes = Object.values(actual.layout.frames[frame].places);
    assert.equal(Math.max(before.rows, ...boxes.map(place => place.area[2] - 1)), expected.rows, `${id} ${phase} rows`);
  }
  check(result, after, 'drop');
  assert.equal(undo.restored, true);
  assert.equal(undo.steps, 1);
  const changed = ops.length > 0;
  if (changed) assert.notDeepEqual(result, baseline, 'no-op gestures must not make an undo step');
  else assert.equal(gesture.kind, 'drag', 'only a drag below the snap threshold may emit no ops');
  assert.equal(history.steps().length, changed ? 1 : 0);
  const back = history.undo(result);
  assert.equal(!!back, changed);
  const restored = back?.section ?? result;
  check(restored, undo.afterUndo, 'undo');
  assert.deepEqual(restored, baseline);
  const again = history.redo(restored);
  assert.equal(!!again, changed);
  check(again?.section ?? restored, after, 'redo');
  return result;
}
