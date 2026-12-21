import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startPage } from '../../scripts/lib/start-page.mjs';
import { reorderArticle } from '../canvas/article-flow.js';
import { compactOrder } from '../canvas/article-order.js';
import { createSession } from '../core/session.js';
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
  if (mode === 'middle' || mode === 'both') delete compact.places[page.blocks[1 + draw(count - 2)].id];
  if (mode === 'tail' || mode === 'both') delete compact.places[page.blocks[count - 1].id];
  return page;
}

function random(seed) {
  return limit => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return Math.floor(seed / 4294967296 * limit);
  };
}

test('random article moves preserve overlapping pairs and reverse exactly from either frame', () => {
  const draw = random(937);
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

test('independent stacks stay independent through matching, reopening and reversing several Wide moves', () => {
  const draw = random(1937);
  for (let run = 0; run < 80; run++) {
    const page = sample(draw, 'clear');
    const compact = page.layout.frames.compact;
    const ids = page.blocks.map(block => block.id);
    const count = ids.length;
    const step = () => {
      const from = draw(count);
      return { from, to: (from + 1 + draw(count - 1)) % count };
    };
    const first = step();
    const visual = [...ids];
    visual.splice(first.to, 0, ...visual.splice(first.from, 1));
    const boxes = ids.map(id => compact.places[id]);
    visual.forEach((id, i) => { compact.places[id] = boxes[i]; });
    if (run % 2) page.layout.compactOrder = 'separate';
    else delete page.layout.compactOrder;
    assert.deepEqual(overlaps(page, 'compact'), []);
    assert.ok(compactOrder(page).different);

    const steps = [first, step(), step(), step()];
    const back = steps.map(({ from, to }) => ({ from: to, to: from })).reverse();
    const sequence = [...steps, ...back];
    let current = page;
    for (const [i, { from, to }] of sequence.entries()) {
      const label = 'separate #' + run + ' step ' + i + ', ' + from + ' to ' + to;
      const next = move(current, current.blocks[from].id, to, 'wide', label);
      current = JSON.parse(JSON.stringify(next));
      assert.deepEqual(current.layout.frames.compact, compact, label);
      const state = compactOrder(current);
      assert.equal(state.follows, false, label);
      assert.equal(state.different, visual.some((id, j) => current.blocks[j].id !== id), label);
      if (i === 0 || i === sequence.length - 2) assert.equal(state.different, false, label);
    }
    assert.deepEqual(current.blocks, page.blocks);
    assert.deepEqual(current.layout.frames, page.layout.frames);
    if (run % 2) assert.deepEqual(current, page);
  }
});

test('the saved Compact order is reversible and concurrent choices restore without touching the frames', () => {
  const page = startPage();
  delete page.layout.compactOrder;
  const section = page.id;
  const separate = /** @type {const} */ ({ op: 'set-compact-order', section, order: 'separate' });
  const follow = /** @type {const} */ ({ op: 'set-compact-order', section, order: 'article' });
  const saved = applyOp(page, separate);
  assert.equal(compactOrder(saved.section).follows, false);
  assert.deepEqual(applyOp(saved.section, saved.inverse).section, page);
  const session = createSession({ _rev: 'r0', type: 'page', sections: [page] }, { type: 'page', fields: [] });
  const result = session.mergeTraces([
    [{ clientId: 'first', seq: 1, lamport: 1, op: separate }],
    [{ clientId: 'second', seq: 1, lamport: 2, op: follow }],
  ], { baseRev: 'r0', ifRev: 'r0', rev: 'merged' });
  assert.equal(result.ok, true);
  assert.deepEqual(result.rejected, []);
  assert.equal(session.getSnapshot().doc.sections[0].layout.compactOrder, 'article');
  assert.deepEqual(result.restores.map(entry => entry.restoreOp), [separate]);
  assert.ok(session.applyUserOp(separate, { ifRev: 'merged', rev: 'restored' }).ok);
  assert.deepEqual(session.getSnapshot().doc.sections[0], saved.section);
});

test('automatic rows keep saved boxes in article order across moves from either frame and back', () => {
  const draw = random(2937);
  for (const mode of ['middle', 'tail', 'both']) {
    for (let run = 0; run < 40; run++) {
      const page = sample(draw, mode);
      if (run % 2) delete page.layout.compactOrder;
      const saved = Object.keys(page.layout.frames.compact.places).sort();
      const count = page.blocks.length;
      const steps = Array.from({ length: 3 }, () => {
        const from = draw(count);
        return { from, to: (from + 1 + draw(count - 1)) % count };
      });
      const back = steps.map(({ from, to }) => ({ from: to, to: from })).reverse();
      for (const frame of ['compact', 'wide']) {
        let current = structuredClone(page);
        for (const { from, to } of [...steps, ...back]) {
          const label = [mode, run, frame, from, to].join(' ');
          const next = move(current, current.blocks[from].id, to, frame, label);
          current = JSON.parse(JSON.stringify(next));
          const places = current.layout.frames.compact.places;
          assert.deepEqual(Object.keys(places).sort(), saved, label);
          const state = compactOrder(current);
          const ids = current.blocks.map(b => b.id);
          const boxes = ids.filter(id => Object.hasOwn(places, id));
          const drawn = [...saved].sort((a, b) => places[a].area[0] - places[b].area[0]);
          assert.deepEqual(drawn, boxes, label);
          assert.equal(state.different, boxes.some((id, i) => ids[i] !== id), label);
          assert.equal(state.follows, true, label);
          assert.equal(current.layout.compactOrder, page.layout.compactOrder, label);
        }
        assert.deepEqual(current, page);
      }
    }
  }
});

test('an automatic row does not hide a real difference between two saved boxes', () => {
  const page = startPage();
  delete page.layout.compactOrder;
  const compact = page.layout.frames.compact;
  delete compact.places.p1;
  compact.places.a1.area = [6, 1, 8, 9];
  compact.places.img.area = [8, 1, 14, 9];
  const match = move(page, 'img', 3, 'wide', 'agree on the saved boxes');
  assert.equal(match.layout.compactOrder, 'separate');
  const back = move(match, 'img', 2, 'wide', 'keep the separate stack');
  assert.deepEqual(back.layout.frames.compact, compact);
});
