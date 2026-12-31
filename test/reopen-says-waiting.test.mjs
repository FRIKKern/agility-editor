// The page is opened again before the app has answered a move, and something waits behind it: another move by key, or
// an Undo. It goes with the page, and the bar says so. The same for an Undo that is sent and has no answer.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startPage } from '../scripts/lib/start-page.mjs';
import { fromCoreOp } from '../src/element/core-ops.js';
import { readingOrder } from '../src/model/place.js';
import { applyMoveBlock } from '../src/ops/move-block.js';
import { applyOp } from '../src/ops/place.js';
import { initialPage } from '../test-support/field-flow-service.mjs';
import { area, moved, saving, yes } from '../test-support/move-in-save.mjs';

/** @typedef {Awaited<ReturnType<typeof saving>>} Page */

/** The app has stored the move it was asked for, and hasn't said so. @param {Page} page */
function stores({ db, asked }) {
  const { sections } = db.page;
  // One by one, as in test/move-late-stored.test.mjs: in an article, the app gets `after` a block, not a number.
  sections[0] = asked[0].ops.reduce((now, sent) => {
    const op = fromCoreOp(sent, now);
    return (op.op === 'move-block' ? applyMoveBlock : applyOp)(now, op).section;
  }, sections[0]);
  db.page.readingOrder = sections.flatMap(readingOrder);
}

/** A move without an answer. @param {import('node:test').TestContext} t */
async function waits(t) {
  const page = await saving(t);
  await page.saved();
  await page.move('Alt+arrow');
  return page;
}

/** Two moves by key in an article, where the second waits for the first. @param {import('node:test').TestContext} t */
async function waitsTwice(t) {
  const start = startPage();
  const page = await saving(t, false, { ...initialPage(), sections: [start], readingOrder: readingOrder(start) });
  const { editor, block, asked, key, flush, bar } = page;
  await page.saved();
  const before = area(editor.section);
  editor.focusBlock('h1');
  block().focus();
  for (let n = 0; n < 2; n++) {
    key('ArrowDown', { altKey: true });
    key('Alt', {}, 'keyup');
    await flush();
    assert.equal(asked.length, 1, 'the app is asked for the first alone');
  }
  assert.doesNotMatch(bar(), /Wait for saving/, 'the second is taken, and waits');
  return { ...page, before };
}

test('the first move is stored, and another waits: the bar says that it is gone', async (t) => {
  const page = await waitsTwice(t), { app, editor, db, before } = page;
  stores(page);
  const first = area(db.page.sections[0]);
  assert.notDeepEqual(first, before);
  await app.reopen();
  await page.flush();
  assert.deepEqual(area(editor.section), first, 'only the first is on the page');
  assert.equal(page.bar(), 'Cancelled waiting moves.');
});

test('the first move isn’t stored, and another waits: both are told of', async (t) => {
  const page = await waitsTwice(t);
  await page.app.reopen();
  await page.flush();
  assert.deepEqual(area(page.editor.section), page.before);
  assert.match(page.bar(), /the move may not be stored\. .* Cancelled waiting moves\.$/);
});

test('the first move is stored, and an Undo waits: the bar says that it is gone', async (t) => {
  const page = await waits(t), { editor, asked, bar, flush } = page;
  editor.undo();
  await flush();
  assert.equal(asked.length, 1, 'it waits its turn');
  assert.equal(bar(), 'Undo after saving.');
  stores(page);
  await page.app.reopen();
  await flush();
  assert.deepEqual(area(editor.section), moved, 'only the first is on the page');
  assert.equal(bar(), 'Cancelled 1 queued Undo request.');
});

test('an Undo is sent and has no answer: the page is opened again, and the bar says so', async (t) => {
  const page = await saving(t), { app, editor, asked, flush } = page;
  await page.saved();
  const later = editor.accept;
  editor.accept = async () => yes('first');
  assert.ok(editor.apply({ op: 'patch-block', id: 'p1', patch: { text: 'Again' } }));
  await flush();
  editor.accept = later;
  editor.undo();
  await flush();
  assert.equal(asked.length, 1, 'the app is asked');
  await app.reopen({ discard: true });
  await flush();
  assert.equal(page.bar(), 'Undo not confirmed. Save, then open it again.');
});

test('nothing waits, and the move is stored: nothing is said', async (t) => {
  const page = await waits(t);
  stores(page);
  await page.app.reopen();
  await page.flush();
  assert.equal(page.bar(), '');
});
