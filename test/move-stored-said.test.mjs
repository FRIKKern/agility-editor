// The app says yes to a move while an editor of its own stands on the canvas (`data-agility-unsaved`), so the move stays
// out of the page. What the bar says then is true when the page is opened again: that the block is moved only when it
// is stored, that it could not be moved only when it isn't, and that it may not be stored when the editor can't know. So
// it is too when the page is opened again before the app has answered.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as late from '../src/element/late-answer.js';
import { saysRefused } from '../src/element/move-said.js';
import { quiet, view } from '../test-support/held-saves.mjs';
import { initialPage } from '../test-support/field-flow-service.mjs';
import { area, drag, moved, old, saving, yes } from '../test-support/move-in-save.mjs';

const NOT = 'Could not move Paragraph “Draft”.';
const OPEN = 'When your work is saved, open the page again to see', FEW = 'Save, then open the page again.';
const UNSURE = `Paragraph “Draft” is shown where it was, and the move may not be stored. ${OPEN} where it is.`;
const CHANGED = 'The page has changed since you moved Paragraph “Draft”, and the move may not be stored. '
  + `${OPEN} where it is.`;
const STORED = 'Paragraph “Draft” was moved to row 1, column 3 on the wide page, but this page can’t show it yet. '
  + 'When your work is saved, open the page again.';
const WHEN = /** @type {const} */ (['in time', 'late']);

/** @param {any} block */
function ownBox(block) {
  const box = block.ownerDocument.createElement('textarea');
  box.setAttribute('data-agility-unsaved', 'true');
  block.append(box);
  return box;
}

// “in time” is a guard: it was right before this change too.
for (const when of WHEN) test(`a save of the app’s own ended in the wait, and the yes comes ${when}`, async (t) => {
  const { app, block, move, saved, answers, places, bar, flush } = await saving(t);
  await move('Space');
  await saved();
  if (when === 'late') t.mock.timers.tick(10_000);
  const box = ownBox(block('p1'));
  await answers('yes');
  const said = bar();
  box.remove();
  await app.save();
  await app.reopen();
  await flush();
  assert.deepEqual(places(), { page: old, seen: old, stored: old }, 'opened again, the block is where it was');
  assert.equal(said, NOT);
});

for (const when of WHEN) for (const stores of [true, false]) {
  test(`an app with a save of its own gave a new rev, its yes ${stores ? 'stores' : 'doesn’t store'} the move, ${when}`,
    async (t) => {
      const { app, db, editor, block, move, saved, answers, places, bar, flush } = await saving(t);
      await saved();
      await move('Space');
      editor.rev = 'other';
      await flush();
      if (when === 'late') t.mock.timers.tick(10_000);
      const box = ownBox(block('p1'));
      if (stores) db.page.sections[0].layout.frames.wide.places.h1.area = moved;
      await answers('yes');
      const said = bar();
      box.remove();
      await app.reopen();
      await flush();
      const at = stores ? moved : old;
      assert.deepEqual(places(), { page: at, seen: at, stored: at });
      assert.equal(said, UNSURE, 'the editor can’t know which');
    });
}

/** @type {Record<string, [(page: Awaited<ReturnType<typeof saving>>) => unknown, string]>} */ const OTHERS = {
  'a new size': [async ({ editor, block, key, flush }) => {
    editor.focusBlock('h1');
    block().focus();
    key('ArrowRight', { shiftKey: true });
    await flush();
    key('Shift', {}, 'keyup');
  }, `Paragraph “Draft” is shown in its old size, and the new size may not be stored. ${OPEN} how it looks.`],
  'a copy': [({ canvas, block }) => drag(canvas, block(), 40, true),
    `The copy of Paragraph “Draft” isn’t shown, and may not be stored. ${OPEN} if it is there.`],
};
for (const [name, [make, words]] of Object.entries(OTHERS)) {
  test(`${name}, in an app with a save of its own: its yes can’t be shown`, async (t) => {
    const page = await saving(t), { editor, block, saved, asked, answers, bar, flush } = page;
    await saved();
    editor.focusBlock('h1');
    await make(page);
    await flush();
    assert.equal(asked.length, 1, 'the app is asked');
    editor.rev = 'other';
    await flush();
    ownBox(block('p1'));
    await answers('yes');
    assert.equal(bar(), words);
  });
}

test('an app with a save of its own: a block was added since, and then the late yes comes', async (t) => {
  const { editor, move, saved, answers, places, bar, flush } = await saving(t);
  await saved();
  await move('Space');
  editor.rev = 'other';
  await flush();
  t.mock.timers.tick(10_000);
  editor.accept = async () => yes('since');
  assert.ok(editor.apply({ op: 'insert-after', afterId: 'p1', block: { id: 'new', type: 'paragraph', text: 'More' } }));
  await flush();
  await answers('yes');
  assert.deepEqual(places().page, old);
  assert.equal(bar(), UNSURE);
});

for (const [name, to, words] of /** @type {[string, number[], string][]} */ ([
  ['has not stored the move, and still can', old, UNSURE], ['has stored the move', moved, ''],
  ['has another place for the block, from somebody else', [1, 6, 4, 16], CHANGED]])) {
  test(`the page is opened again while the move waits, and the app ${name}`, async (t) => {
    const { app, db, move, saved, places, bar, flush } = await saving(t);
    await saved();
    await move('Space');
    db.page.sections[0].layout.frames.wide.places.h1.area = to;
    await app.reopen();
    await flush();
    assert.deepEqual(places(), { page: to, seen: to, stored: to });
    assert.equal(bar(), words);
  });
}

test('every sentence about a step that may not be stored, in all the words and in few', () => {
  const MADE = 'The change you were making was cancelled.';
  for (const [how, long, short] of /** @type {[[string, boolean?, string?], string, string][]} */ ([
    [['Moved Paragraph “Draft” by keyboard'], UNSURE, `Shown where it was, may not be stored. ${FEW}`],
    [['Moved Heading “Hero” and 1 more block'], 'Heading “Hero” and 1 more block are shown where they were, and the move '
      + `may not be stored. ${OPEN} where they are.`, `Shown where they were, may not be stored. ${FEW}`],
    [['Moved selected blocks'], `The blocks are shown where they were, and the move may not be stored. ${OPEN} where `
      + 'they are.', `Shown where they were, may not be stored. ${FEW}`],
    [['Resized Paragraph “Draft”'], OTHERS['a new size'][1], `Shown in its old size, may not be stored. ${FEW}`],
    [['Duplicated a block by dragging', false, 'Paragraph “Draft”'], OTHERS['a copy'][1],
      `Copy not shown, may not be stored. ${FEW}`],
    [['Duplicated 2 blocks by dragging'], `The copies of 2 blocks aren’t shown, and may not be stored. ${OPEN} if they `
      + 'are there.', `Copies not shown, may not be stored. ${FEW}`],
    [['Moved Paragraph “Draft”', true], UNSURE.replace(' When', ` ${MADE} When`),
      `Shown where it was, may not be stored. ${MADE} ${FEW}`],
  ])) {
    assert.deepEqual(late.unsureSaid(...how), [long, short]);
    assert.equal(saysRefused(long), false, 'it is no refusal: the next step doesn’t clear it');
  }
});

/** An app without a save of its own: each step is stored as it says yes (docs/SEAMS.md).
 * @param {import('node:test').TestContext} t */
async function host(t) {
  const editor = /** @type {any} */ (view.document.createElement('bp-agility'));
  const stored = initialPage().sections[0];
  /** @type {{ ops: any[], done: (answer: any) => void }[]} */ const waiting = [];
  Object.assign(editor, { contract: '0.2', frame: 'wide' });
  view.document.body.replaceChildren(editor);
  const open = () => { Object.assign(editor, { section: structuredClone(stored), rev: 'a', fieldRevs: {} }); };
  open();
  editor.accept = (/** @type {any[]} */ ops) => new Promise((done) => { waiting.push({ ops, done }); });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const flush = async () => { for (let i = 0; i < 3; i++) { await quiet(); t.mock.timers.tick(150); } await quiet(); };
  const block = (/** @type {string} */ id) => editor.querySelector(`[data-slot=agility-canvas] [data-block-id=${id}]`);
  const key = (/** @type {string} */ name) => /** @type {any} */ (view.document.activeElement).dispatchEvent(
    new view.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
  return { editor, flush, block, waiting, open, stored: () => area(stored), places: () => area(editor.section),
    async move() {
      editor.focusBlock('h1');
      block('h1').focus();
      for (const name of [' ', 'ArrowRight', ' ']) { key(name); await flush(); }
      assert.equal(waiting.length, 1, 'the app is asked');
    },
    /** The step is stored, and then the app says yes. @param {string} rev */
    async answer(rev) {
      const { ops, done } = /** @type {any} */ (waiting.shift());
      for (const { op, id, frame, area: to } of ops) {
        if (op === 'place') stored.layout.frames[frame].places[id].area = to;
      }
      done(yes(rev));
      await flush();
    },
    bar: () => [...editor.querySelector('[data-slot=agility-said-line]').children]
      .filter((line) => !line.hidden).map((line) => line.firstElementChild.textContent).join(' ') };
}

for (const when of WHEN) test(`an app whose yes stores each step gave a new rev, and the yes comes ${when}`, async (t) => {
  const { editor, block, move, answer, bar, open, stored, places, flush } = await host(t);
  await move();
  editor.rev = 'other';
  await flush();
  if (when === 'late') t.mock.timers.tick(10_000);
  const box = ownBox(block('p1'));
  await answer('move');
  const said = bar();
  assert.ok(box.isConnected);
  assert.deepEqual(places(), old);
  box.remove();
  open();
  await flush();
  assert.deepEqual([stored(), places()], [moved, moved], 'opened again, the block is where the yes put it');
  assert.equal(said, STORED);
});

for (const [name, op] of /** @type {const} */ ([
  ['moved another block', { op: 'place', id: 'p1', frame: 'wide', area: [20, 1, 23, 6] }],
  ['added a block', { op: 'insert-after', afterId: 'p1', block: { id: 'new', type: 'paragraph', text: 'More' } }],
])) test(`the author has ${name} since: the late yes is told, as the first move is stored`, async (t) => {
  const { editor, move, waiting, answer, bar, open, stored, places, flush } = await host(t);
  await move();
  editor.rev = 'other';
  await flush();
  t.mock.timers.tick(10_000);
  const [late] = waiting.splice(0);
  assert.ok(editor.apply(op));
  await answer('since');
  waiting.push(late);
  await answer('move');
  const shown = places(), said = bar();
  open();
  await flush();
  assert.deepEqual([shown, places(), stored()], [old, moved, moved]);
  assert.equal(said, STORED);
});

test('the author has moved the block since, and back: the late yes doesn’t say or show that the first move stands',
  async (t) => {
    const { editor, move, waiting, answer, bar, open, stored, places, flush } = await host(t);
    await move();
    editor.rev = 'other';
    await flush();
    t.mock.timers.tick(10_000);
    const late = waiting.splice(0);
    // The app stored the first move, but its yes is on its way still.
    for (const to of [[1, 4, 4, 14], old]) {
      assert.ok(editor.apply({ op: 'place', id: 'h1', frame: 'wide', area: to }));
      await answer('since');
    }
    late[0].done(yes('move'));
    await flush();
    const shown = places(), said = bar();
    open();
    await flush();
    assert.deepEqual([shown, places(), stored()], [old, old, old], 'the page shows what is stored');
    assert.doesNotMatch(said, /was moved/);
  });
