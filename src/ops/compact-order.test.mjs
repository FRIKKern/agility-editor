import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startPage } from '../../scripts/lib/start-page.mjs';
import { applyOp } from './place.js';

/** @import { ArrangeOp, PinFrameOp } from './place.js' */

test('the first Compact place and an explicit pin both carry the derived order through Undo and Redo', () => {
  const page = startPage();
  const { places, pin } = page.layout.frames.compact;
  assert.ok(places && pin);
  page.layout.frames.compact = { cols: 8 };
  page.layout.compactOrder = 'separate';
  /** @type {ArrangeOp[]} */
  const ops = [
    { op: 'place', frame: 'compact', id: 'img', area: [6, 1, 11, 9], derived: places },
    { op: 'pin-frame', frame: 'compact', pin, places },
  ];
  for (const op of ops) {
    const edit = applyOp(page, op);
    const inverse = edit.inverse;
    assert.ok(inverse.op === 'pin-frame');
    assert.equal(inverse.compactOrder, 'separate');
    const back = applyOp(edit.section, inverse);
    assert.deepEqual(back.section, page);
    assert.deepEqual(applyOp(back.section, back.inverse).section, edit.section);
  }
});

test('only a plain Compact unpin resets the order, even when Undo needs to restore omission', () => {
  const page = startPage();
  page.layout.compactOrder = 'separate';
  /** @type {PinFrameOp} */
  const reset = { op: 'pin-frame', frame: 'compact', pin: null, places: null };
  assert.equal(applyOp(page, reset).section.layout.compactOrder, 'article');
  for (const compactOrder of /** @type {const} */ (['separate', 'article', null])) {
    const edit = applyOp(page, { ...reset, compactOrder });
    assert.deepEqual(edit.section.layout.frames.compact, { cols: 8 });
    assert.equal(edit.section.layout.compactOrder, compactOrder ?? undefined);
    assert.equal(Object.hasOwn(edit.section.layout, 'compactOrder'), compactOrder !== null);
    const back = applyOp(edit.section, edit.inverse);
    assert.deepEqual(back.section, page);
    assert.deepEqual(applyOp(back.section, back.inverse).section, edit.section);
  }
});
