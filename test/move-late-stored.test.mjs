// An app stores each step as it gets it (`accept`, contract 0.2), but its yes to a move comes long after the editor
// gave the move up. The page then shows what is stored, or the author is told that it doesn't. Nothing is said where
// the editor can't know what is stored.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolvePlaces } from '../src/canvas/frames.js';
import { fromCoreOp } from '../src/element/core-ops.js';
import * as said from '../src/element/move-said.js';
import { applyEditorOp } from '../src/element/proof.js';
import { applyMoveBlock } from '../src/ops/move-block.js';
import { columnsPage } from '../test-support/columns-page.mjs';
import { initialPage } from '../test-support/field-flow-service.mjs';
import { quiet, view } from '../test-support/held-saves.mjs';
import { area, drag, moved, old, yes } from '../test-support/move-in-save.mjs';

/** What is stored once the app has `sent`. @param {any} page @param {any} sent */
function take(page, { ifRev, ...sent }) {
  const op = fromCoreOp(sent, page);
  return (op.op === 'move-block' ? applyMoveBlock(page, op) : applyEditorOp(page, op)).section;
}
/** Where everything is, and in which order. @param {any} page */
const laid = ({ blocks, layout }) => JSON.parse(JSON.stringify({ layout,
  order: blocks.map((/** @type {any} */ { id }) => id) }));
const OPEN = 'When your work is saved, open the page again';
const told = (/** @type {string} */ what) => `${what}, but this page can’t show it yet. ${OPEN}.`;
const NEXT = `The next move got no answer, and may be stored too. ${OPEN} to see where it is.`;

/** @param {import('node:test').TestContext} t @param {any} section @param {string} [frame] */
async function host(t, section, frame = 'wide') {
  const editor = /** @type {any} */ (view.document.createElement('bp-agility'));
  let stored = structuredClone(section);
  /** @type {any[][]} */ const asked = [];
  /** @type {((answer: any) => void)[]} */ const waiting = [];
  Object.assign(editor, { contract: '0.2', frame });
  view.document.body.replaceChildren(editor);
  Object.assign(editor, { section: structuredClone(stored), rev: 'a', fieldRevs: {} });
  editor.accept = (/** @type {any[]} */ ops) => new Promise((done) => {
    stored = ops.reduce(take, stored);
    asked.push(ops);
    waiting.push(done);
  });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const flush = async () => { for (let i = 0; i < 3; i++) { await quiet(); t.mock.timers.tick(150); } await quiet(); };
  const canvas = editor.querySelector('[data-slot=agility-canvas]');
  const block = (/** @type {string} */ id) => canvas.querySelector(`[data-block-id="${id}"]`);
  const answer = async (/** @type {(answer: any) => void} */ done, /** @type {string} */ rev) => {
    done(yes(rev));
    await flush();
  };
  return { editor, canvas, block, asked, answer, flush, stored: () => laid(stored), page: () => laid(editor.section),
    /** The app gives a new revision and doesn't answer in time. `make` makes the move. @param {string} id
     * @param {() => void | Promise<void>} make @param {string} rev @returns {Promise<(answer: any) => void>} */
    async unanswered(id, make, rev) {
      const before = laid(editor.section);
      editor.focusBlock(id);
      block(id).focus();
      await make();
      await flush();
      assert.equal(waiting.length, 1, 'the app is asked');
      editor.rev = rev;
      await flush();
      t.mock.timers.tick(10_000);
      await flush();
      assert.deepEqual(laid(editor.section), before, 'the page is as it was');
      return waiting.pop();
    },
    /** Another step, that the app says yes to at once. @param {() => unknown} make */
    async since(make) {
      assert.ok(make());
      await answer(waiting.pop(), 'since');
    },
    key: (/** @type {string} */ name, how = {}, type = 'keydown') => /** @type {any} */ (view.document.activeElement)
      .dispatchEvent(new view.KeyboardEvent(type, { key: name, bubbles: true, cancelable: true, ...how })),
    bar: () => [...editor.querySelector('[data-slot=agility-said-line]').children]
      .filter((line) => !line.hidden).map((line) => line.firstElementChild.textContent).join(' ') };
}
/** @typedef {Awaited<ReturnType<typeof host>>} App */
const alt = (/** @type {App} */ { key }, /** @type {string} */ arrow) => () => {
  key(arrow, { altKey: true });
  key('Alt', {}, 'keyup');
};
/** Alt is held for all of them, so they are one step. */
const held = (/** @type {App} */ { key }, /** @type {string[]} */ ...arrows) => () => {
  for (const arrow of arrows) key(arrow, { altKey: true });
  key('Alt', {}, 'keyup');
};
/** Lifted, moved so many columns to the right and dropped. */
const right = (/** @type {App} */ { key, flush }, /** @type {number} */ columns) => async () => {
  for (const name of [' ', ...Array(columns).fill('ArrowRight'), ' ']) { key(name); await flush(); }
};
const NO = { ok: false, status: 422, error: { message: 'No room' } };
const added = (/** @type {string} */ afterId) =>
  ({ op: 'insert-after', afterId, block: { id: 'new', type: 'paragraph', text: 'More' } });
const orders = (/** @type {App} */ { asked }) => asked[0].some(({ op }) => op === 'set-compact-order');

/** Every place the first step sent for the quote. */
const sentTo = (/** @type {App} */ { asked }, /** @type {string} */ on) => asked[0]
  .flatMap(({ op, id, frame, area: to }) => op === 'place' && id === 'quote' && frame === on ? [to] : []);

/** Columns, with no order of its own for a phone yet. */
function phonePage() {
  const page = columnsPage(2);
  delete page.layout.compactOrder;
  page.layout.frames.compact = { cols: 8 };
  return page;
}
/** Columns, and a phone where two blocks were put in another order by hand. */
function handPage() {
  const page = columnsPage(2), { places } = page.layout.frames.compact;
  delete page.layout.compactOrder;
  [places.quote, places.button] = [places.button, places.quote];
  return page;
}

test('the first move on a phone, of a page with columns: a late yes is told once a block was added', async (t) => {
  const app = await host(t, phonePage(), 'compact');
  const late = await app.unanswered('quote', alt(app, 'ArrowUp'), 'other');
  assert.ok(orders(app), 'the phone gets an order of its own');
  await app.since(() => app.editor.apply(added('button')));
  await app.answer(late, 'move');
  assert.notDeepEqual(app.page(), app.stored());
  assert.equal(app.bar(), told('Paragraph “quote” was moved above Paragraph “c1t” on the phone page'));
});

test('Right and then Down in one step on the wide page: the last place is told, and the block counts once', async (t) => {
  const app = await host(t, columnsPage(2));
  const late = await app.unanswered('quote', held(app, 'ArrowRight', 'ArrowDown'), 'other');
  assert.deepEqual(sentTo(app, 'wide'), [[6, 6, 7, 22], [7, 6, 8, 22]], 'the step has two places for it');
  await app.since(() => app.editor.apply(added('button')));
  await app.answer(late, 'move');
  assert.notDeepEqual(app.page(), app.stored());
  assert.equal(app.bar(), told('Paragraph “quote” was moved below Paragraph “button” on the wide page'));
});

test('the same on the phone page', async (t) => {
  const page = columnsPage(2);
  page.layout.frames.compact.places.quote.area = [8, 1, 9, 8];
  const app = await host(t, page, 'compact');
  const late = await app.unanswered('quote', held(app, 'ArrowRight', 'ArrowDown'), 'other');
  assert.deepEqual(sentTo(app, 'compact'), [[8, 2, 9, 9], [9, 2, 10, 9]], 'the step has two places for it');
  await app.since(() => app.editor.apply(added('button')));
  await app.answer(late, 'move');
  assert.notDeepEqual(app.page(), app.stored());
  assert.equal(app.bar(), told('Paragraph “quote” was moved below Paragraph “button” on the phone page'));
});

test('every place on the phone was set since: nothing is said', async (t) => {
  const app = await host(t, phonePage(), 'compact');
  const late = await app.unanswered('quote', alt(app, 'ArrowUp'), 'other');
  const places = structuredClone(resolvePlaces(app.editor.section, 'compact'));
  await app.since(() => app.editor.apply({ op: 'pin-frame', frame: 'compact', pin: { by: 'author', reason: 'So.' },
    places }));
  await app.answer(late, 'move');
  assert.doesNotMatch(app.bar(), /was moved/);
});

for (const [name, op] of Object.entries({ 'a block was added': added('button'),
  'the phone page was pinned': { op: 'pin-frame', frame: 'compact', pin: { by: 'author', reason: 'So.' } } })) {
  test(`a move on the wide page that keeps the order on the phone: a late yes is told once ${name}`, async (t) => {
    const app = await host(t, handPage());
    const late = await app.unanswered('quote', alt(app, 'ArrowUp'), 'other');
    assert.ok(orders(app), 'the order on the phone goes along');
    await app.since(() => app.editor.apply(op));
    await app.answer(late, 'move');
    assert.notDeepEqual(app.page(), app.stored());
    assert.equal(app.bar(), told('Paragraph “quote” was moved above Image “c0p” on the wide page'));
  });
}

for (const [name, op] of Object.entries({ 'a block was added': added('p1'),
  'the block it was made from was moved': { op: 'place', id: 'h1', frame: 'wide', area: [1, 4, 4, 14] } })) {
  test(`a copy, dragged with Alt: a late yes is told once ${name}`, async (t) => {
    const app = await host(t, initialPage().sections[0]);
    const late = await app.unanswered('h1', () => drag(app.canvas, app.block('h1'), 40, true), 'other');
    assert.deepEqual(app.asked[0].map((each) => each.op), ['insert-after', 'place']);
    await app.since(() => app.editor.apply(op));
    await app.answer(late, 'copy');
    assert.deepEqual([app.page().order.includes('h1-copy'), app.stored().order.includes('h1-copy')], [false, true]);
    assert.equal(app.bar(), told('A copy of Paragraph “Draft” was added in row 1, column 3 on the wide page'));
  });
}

test('the same block moved twice, both given up: the late answers show what is stored, and Undo goes one step back',
  async (t) => {
    const app = await host(t, initialPage().sections[0]);
    const first = await app.unanswered('h1', right(app, 1), 'other');
    const second = await app.unanswered('h1', right(app, 2), 'another');
    await app.answer(first, 'first');
    assert.deepEqual(area(app.editor.section), moved);
    await app.answer(second, 'second');
    assert.deepEqual([area(app.editor.section), app.page()], [[1, 4, 4, 14], app.stored()]);
    assert.equal(app.editor.rev, 'second', 'the next step goes by the newest revision');
    assert.equal(app.bar(), 'Paragraph “Draft” was moved, and this page shows it now.', 'both are answered');
    await app.since(() => app.editor.undo());
    assert.deepEqual([area(app.editor.section), app.page()], [moved, app.stored()]);
  });

test('the same move made twice, both given up, is one step to undo', async (t) => {
  const app = await host(t, initialPage().sections[0]);
  const first = await app.unanswered('h1', right(app, 1), 'other');
  const second = await app.unanswered('h1', right(app, 1), 'another');
  await app.answer(first, 'first');
  await app.answer(second, 'second');
  assert.deepEqual([area(app.editor.section), app.page()], [moved, app.stored()]);
  await app.since(() => app.editor.undo());
  assert.deepEqual([area(app.editor.section), app.page()], [old, app.stored()]);
});

test('two moves in the order of the page, both given up: the late answers give the order that is stored', async (t) => {
  const app = await host(t, columnsPage(2));
  const first = await app.unanswered('quote', alt(app, 'ArrowUp'), 'other');
  const second = await app.unanswered('button', alt(app, 'ArrowUp'), 'another');
  await app.answer(first, 'first');
  await app.answer(second, 'second');
  assert.deepEqual(app.page(), app.stored());
});

test('the answers to two moves of a block come the other way round: the last move stands', async (t) => {
  const app = await host(t, initialPage().sections[0]);
  const first = await app.unanswered('h1', right(app, 1), 'other');
  const second = await app.unanswered('h1', right(app, 2), 'another');
  await app.answer(second, 'second');
  await app.answer(first, 'first');
  assert.deepEqual([area(app.editor.section), app.page()], [[1, 4, 4, 14], app.stored()]);
});

test('the last move got its yes beside an app’s own box: an older one doesn’t go in after that', async (t) => {
  const app = await host(t, initialPage().sections[0]);
  const first = await app.unanswered('h1', right(app, 1), 'other');
  const second = await app.unanswered('h1', right(app, 2), 'another');
  const box = view.document.createElement('textarea');
  box.setAttribute('data-agility-unsaved', 'true');
  app.block('p1').append(box);
  await app.answer(second, 'second');
  box.remove();
  await app.answer(first, 'first');
  assert.deepEqual(area(app.editor.section), old);
  assert.equal(app.bar(), told('Paragraph “Draft” was moved to row 1, column 4 on the wide page'));
});

test('of two moves of a block only the first gets its yes: that is told, until the last gets its no', async (t) => {
  const app = await host(t, initialPage().sections[0]);
  const first = await app.unanswered('h1', right(app, 1), 'other');
  const second = await app.unanswered('h1', right(app, 2), 'another');
  await app.answer(first, 'first');
  assert.deepEqual(area(app.editor.section), moved);
  assert.equal(app.bar(), `Paragraph “Draft” was moved. ${NEXT}`);
  second(NO);
  await app.flush();
  assert.deepEqual([area(app.editor.section), app.bar()], [moved, '']);
});

test('the same, and a block was added: where the first move put it is told too', async (t) => {
  const app = await host(t, initialPage().sections[0]);
  const first = await app.unanswered('h1', right(app, 1), 'other');
  await app.unanswered('h1', right(app, 2), 'another');
  await app.since(() => app.editor.apply(added('p1')));
  await app.answer(first, 'first');
  assert.deepEqual(area(app.editor.section), old);
  assert.equal(app.bar(), 'Paragraph “Draft” was moved to row 1, column 3 on the wide page, '
    + `but this page can’t show it yet. ${NEXT}`);
});

test('the same, and the last move gets its no: the first is still told of', async (t) => {
  const app = await host(t, initialPage().sections[0]);
  const first = await app.unanswered('h1', right(app, 1), 'other');
  const second = await app.unanswered('h1', right(app, 2), 'another');
  await app.since(() => app.editor.apply(added('p1')));
  await app.answer(first, 'first');
  second(NO);
  await app.flush();
  assert.equal(app.bar(), told('Paragraph “Draft” was moved to row 1, column 3 on the wide page'));
});

test('two moves of a block get a late no: it could not be moved once both have', async (t) => {
  const app = await host(t, initialPage().sections[0]);
  const first = await app.unanswered('h1', right(app, 1), 'other');
  const second = await app.unanswered('h1', right(app, 2), 'another');
  first(NO);
  await app.flush();
  assert.equal(app.bar(), 'No answer came. Paragraph “Draft” is shown where it was.', 'true of the last');
  second(NO);
  await app.flush();
  assert.equal(app.bar(), 'Could not move Paragraph “Draft”.');
});

test('the block has been moved since: a late no to an older move says nothing', async (t) => {
  const app = await host(t, initialPage().sections[0]);
  const first = await app.unanswered('h1', right(app, 1), 'other');
  await app.since(() => app.editor.apply({ op: 'place', id: 'h1', frame: 'wide', area: [1, 4, 4, 14] }));
  first(NO);
  await app.flush();
  assert.deepEqual([area(app.editor.section), app.bar()], [[1, 4, 4, 14], '']);
});

test('where a step put its blocks, from the step itself', () => {
  const { storedAt } = said;
  const page = columnsPage(2), free = initialPage().sections[0];
  const place = (/** @type {string} */ id, /** @type {number[]} */ to, frame = 'wide') =>
    ({ op: 'place', id, frame, area: to });
  const both = [place('quote', [3, 5, 4, 21]), place('c0p', [4, 5, 5, 13]), place('quote', [2, 1, 3, 9], 'compact'),
    place('title', [1, 1, 2, 9], 'compact')];
  const wide = ' on the wide page', phone = ' on the phone page';
  assert.deepEqual(storedAt(page, both, ['quote'], 'wide', false),
    { name: '', page: wide, at: ' above Image “c0p”' });
  assert.deepEqual(storedAt(page, both, ['quote'], 'compact', false),
    { name: '', page: phone, at: ' below Heading “title”' }, 'the page the author looks at');
  assert.deepEqual(storedAt(page, [place('quote', [6, 4, 7, 20])], ['quote'], 'wide', false),
    { name: '', page: wide, at: ' to row 6, column 4' }, 'to the side');
  const two = [place('p1', [5, 3, 8, 13]), place('h1', [1, 3, 4, 13])];
  assert.deepEqual(storedAt(free, two, ['h1', 'p1'], 'wide', false),
    { name: '', page: wide, at: ', the first to row 1, column 3' });
  assert.deepEqual(storedAt(free, [place('h1', [1, 2, 4, 13])], ['h1'], 'wide', true),
    { page: wide, at: ' to 11 columns and 3 rows' });
  // More than one place for a block in one step: the last one, and it is still one block.
  assert.deepEqual(storedAt(free, [place('h1', [1, 3, 4, 13]), place('h1', [1, 3, 4, 14])], ['h1'], 'wide', true),
    { page: wide, at: ' to 11 columns and 3 rows' }, 'a new size after a move');
  assert.deepEqual(storedAt(free, [place('h1', [1, 3, 4, 13]), place('h1', [5, 3, 8, 13])], ['h1'], 'wide', false),
    { name: '', page: wide, at: ' to row 5, column 3' });
  assert.deepEqual(storedAt(page, [place('quote', [6, 6, 7, 22]), place('button', [8, 5, 9, 21]),
    place('quote', [7, 6, 8, 22]), place('button', [6, 5, 7, 21])], ['quote'], 'wide', false),
  { name: '', page: wide, at: ' below Paragraph “button”' }, 'a neighbour that was moved twice');
  const elsewhere = storedAt(free, [{ op: 'move-block', id: 'h1', to: 1 }], ['h1'], 'wide', false);
  assert.deepEqual(elsewhere, { name: '', here: 'it in row 1, column 2' });
});

/** The words the owner chose are the first three here. The rest has the same form: what happened, what the page shows,
 * and what the author can do. */
test('every sentence about a yes that came after all, in all the words and in few', () => {
  const wide = ' on the wide page', phone = ' on the phone page', P = 'Moved Paragraph “Draft” by keyboard';
  const SAVE = 'Save, then open the page again.', SAME = 'The change you were making was cancelled.';
  /** @type {[any[], string, string][]} */ const all = [
    [['Moved Paragraph “quote”', false, false, { at: ' above Image “c0p”', page: wide }],
      'Paragraph “quote” was moved above Image “c0p” on the wide page, but this page can’t show it yet. '
        + 'When your work is saved, open the page again.',
      'Moved above Image “c0p”, not shown yet. Save, then open the page again.'],
    [[P, false, false, { here: 'it in row 1, column 2' }],
      'Paragraph “Draft” was moved, but this page still shows it in row 1, column 2. '
        + 'When your work is saved, open the page again to see where it is.',
      'Moved, not shown yet. Save, then open the page again.'],
    [[P, true, false, {}, P],
      'Paragraph “Draft” was moved. The next move got no answer, and may be stored too. '
        + 'When your work is saved, open the page again to see where it is.',
      'Moved. The next move got no answer. Save, then open the page again.'],
    [['Moved Paragraph “quote”', false, false, { at: ' above Paragraph “c1t”', page: phone }],
      `Paragraph “quote” was moved above Paragraph “c1t” on the phone page, but this page can’t show it yet. ${OPEN}.`,
      `Moved above Paragraph “c1t” on the phone page, not shown yet. ${SAVE}`],
    [[P, false, false, { at: ' to row 1, column 3', page: wide }],
      `Paragraph “Draft” was moved to row 1, column 3 on the wide page, but this page can’t show it yet. ${OPEN}.`,
      `Moved to row 1, column 3, not shown yet. ${SAVE}`],
    [['Moved selected blocks', false, false, { at: ', the first to row 1, column 3', page: wide }],
      `The blocks were moved, the first to row 1, column 3 on the wide page, but this page can’t show them yet. ${OPEN}.`,
      `Moved, the first to row 1, column 3, not shown yet. ${SAVE}`],
    [['Moved selected blocks', false, false, { here: 'the first in row 1, column 2' }],
      `The blocks were moved, but this page still shows the first in row 1, column 2. ${OPEN} to see where they are.`,
      `Moved, not shown yet. ${SAVE}`],
    [['Resized Paragraph “Draft”', false, false, { at: ' to 11 columns and 3 rows', page: wide }],
      `Paragraph “Draft” was resized to 11 columns and 3 rows on the wide page, but this page can’t show it yet. ${OPEN}.`,
      `Resized to 11 columns and 3 rows, not shown yet. ${SAVE}`],
    [['Duplicated a block by dragging', false, false,
      { at: ' in row 1, column 3', page: wide, name: 'Paragraph “Draft”' }],
    `A copy of Paragraph “Draft” was added in row 1, column 3 on the wide page, but this page can’t show it yet. ${OPEN}.`,
    `Copy added in row 1, column 3, not shown yet. ${SAVE}`],
    [['Duplicated 2 blocks by dragging', false, false, { at: ', the first in row 5, column 3', page: wide }],
      'Copies of 2 blocks were added, the first in row 5, column 3 on the wide page, but this page can’t show them yet. '
        + `${OPEN}.`,
      `Copies added, the first in row 5, column 3, not shown yet. ${SAVE}`],
    [[P, true, false], 'Paragraph “Draft” was moved, and this page shows it now.', 'Moved, and shown now.'],
    [['Moved selected blocks', true, false], 'The blocks were moved, and this page shows them now.',
      'Moved, and shown now.'],
    [['Resized Paragraph “Draft”', true, false], 'Paragraph “Draft” was resized, and this page shows it now.',
      'Resized, and shown now.'],
    [['Duplicated a block by dragging', true, false, { name: 'Paragraph “Draft”' }],
      'A copy of Paragraph “Draft” was added, and this page shows it now.', 'Copy added, and shown now.'],
    [['Duplicated 2 blocks by dragging', true, false], 'Copies of 2 blocks were added, and this page shows them now.',
      'Copies added, and shown now.'],
    [[P, true, true], `Paragraph “Draft” was moved, and this page shows it now. ${SAME} You can make it again.`,
      `Moved, and shown now. ${SAME} You can make it again.`],
    [[P, true, true, {}, P], 'Paragraph “Draft” was moved. The next move got no answer, and may be stored too. '
      + `${SAME} ${OPEN} to see where it is.`, `Moved. The next move got no answer. ${SAME} ${SAVE}`],
    [[P, true, false, {}, 'Resized Paragraph “Draft”'], 'Paragraph “Draft” was moved. The next change of size got no '
      + `answer, and may be stored too. ${OPEN} to see how it looks.`,
    `Moved. The next change of size got no answer. ${SAVE}`],
    [['Resized Paragraph “Draft”', true, false, {}, P], 'Paragraph “Draft” was resized. The next move got no answer, '
      + `and may be stored too. ${OPEN} to see how it looks.`, `Resized. The next move got no answer. ${SAVE}`],
    [['Resized Paragraph “Draft”', true, false, {}, 'Resized Paragraph “Draft”'], 'Paragraph “Draft” was resized. '
      + `The next change of size got no answer, and may be stored too. ${OPEN} to see how it looks.`,
    `Resized. The next change of size got no answer. ${SAVE}`],
    [[P, false, false, { at: ' to row 1, column 3', page: wide }, P], 'Paragraph “Draft” was moved to row 1, column 3 on '
      + `the wide page, but this page can’t show it yet. ${NEXT}`,
    `Moved to row 1, column 3, not shown yet. The next move got no answer. ${SAVE}`],
  ];
  for (const [how, long, short] of all) {
    assert.deepEqual(/** @type {any} */ (said.answeredSaid)(...how), [long, short]);
    assert.equal(said.saysRefused(long), false, 'a yes is no refusal: the next step doesn’t clear it');
  }
});
