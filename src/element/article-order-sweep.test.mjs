import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startPage } from '../../scripts/lib/start-page.mjs';
import { reorderArticle } from '../canvas/article-flow.js';
import { compactOrder } from '../canvas/article-order.js';
import { applyMoveBlock } from '../ops/move-block.js';
import { applyOp } from '../ops/place.js';

/** @import { Section } from '../model/types.js' */

/** @param {Section} section */
function overlaps(section, frame) {
  const entries = Object.entries(section.layout.frames[frame].places);
  const pairs = [];
  for (const [i, [id, { area: a }]] of entries.entries()) {
    for (const [other, { area: b }] of entries.slice(i + 1)) {
      if (a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]) pairs.push([id, other].sort().join('/'));
    }
  }
  return pairs.sort();
}

/** @param {Section} section */
function move(section, id, to, frame, label) {
  const ops = reorderArticle(section, id, to, frame);
  assert.equal(ops[0]?.op, 'move-block', label);
  const next = ops.reduce((current, op) => op.op === 'move-block'
    ? applyMoveBlock(current, op).section : applyOp(current, op).section, section);
  assert.equal(next.blocks[to].id, id, label);
  for (const name of ['wide', 'compact']) {
    // The inverse move must not introduce an overlap either, so the exact set of pairs is invariant.
    assert.deepEqual(overlaps(next, name), overlaps(section, name), label);
  }
  return next;
}

function sample(draw, mode) {
  const page = startPage();
  const { wide, compact } = page.layout.frames;
  const count = 4 + draw(5);
  while (page.blocks.length < count) {
    const id = 'extra' + page.blocks.length;
    page.blocks.push({ id, type: 'paragraph', text: id });
  }
  let wideRow = 1, row = 1 + draw(3);
  const join = 1 + draw(count - 1);
  for (const [i, { id }] of page.blocks.entries()) {
    const height = 1 + draw(8);
    wide.places[id] = { area: [wideRow, 5, wideRow + height, 21] };
    wideRow += height + draw(3);
    if (mode === 'overlap' && i === join) row--;
    if (mode === 'scattered') row = i === join ? row - 1 : 1 + draw(6);
    const bottom = row + 1 + draw(9);
    // Vary both column edges. All boxes cross the middle of Compact, including nested overlays.
    compact.places[id] = { area: [row, 1 + draw(4), bottom, 6 + draw(4)], z: draw(3) };
    row = bottom + (i + 1 === join ? 0 : draw(4));
  }
  return page;
}

test('random article moves preserve overlapping pairs and reverse exactly from either frame', () => {
  let seed = 937;
  const draw = limit => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return Math.floor(seed / 4294967296 * limit);
  };
  for (const mode of ['clear', 'overlap', 'scattered']) {
    for (let run = 0; run < 80; run++) {
      const page = sample(draw, mode);
      const count = page.blocks.length, from = draw(count), to = (from + 1 + draw(count - 1)) % count;
      const id = page.blocks[from].id;
      for (const frame of ['wide', 'compact']) {
        const label = `${mode} #${run} from ${frame}: ${from} to ${to}`;
        const before = structuredClone(page);
        const next = move(page, id, to, frame, label);
        assert.deepEqual(page, before, label);
        if (mode === 'clear') {
          assert.equal(compactOrder(next).different, false, label);
        } else {
          assert.ok(overlaps(page, 'compact').length, label);
          assert.deepEqual(next.layout.frames.compact, page.layout.frames.compact, label);
        }
        assert.deepEqual(move(structuredClone(next), id, from, frame, label), before, label);
      }
    }
  }
});
