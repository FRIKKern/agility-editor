// The page is opened again before the app has answered a move, a new size or a copy, and no save has ended meanwhile. The
// app may have stored it, so “Could not …” would be a guess. Somebody else may have changed the page too. A place and a
// size are one `area`: a move is told by where the block starts, and a new size by how large it is. With `discard` the
// page goes back to the one last saved, and that alone is no change by somebody else.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { saysRefused } from '../src/element/move-said.js';
import { changedSaid, reopenedSaid } from '../src/element/reopened-said.js';
import { readingOrder } from '../src/model/place.js';
import { initialPage } from '../test-support/field-flow-service.mjs';
import { area, drag, moved, old, saving, yes } from '../test-support/move-in-save.mjs';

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

/** Changes the stored page, and its reading order with it, as a page out of order can't be opened.
 * @param {any} db @param {Change} change @param {any[]} [ops] */
function changeStored({ page }, change, ops = []) {
  change(page.sections[0], ops);
  page.readingOrder = page.sections.flatMap(readingOrder);
}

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

/** @param {Page} page @param {string} [id] */
async function resize({ editor, block, key, flush }, id = 'h1') {
  editor.focusBlock(id);
  block(id).focus();
  key('ArrowRight', { shiftKey: true });
  await flush();
  key('Shift', {}, 'keyup');
}

/** @param {Page} page @param {string[]} [ids] */
async function moveBoth({ editor, block, key, flush }, ids = ['h1', 'p1']) {
  editor.select(ids);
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
  for (const change of changes) changeStored(db, change, structuredClone(ops));
  const stored = structuredClone(db.page.sections[0].layout.frames.wide.places);
  await app.reopen();
  await flush();
  assert.deepEqual(app.editor.section.layout.frames.wide.places, stored, 'the page that is stored is shown');
  assert.equal(bar(), words);
});

/** Lifted, moved a column to the right and dropped. @param {Page} page @param {string} [id] */
async function right({ editor, block, key, flush }, id = 'h1') {
  editor.focusBlock(id);
  block(id).focus();
  for (const name of [' ', 'ArrowRight', ' ']) { key(name); await flush(); }
}

/** The app says yes at once to what `make` does, and it isn't saved. @param {Page} page @param {() => unknown} make */
async function accepted({ editor, asked, flush }, make) {
  const waits = editor.accept;
  editor.accept = async () => yes('first');
  await make();
  await flush();
  editor.accept = waits;
  assert.equal(asked.length, 0, 'it has its answer');
}

/** A save gets no answer. @param {Page} page @param {boolean} [stored] whether it got through */
async function unheard({ app, db }, stored = true) {
  const { request } = db.options;
  db.options.request = async (/** @type {any} */ url, /** @type {any} */ init) => {
    const sends = init.method === 'POST', answer = sends && !stored ? null : await request(url, init);
    if (sends) throw new TypeError('Offline');
    return answer;
  };
  await assert.rejects(app.save(), { unconfirmed: true });
}

/** Barkpark says no to a save. @param {Page} page @param {number} status @param {string} code */
async function refused({ app, db }, status, code) {
  const { request } = db.options;
  db.options.request = async (/** @type {any} */ url, /** @type {any} */ init) =>
    init.method === 'POST' ? Response.json({ error: { code } }, { status }) : request(url, init);
  await assert.rejects(app.save(), (/** @type {any} */ error) => !error.unconfirmed);
}

/** The step that waits, and then the author throws the page away. @param {Page} page @param {() => unknown} make
 * @param {Change[]} [changes] what somebody else does meanwhile */
async function discards({ app, db, asked, flush }, make, changes = []) {
  await make();
  await flush();
  assert.equal(asked.length, 1, 'the app is asked');
  for (const change of changes) changeStored(db, change);
  await app.reopen({ discard: true });
  await flush();
  assert.deepEqual(app.editor.section.layout.frames.wide.places, db.page.sections[0].layout.frames.wide.places,
    'the page that is stored is shown');
}

for (const [name, make, changes, words] of /** @type {[string, (page: Page) => unknown, Change[], string][]} */ ([
  ['two moves, the last without an answer', right, [], WHERE_IT_WAS],
  ['two moves, and somebody else has put the block a third place', right, [above], MOVE],
  ['two new sizes, the last without an answer', resize, [], OLD_SIZE],
  ['two new sizes, and somebody else has given the block a third size', resize, [wider(4)], SIZE],
])) test(`the page is thrown away before it is saved: ${name}`, async (t) => {
  const page = await saving(t);
  await page.saved();
  await accepted(page, () => make(page));
  assert.notDeepEqual(area(page.editor.section), old, 'the first one is on the page');
  await discards(page, () => make(page), changes);
  assert.equal(page.bar(), words);
});

for (const [name, make, words] of /** @type {[string, (page: Page) => unknown, string][]} */ ([
  ['move', right, WHERE_IT_WAS], ['new size', resize, OLD_SIZE],
])) test(`a save got through and its answer was lost, then a ${name} waits and the page is thrown away`, async (t) => {
  const page = await saving(t), { db, editor } = page;
  await page.saved();
  await accepted(page, () => make(page));
  await unheard(page);
  assert.deepEqual(area(db.page.sections[0]), area(editor.section), 'it is stored');
  assert.notDeepEqual(area(editor.section), old);
  await discards(page, () => make(page));
  assert.equal(page.bar(), words);
});

/** The author adds a block below the others, and the app says yes. It isn't saved. @param {Page} page */
async function adds(page) {
  const { editor, block } = page;
  await accepted(page, () => editor.apply(
    { op: 'insert-after', afterId: 'p1', block: { id: 'mine', type: 'paragraph', text: 'More' } }));
  await accepted(page, () => editor.apply({ op: 'place', id: 'mine', frame: 'wide', area: [7, 2, 10, 12] }));
  assert.ok(block('mine'));
}

for (const [name, make, changes, words] of /** @type {[string, (page: Page) => unknown, Change[], string][]} */ ([
  ['its move is not told of', (page) => right(page, 'mine'), [], ''],
  ['its new size is not told of', (page) => resize(page, 'mine'), [], ''],
  ['of a move with a saved one, only that is named', (page) => moveBoth(page, ['h1', 'mine']), [], WHERE_IT_WAS],
  ['the same, and a block was added above', (page) => moveBoth(page, ['h1', 'mine']), [above], MOVE],
  ['of a move with two saved ones, only those are named', (page) => moveBoth(page, ['h1', 'p1', 'mine']), [],
    'Paragraph “Draft” and 1 more block are shown where they were, and the move may not be stored. '
      + `${OPEN} where they are.`],
])) test(`a new block that was never saved is thrown away: ${name}`, async (t) => {
  const page = await saving(t);
  await page.saved();
  await adds(page);
  await discards(page, () => make(page), changes);
  assert.equal(page.block('mine'), null);
  assert.equal(page.bar(), words);
});

for (const [name, make, words] of /** @type {[string, (page: Page) => unknown, string][]} */ ([
  ['its move', (page) => right(page, 'mine'),
    `You moved Paragraph “More”, and the move may not be stored. ${OPEN} where it is.`],
  ['its new size', (page) => resize(page, 'mine'),
    `You resized Paragraph “More”, and the new size may not be stored. ${OPEN} how it looks.`],
  ['a move of it and a saved one', (page) => moveBoth(page, ['h1', 'mine']),
    `You moved 2 blocks, and the move may not be stored. ${OPEN} where they are.`],
])) test(`a save with a new block got no answer, and the page is thrown away: ${name} may not be stored`, async (t) => {
  const page = await saving(t);
  await page.saved();
  await adds(page);
  await unheard(page, false);
  await discards(page, () => make(page));
  assert.equal(page.block('mine'), null);
  assert.equal(page.bar(), words);
});

test('a save with a new block was refused, and the page is thrown away: its move is not told of', async (t) => {
  const page = await saving(t);
  await page.saved();
  await adds(page);
  await refused(page, 422, 'validation_failed');
  await discards(page, () => right(page, 'mine'));
  assert.equal(page.block('mine'), null);
  assert.equal(page.bar(), '');
});

for (const [name, make, changes, words] of /** @type {[string, (page: Page) => unknown, Change[], string][]} */ ([
  ['the last of two moves', right, [], WHERE_IT_WAS],
  ['the last of two new sizes', resize, [], OLD_SIZE],
  ['the last of two moves, and a block was added above', right, [above], MOVE],
  ['the last of two new sizes, and somebody else has given the block another', resize, [wider(4)], SIZE],
])) test(`a save got through and its answer was lost. Since then: ${name} waits, page thrown away`, async (t) => {
  const page = await saving(t);
  await page.saved();
  await accepted(page, () => make(page));
  await unheard(page);
  await accepted(page, () => make(page));
  await discards(page, () => make(page), changes);
  assert.equal(page.bar(), words);
});

test('a save got through and its answer was lost, and the next save is refused: the first is what is stored', async (t) => {
  const page = await saving(t);
  await page.saved();
  await accepted(page, () => right(page));
  await unheard(page);
  await accepted(page, () => right(page));
  await refused(page, 412, 'precondition_failed');
  await discards(page, () => right(page));
  assert.equal(page.bar(), WHERE_IT_WAS);
});

test('somebody else has deleted a saved block, and the page is thrown away: its move is told of', async (t) => {
  const page = await saving(t);
  await page.saved();
  await accepted(page, () => right(page));
  await discards(page, () => right(page), [(section) => {
    section.blocks = section.blocks.filter((/** @type {any} */ { id }) => id !== 'h1');
    for (const { places } of /** @type {any[]} */ (Object.values(section.layout.frames))) delete places.h1;
  }]);
  assert.equal(page.block('h1'), null);
  assert.equal(page.bar(), MOVE);
});

const FEW = (/** @type {string} */ label) =>
  `${label.startsWith('Resized') ? 'Size' : 'Move'} not confirmed. Save, then open it again.`;

test('every sentence about a page that has changed, in all the words and in few', () => {
  for (const [label, count, long] of /** @type {[string, number, string][]} */ ([
    ['Moved Paragraph “Draft” by keyboard', 1, MOVE], ['Moved Paragraph “Draft”', 1, MOVE],
    ['Resized Paragraph “Draft”', 1, SIZE], ['Moved selected blocks', 2, BLOCKS],
    ['Moved Paragraph “Draft” and 1 more block', 2, BLOCKS],
    ['Resized selected blocks', 2, 'The page has changed since you resized 2 blocks, and the new size may not be stored. '
      + `${OPEN} how they look.`],
  ])) {
    assert.deepEqual(changedSaid(label, count), [long, FEW(label)]);
    assert.equal(saysRefused(long), false, 'it is no refusal: the next step doesn’t clear it');
  }
});

test('the same where a new block isn’t shown, and nobody has changed the page', () => {
  for (const [label, count, long] of /** @type {[string, number, string][]} */ ([
    ['Moved Paragraph “Draft”', 1, MOVE], ['Resized Paragraph “Draft”', 1, SIZE], ['Moved selected blocks', 2, BLOCKS],
  ])) {
    const [words, few] = changedSaid(label, count, true);
    assert.deepEqual([words, few], [long.replace('The page has changed since you', 'You'),
      FEW(label)]);
    assert.equal(saysRefused(words), false, 'it is no refusal: the next step doesn’t clear it');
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
    page(old), [page(old)], new Set(['h1', 'p1']));
  assert.equal(said(page(alone)), null);
  assert.equal(said(page(old))?.(label)[0], WHERE_IT_WAS);
  assert.equal(said(page([4, 2, 7, 12]))?.(label)[0], MOVE);
});

test('a save ended without the move: it could not be moved, also where a block was added above', async (t) => {
  const { app, db, move: start, saved, bar, flush } = await saving(t);
  await start('Space');
  await saved();
  changeStored(db, above);
  await app.reopen();
  await flush();
  assert.equal(bar(), 'Could not move Paragraph “Draft”.');
});

test('the test’s own page: the block starts at another place once it is moved, and has the same size', () => {
  assert.deepEqual(area(initialPage().sections[0]), old);
  assert.notDeepEqual(moved.slice(0, 2), old.slice(0, 2));
  assert.deepEqual([moved[2] - moved[0], moved[3] - moved[1]], [old[2] - old[0], old[3] - old[1]]);
});
