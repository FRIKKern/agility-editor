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
const OPEN = 'When your work is saved, open the page again to see what is stored.';
const told = (/** @type {string} */ what) =>
  `The answer came late: ${what}. This page can’t show that now. ${OPEN}`;
const NEXT = 'The move after that got no answer, and may be stored too.';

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
/** Lifted, moved so many columns to the right and dropped. */
const right = (/** @type {App} */ { key, flush }, /** @type {number} */ columns) => async () => {
  for (const name of [' ', ...Array(columns).fill('ArrowRight'), ' ']) { key(name); await flush(); }
};
const added = (/** @type {string} */ afterId) =>
  ({ op: 'insert-after', afterId, block: { id: 'new', type: 'paragraph', text: 'More' } });
const orders = (/** @type {App} */ { asked }) => asked[0].some(({ op }) => op === 'set-compact-order');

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
  assert.equal(app.bar(), told('Paragraph “quote” is stored above Paragraph “c1t” on the phone page'));
});

test('every place on the phone was set since: nothing is said', async (t) => {
  const app = await host(t, phonePage(), 'compact');
  const late = await app.unanswered('quote', alt(app, 'ArrowUp'), 'other');
  const places = structuredClone(resolvePlaces(app.editor.section, 'compact'));
  await app.since(() => app.editor.apply({ op: 'pin-frame', frame: 'compact', pin: { by: 'author', reason: 'So.' },
    places }));
  await app.answer(late, 'move');
  assert.doesNotMatch(app.bar(), /came late/);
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
    assert.equal(app.bar(), told('Paragraph “quote” is stored above Image “c0p” on the wide page'));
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
    assert.equal(app.bar(), told('a copy of Paragraph “Draft” is stored in row 1, column 3 on the wide page'));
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
    assert.equal(app.bar(), 'The answer came late: Paragraph “Draft” is moved now.', 'both are answered');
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
  assert.equal(app.bar(), told('Paragraph “Draft” is stored in row 1, column 4 on the wide page'));
});

test('of two moves of a block only the first gets its yes: that is told, until the last gets its no', async (t) => {
  const app = await host(t, initialPage().sections[0]);
  const first = await app.unanswered('h1', right(app, 1), 'other');
  const second = await app.unanswered('h1', right(app, 2), 'another');
  await app.answer(first, 'first');
  assert.deepEqual(area(app.editor.section), moved);
  assert.equal(app.bar(), `The answer came late: Paragraph “Draft” is moved now. ${NEXT} ${OPEN}`);
  second({ ok: false, status: 422, error: { message: 'No room' } });
  await app.flush();
  assert.deepEqual([area(app.editor.section), app.bar()], [moved, '']);
});

test('the same, and a block was added: where the first move put it is told as what was', async (t) => {
  const app = await host(t, initialPage().sections[0]);
  const first = await app.unanswered('h1', right(app, 1), 'other');
  await app.unanswered('h1', right(app, 2), 'another');
  await app.since(() => app.editor.apply(added('p1')));
  await app.answer(first, 'first');
  assert.deepEqual(area(app.editor.section), old);
  assert.equal(app.bar(), 'The answer came late: Paragraph “Draft” was stored in row 1, column 3 on the wide page. '
    + `This page can’t show that now. ${NEXT} ${OPEN}`);
});

test('where a step put its blocks, from the step itself', () => {
  const { answeredSaid, storedAt } = said;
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
    { name: '', page: wide, at: ' in row 6, column 4' }, 'to the side');
  const two = [place('p1', [5, 3, 8, 13]), place('h1', [1, 3, 4, 13])];
  assert.deepEqual(storedAt(free, two, ['h1', 'p1'], 'wide', false),
    { name: '', page: wide, at: ', the first in row 1, column 3' });
  assert.deepEqual(storedAt(free, [place('h1', [1, 2, 4, 13])], ['h1'], 'wide', true),
    { page: wide, at: ' 11 columns wide and 3 rows tall' });
  const elsewhere = storedAt(free, [{ op: 'move-block', id: 'h1', to: 1 }], ['h1'], 'wide', false);
  assert.deepEqual(elsewhere, { name: '', at: ' in another place', here: ' Here it is in row 1, column 2.' });
  assert.deepEqual(answeredSaid('Moved Paragraph “Draft”', false, false, elsewhere), [
    told('Paragraph “Draft” is stored in another place. Here it is in row 1, column 2'),
    'Stored in another place, not shown. Save, then open the page again.']);
  assert.deepEqual(answeredSaid('Duplicated 2 blocks by dragging', false, false,
    { at: ', the first in row 5, column 3', page: wide }), [
    told('copies of 2 blocks are stored, the first in row 5, column 3 on the wide page'),
    'Stored, the first in row 5, column 3, not shown. Save, then open the page again.']);
  assert.equal(answeredSaid('Moved Paragraph “Draft”', true, false, {}, 'Resized Paragraph “Draft”')[1],
    'The answer came late. Moved now. The next new size got no answer. Save, then open the page again.');
});
