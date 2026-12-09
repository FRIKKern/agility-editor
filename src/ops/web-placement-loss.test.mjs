import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { webPlacementLoss } from './web-placement-loss.js';

test('reports the first side-by-side block in reference-frame reading order', () => {
  const places = { right: { area: [1, 3, 3, 5] }, left: { area: [1, 1, 2, 3] } };
  const layout = { mode: 'place', frames: { compact: { cols: 4, places }, wide: { ref: true, cols: 4, places } } };
  const blocks = [{ id: 'right' }, { id: 'left' }];
  deepEqual(webPlacementLoss({ layout, blocks }), {
    path: 'layout', reason: 'Web placement becomes a single-column stack.', blockId: 'left',
  });
  equal(webPlacementLoss({ layout, blocks: blocks.slice(0, 1) }), undefined, 'ignores blocks no longer on the page');

  layout.frames.wide.places = { ...places, left: { area: [3, 1, 4, 3] } };
  equal(webPlacementLoss({ layout, blocks }), undefined, 'ignores side-by-side blocks outside the reference frame');
});

test('does not report placement loss without a reference frame', () => {
  equal(webPlacementLoss(undefined), undefined);
  const blocks = [{ id: 'one' }, { id: 'two' }];
  for (const layout of [undefined, {}, { mode: 'place' }]) {
    equal(webPlacementLoss({ layout, blocks }), undefined);
  }
});
