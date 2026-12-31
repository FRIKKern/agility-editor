// The page is opened again before the app has answered a move, a new size or a copy, and no save has ended meanwhile. The
// app may have stored it, so “Could not …” would be a guess. Somebody else may have changed the page too. A place and a
// size are one `area`: a move is told by where the block starts, and a new size by how large it is.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { saysRefused } from '../src/element/move-said.js';
import { changedSaid, reopenedSaid } from '../src/element/reopened-said.js';
import { initialPage } from '../test-support/field-flow-service.mjs';
import { area, drag, moved, old, saving } from '../test-support/move-in-save.mjs';

const OPEN = 'When your work is saved, open the page again to see';
const MOVE = 'The page has changed since you moved Paragraph “Draft”, and the move may not be stored. '
  + `${OPEN} where it is.`;
const SIZE = 'The page has changed since you resized Paragraph “Draft”, and the new size may not be stored. '
  + `${OPEN} how it looks.`;
const BLOCKS = `The page has changed since you moved 2 blocks, and the move may not be stored. ${OPEN} where they are.`;
const WHERE_IT_WAS = `Paragraph “Draft” is shown where it was, and the move may not be stored. ${OPEN} where it is.`;
const OLD_SIZE = `Paragraph “Draft” is shown in its old size, and the new size may not be stored. ${OPEN} how it looks.`;
const NO_COPY = `The copy of Paragraph “Draft” isn’t shown, and may not be stored. ${OPEN} if it is there.`;

/** @typedef {Awaited<ReturnType<typeof saving>>} Page */
/** @typedef {(section: any, ops: any[]) => void} Change */

/** Somebody else adds a block above all the others, three rows tall. @type {Change} */
function above(section) {
  section.blocks.unshift({ id: 'new', type: 'paragraph', text: 'More' });
  for (const { places } of Object.values(section.layout.frames)) {
    for (const place of Object.values(places)) { place.area[0] += 3; place.area[2] += 3; }
    places.new = { area: [1, 1, 4, 9] };
  }
}

/** The app stores what it was asked, and hasn't said so. @type {Change} */
function stores(section, ops) {
  for (const { op, id, frame, area: to, block, afterId } of ops) {
    if (op === 'insert-after') section.blocks.splice(section.blocks.findIndex((at) => at.id === afterId) + 1, 0, block);
    if (op === 'place') section.layout.frames[frame].places[id] = { area: [...to] };
  }
}

/** Somebody else makes the block `columns` wider or narrower. @param {number} columns @returns {Change} */
const wider = (columns) => (section) => { area(section)[3] += columns; };

/** @param {Page} page */
async function resize({ editor, block, key, flush }) {
  editor.focusBlock('h1');
  block().focus();
  key('ArrowRight', { shiftKey: true });
  await flush();
  key('Shift', {}, 'keyup');
}

/** @param {Page} page */
async function moveBoth({ editor, block, key, flush }) {
  editor.select(['h1', 'p1']);
  block().focus();
  for (const name of [' ', 'ArrowRight', ' ']) { key(name); await flush(); }
}

/** @param {Page} page */
const move = (page) => page.move('Space');
/** @param {Page} page */
const copy = ({ editor, canvas, block }) => { editor.focusBlock('h1'); drag(canvas, block(), 40, true); };

/** What the author did, how many blocks the app is asked to place, what became of the stored page, and what the bar says
 * then. @type {[string, (page: Page) => unknown, number, Change[], string][]} */
const CASES = [
  ['a move, and a block was added above', move, 1, [above], MOVE],
  ['a move that is stored, and a block was added above', move, 1, [stores, above], MOVE],
  ['a move, and only the size was changed', move, 1, [wider(2)], WHERE_IT_WAS],
  ['a move that is stored, and only the size was changed', move, 1, [stores, wider(2)], ''],
  ['a new size, and only the size was changed', resize, 1, [wider(4)], SIZE],
  ['a new size, and a block was added above', resize, 1, [above], OLD_SIZE],
  ['a new size that is stored, and a block was added above', resize, 1, [stores, above], ''],
  ['a copy that is stored', copy, 1, [stores], ''],
  ['a copy that is stored, and a block was added above', copy, 1, [stores, above], ''],
  ['a copy, and a block was added above', copy, 1, [above], NO_COPY],
  ['a move of several blocks, and a block was added above', moveBoth, 2, [above], BLOCKS],
  ['a move of several blocks that is stored', moveBoth, 2, [stores], ''],
];

for (const [name, make, count, changes, words] of CASES) test(`the page is opened again: ${name}`, async (t) => {
  const page = await saving(t), { app, db, asked, saved, bar, flush } = page;
  await saved();
  await make(page);
  await flush();
  assert.equal(asked.length, 1, 'the app is asked');
  const { ops } = asked[0];
  assert.equal(new Set(ops.filter(({ op }) => op === 'place').map(({ id }) => id)).size, count);
  for (const change of changes) change(db.page.sections[0], structuredClone(ops));
  const stored = structuredClone(db.page.sections[0].layout.frames.wide.places);
  await app.reopen();
  await flush();
  assert.deepEqual(app.editor.section.layout.frames.wide.places, stored, 'the page that is stored is shown');
  assert.equal(bar(), words);
});

test('every sentence about a page that has changed, in all the words and in few', () => {
  const FEW = 'Page changed since, may not be stored. Save, then open the page again.';
  for (const [label, count, long] of /** @type {[string, number, string][]} */ ([
    ['Moved Paragraph “Draft” by keyboard', 1, MOVE], ['Moved Paragraph “Draft”', 1, MOVE],
    ['Resized Paragraph “Draft”', 1, SIZE], ['Moved selected blocks', 2, BLOCKS],
    ['Moved Paragraph “Draft” and 1 more block', 2, BLOCKS],
    ['Resized selected blocks', 2, 'The page has changed since you resized 2 blocks, and the new size may not be stored. '
      + `${OPEN} how they look.`],
  ])) {
    assert.deepEqual(changedSaid(label, count), [long, FEW]);
    assert.equal(saysRefused(long), false, 'it is no refusal: the next step doesn’t clear it');
  }
});

test('a block that gets a row of its own and starts where it did: its size tells whether the move is shown', () => {
  const page = (/** @type {number[]} */ to) => {
    const [section] = initialPage().sections;
    section.layout.frames.wide.places.h1.area = to;
    return section;
  };
  const alone = [1, 2, 4, 20], label = 'Moved Paragraph “Draft”';
  const said = reopenedSaid({ move: label, ids: ['h1'], ops: [{ op: 'place', frame: 'wide', id: 'h1', area: alone }] },
    page(old));
  assert.equal(said(page(alone)), null);
  assert.equal(said(page(old))?.(label)[0], WHERE_IT_WAS);
  assert.equal(said(page([4, 2, 7, 12]))?.(label)[0], MOVE);
});

test('a save ended without the move: it could not be moved, also where a block was added above', async (t) => {
  const { app, db, move: start, saved, bar, flush } = await saving(t);
  await start('Space');
  await saved();
  above(db.page.sections[0], []);
  await app.reopen();
  await flush();
  assert.equal(bar(), 'Could not move Paragraph “Draft”.');
});

test('the test’s own page: the block starts at another place once it is moved, and has the same size', () => {
  assert.deepEqual(area(initialPage().sections[0]), old);
  assert.notDeepEqual(moved.slice(0, 2), old.slice(0, 2));
  assert.deepEqual([moved[2] - moved[0], moved[3] - moved[1]], [old[2] - old[0], old[3] - old[1]]);
});
