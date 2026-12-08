import assert from 'node:assert/strict';
import { test } from 'node:test';
import { boxOf } from '../core/gesture/drop.js';
import { suggestCompact } from '../geometry/derive.js';
import { demoSection } from './demo.js';
import {
  bindingField, fieldLabel, gridMetrics, halfCell, hitTest, PART, projectBox, projectFrame, rasterize, resolveFrame,
  WIDTHS,
} from './project.js';

test('five fixed widths use the same zoom, 24 wide tracks, and the shared compact derivation', () => {
  const metrics = gridMetrics(demoSection.layout.grid);
  const samples = WIDTHS.map((width) => {
    const resolved = resolveFrame(demoSection, width);
    const frame = projectFrame(resolved, demoSection.blocks, width, 144, metrics, null);
    assert.ok(Math.abs(frame.measure.colEnd.at(-1) - width) < 1e-9);
    assert.equal(frame.scale, 0.1);
    return [resolved.name, frame.measure.cols.length, frame.sheetColumns];
  });
  assert.deepEqual(samples, [
    ['compact', 8, 36], ['wide', 24, 77], ['wide', 24, 102], ['wide', 24, 128], ['wide', 24, 144],
  ]);
  const wide = resolveFrame(demoSection, 1440);
  const compact = resolveFrame(demoSection, 360);
  assert.deepEqual(compact.places, suggestCompact(demoSection, wide.frame, 8));

  const section = structuredClone(demoSection);
  const places = { title: { area: /** @type {[number, number, number, number]} */ ([3, 2, 7, 8]) } };
  section.layout.frames.compact.places = places;
  assert.equal(resolveFrame(section, 360).places, places);
  delete section.layout.frames.compact;
  assert.equal(resolveFrame(section, 360).name, 'wide');
});

test('projection uses shared box edges, preserves reading order and stacks unplaced children', () => {
  const section = structuredClone(demoSection);
  const frame = section.layout.frames.wide;
  delete frame.places.checklist;
  frame.places.title.z = 2;
  const resolved = resolveFrame(section, 1440);
  const projection = projectFrame(resolved, section.blocks, 1440, 120, gridMetrics(section.layout.grid), 'title');
  assert.deepEqual(projection.boxes.map(({ block }) => block.id), section.blocks.map(({ id }) => id));
  const [title, ...rest] = projection.boxes;
  assert.deepEqual(title.bounds, projectBox(boxOf(projection.measure, frame.places.title.area), projection.scale));
  assert.deepEqual(rest.at(-1).area, [14, 1, 15, 25]);
  assert.equal(rest.at(-1).placed, false);
  assert.equal(title.handles.length, 8);
  assert.deepEqual(title.handles.map(({ dir }) => dir).sort(), ['e', 'n', 'ne', 'nw', 's', 'se', 'sw', 'w']);
});

test('half cells retain both edge orientations and the exact selected outline', () => {
  const section = structuredClone(demoSection);
  section.blocks = section.blocks.slice(0, 1);
  section.layout.frames.wide.places = { title: { area: [2, 1, 3, 5] } };
  const grid = projectFrame(resolveFrame(section, 1440), section.blocks, 1440, 144, { row: 20, gap: 10 }, 'title');
  const { bounds } = grid.boxes[0];
  assert.deepEqual([bounds.top, bounds.bottom], [3, 5]);
  const raster = rasterize(grid, 3);
  assert.deepEqual(halfCell(raster, 3, 1), { glyph: '▄', ink: PART.selection, ground: PART.sheet });
  assert.deepEqual(halfCell(raster, 3, 2), { glyph: '▀', ink: PART.selection, ground: PART.sheet });
  const handle = grid.boxes[0].handles.find(({ dir }) => dir === 'se');
  assert.equal(hitTest(raster, handle.x, handle.y).dir, 'se');
  assert.equal(hitTest(rasterize(grid, 1, 2), handle.x, 0).dir, 'se');
});

test('overlapping boxes use z order and later siblings break ties', () => {
  const section = structuredClone(demoSection);
  section.blocks = section.blocks.slice(0, 2);
  section.layout.frames.wide.places = {
    title: { area: [1, 1, 6, 10], z: 2 },
    summary: { area: [1, 1, 6, 10], z: 1 },
  };
  const hit = () => {
    const grid = projectFrame(resolveFrame(section, 1440), section.blocks, 1440, 144, { row: 40, gap: 0 }, null);
    return hitTest(rasterize(grid, 8), 3, 2).box.block.id;
  };
  assert.equal(hit(), 'title');
  section.layout.frames.wide.places.summary.z = 2;
  assert.equal(hit(), 'summary');
});

test('binding labels tolerate older blocks and preserve exact dotted paths', () => {
  const [title, summary] = demoSection.blocks;
  assert.equal(bindingField(summary), null);
  assert.equal(bindingField({ ...title, binding: { field: 7 } }), null);
  assert.equal(fieldLabel(bindingField(title)), 'doc.title');
  assert.equal(fieldLabel('details.title'), 'doc.details.title');
  assert.equal(fieldLabel('doc.title'), 'doc.title');
});
