// A move that is taken back flies back, and one that is done again flies there: the block on its paper, and the others
// beside it. The page is changed before anything moves, and whatever comes in between ends the movement at once. No
// word is lost, doubled or moved to another block, and the caret ends where it does with nothing gliding.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { reorderArticle } from '../src/canvas/article-flow.js';
import { isMove } from '../src/canvas/soft-undo.js';
import { STANDALONE_HISTORY } from '../src/history/stack.js';
import { openRoom, quiet, sleep, view } from '../test-support/held-room.mjs';

const TEXT = '[data-slot=agility-text]', HOME = 'b0,b1,b2,b3,b4,b5', MOVED = 'b0,b2,b3,b1,b4,b5';

/** @param {any} t @param {any} [how] */
function openUndo(t, how) {
  const page = openRoom(t, 6, how);
  return { ...page,
    /** The author moves b1 to where `at` stands. @param {number} at @param {string} [id] */
    move(at, id = 'b1') {
      page.editor.select([id]);
      const ops = reorderArticle(page.editor.section, [id], at);
      ok(ops.length && page.editor.apply(ops, 'Moved text'), 'it is moved');
    },
    /** What flies or slides: which block, from where, and how. */
    glides: () => page.running.filter(({ node, keys, id }) => keys[0].transform
      && node === page.node(id)?.firstElementChild)
      .map(({ id, keys, how }) => `${id} ${keys[0].transform} ${how.duration} ${how.easing}`).sort(),
    ids: () => [...page.canvas.querySelectorAll('[data-slot=agility-block]')]
      .map((node) => node.dataset.blockId).join(),
  };
}

test('Undo and Redo of a move: the block flies, the others slide, as when it is let go', async (t) => {
  const page = openUndo(t);
  page.move(3);
  deepEqual([page.order(), page.glides()], [MOVED, []], 'a step that isn’t Undo or Redo is as before');
  for (const [step, order, glides] of /** @type {const} */ ([
    ['undo', HOME, ['b1 translate(0px, 160px) 200 ease-out', 'b2 translate(0px, -80px) 200 ease-out',
      'b3 translate(0px, -80px) 200 ease-out']],
    ['redo', MOVED, ['b1 translate(0px, -160px) 200 ease-out', 'b2 translate(0px, 80px) 200 ease-out',
      'b3 translate(0px, 80px) 200 ease-out']],
  ])) {
    const words = new Map(page.words());
    page.editor[step]();
    deepEqual([page.order(), page.ids()], [order, order], 'the history and the page are changed at once');
    deepEqual(page.glides(), glides);
    const sheets = page.canvas.querySelectorAll('[data-slot=agility-block] > [aria-hidden=true]:not([data-resize])');
    deepEqual([...sheets].filter((each) => each.children.length).map((each) => each.parentElement.dataset.blockId),
      ['b1'], 'one lies on paper');
    await page.rest();
    deepEqual([page.words(), page.left()], [order.split(',').map((id) => [id, words.get(id)]), []]);
  }
});

test('Undo and Redo of something else: nothing glides', async (t) => {
  const block = { id: 'new', type: 'paragraph', text: 'New' };
  const area = [2, 5, 3, 13], page = openUndo(t);
  for (const op of [{ op: 'patch-block', id: 'b1', set: { text: 'Other words' } },
    { op: 'remove-block', id: 'b3' }, { op: 'insert-after', section: 's1', afterId: 'b1', block },
    { op: 'place', section: 's1', frame: 'wide', id: 'b1', area }]) {
    page.editor.select(['b1']);
    const was = JSON.stringify(page.editor.section);
    ok(page.editor.apply(op, 'Changed'), op.op);
    ok(JSON.stringify(page.editor.section) !== was, op.op);
    for (const step of ['undo', 'redo', 'undo']) {
      page.editor[step]();
      deepEqual([page.glides(), page.left()], [[], []], `${step} of ${op.op}`);
    }
    equal(page.order(), HOME);
  }
});

test('a move is told from a new size', () => {
  const map = (/** @type {Record<string, string>} */ areas) => new Map(Object.entries(areas));
  const was = map({ a: '1,1,3,5', b: '1,5,3,9' });
  equal(isMove(was, map({ a: '1,3,3,7', b: '1,5,3,9' }), ['a']), true, 'to the side on a grid');
  equal(isMove(was, map({ a: '1,1,3,7', b: '1,7,3,11' }), ['a']), false, 'wider, and the other made room');
  equal(isMove(was, map({ b: '1,5,3,9', a: '1,1,3,5' }), ['a']), true, 'another order');
  equal(isMove(was, map({ a: '1,1,3,5' }), ['a']), false, 'one is gone');
  equal(isMove(was, was, ['a']), false);
  equal(isMove(was, map({ b: '1,5,3,9', a: '1,1,3,5' }), []), false, 'none is chosen');
});

/** @param {any} page @param {string} type */
const send = (page, type) => page.node('b1').dispatchEvent(Object.assign(new view.Event(type, { bubbles: true }),
  type === 'keydown' ? { key: 'Shift' } : {}));
/** What comes in the middle of a flight. @type {Record<string, (page: any) => unknown>} */
const BETWEEN = {
  'a key': (page) => send(page, 'keydown'),
  'a press on the block': (page) => send(page, 'pointerdown'),
  'a letter from a phone': (page) => send(page, 'beforeinput'),
  'a scroll': (page) => page.scroll(30),
  'a new size of the window': () => view.dispatchEvent(new view.Event('resize')),
  'somebody else’s step': (page) => ok(page.editor[STANDALONE_HISTORY]().receive({ prevRev: page.editor.rev,
    rev: 'theirs', actor: 'them', patch: { op: 'patch-block', id: 'b4', set: { text: 'Theirs' } } })),
  'a step of an app': (page) => ok(page.editor.apply({ op: 'patch-block', id: 'b4', set: { text: 'Theirs' } }, 'Its')),
  'another page': (page) => { page.editor.section = structuredClone(page.editor.section); },
};

for (const [what, come] of Object.entries(BETWEEN)) {
  test(`${what} ends the flight at once, at the right place`, async (t) => {
    const page = openUndo(t);
    page.move(3);
    page.editor.undo();
    ok(page.glides().length, 'it flies');
    await come(page);
    deepEqual([page.glides(), page.order(), page.ids(), page.left()], [[], HOME, HOME, []]);
  });
}

test('a scroll that is told of late, and has moved nothing since, doesn’t end it', async (t) => {
  const page = openUndo(t);
  page.move(3);
  page.editor.undo();
  view.dispatchEvent(new view.Event('scroll'));
  equal(page.glides().length, 3);
});

test('a second Undo in the middle of a flight begins where the first one ends', async (t) => {
  const page = openUndo(t);
  page.move(3);
  page.move(5);
  page.editor.undo();
  deepEqual([page.order(), page.glides()[0]], [MOVED, 'b1 translate(0px, 160px) 200 ease-out']);
  page.editor.undo();
  deepEqual([page.order(), page.glides()], [HOME, ['b1 translate(0px, 160px) 200 ease-out',
    'b2 translate(0px, -80px) 200 ease-out', 'b3 translate(0px, -80px) 200 ease-out']]);
  await page.rest();
  deepEqual(page.left(), []);
});

test('Undo while a block still lands from the hand: it lies on one paper, and flies from where it was to land',
  async (t) => {
    const page = openUndo(t), y = page.band('b1').top + 20;
    page.editor.select(['b1']);
    await page.take('b1', 300, y);
    for (const dy of [30, 180]) await page.move(300, y + dy);
    await page.rest();
    await page.letGo(300, y + 180);
    await sleep(40);
    ok(page.glides().length, 'it lands');
    page.pass(100);
    page.editor.undo();
    deepEqual([page.order(), page.glides()[0]], [HOME, 'b1 translate(0px, 160px) 200 ease-out']);
    equal(page.looks('b1').paper.length, 1);
    await page.rest();
    deepEqual(page.left(), []);
  });

test('a block that is grabbed while it flies back is in the hand alone, on one paper', async (t) => {
  const page = openUndo(t), y = page.band('b1').top + 20;
  page.move(3);
  page.editor.undo();
  page.pass(100);
  await page.take('b1', 300, y);
  deepEqual([page.glides(), page.left()], [[], []], 'the press ends the flight');
  await page.move(300, y + 30);
  deepEqual([page.inHand('b1').length, page.looks('b1').paper.length], [1, 0]);
  await page.letGo(300, y + 30);
  await sleep(40);
  await page.rest();
  deepEqual([page.order(), page.left()], [HOME, []]);
});

test('where it goes is out of sight, or less motion is asked for: the page is there in one frame', async (t) => {
  for (const calm of [false, true]) {
    const page = openUndo(t, { calm });
    page.move(3);
    if (!calm) await page.scroll(400);
    page.editor.undo();
    deepEqual([page.order(), page.running.length, page.left()], [HOME, 0, []]);
    page.editor.remove();
  }
});

/** Opens the text of `id` and writes in it. @param {any} page @param {string} id */
function write(page, id) {
  page.editor.focusBlock(id);
  view.document.activeElement?.dispatchEvent(new view.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  const box = page.node(id).querySelector(TEXT);
  ok(box, 'the text is open');
  box.setRangeText(' mine', 5, 5, 'end');
  box.dispatchEvent(new view.Event('input', { bubbles: true }));
}

/** All the author can see and lose: the words of the page and of each block, the open text, the focus and the caret.
 * @param {any} page */
function state(page) {
  const at = /** @type {any} */ (view.document.activeElement), box = page.canvas.querySelector(TEXT);
  return { order: page.order(), ids: page.ids(), words: page.words(),
    stored: page.editor.section.blocks.map((/** @type {any} */ each) => each.text ?? each.heading ?? null),
    open: box && [box.closest('[data-block-id]').dataset.blockId, box.value],
    focus: [at?.localName, at?.closest('[data-block-id]')?.dataset.blockId, at?.selectionStart, at?.selectionEnd],
    chosen: page.editor.selected };
}

/** The same steps with and without anything that glides: what is there after each. With less motion asked for, the page
 * is drawn as it always was. @param {any} t @param {boolean} calm @param {string} open @param {string} answer */
async function lived(t, calm, open, answer) {
  let late = false, rev = 1, flew = 0;
  /** @type {((well: boolean) => void)[]} */ const waiting = [], yes = () => ({ rev: `${++rev}`, field_revs: {} });
  const page = openUndo(t, { calm, ...answer && { accept: () => !late ? yes() : new Promise((done, fail) => {
    waiting.push((well) => well ? done(yes()) : fail(new Error('No room')));
  }) } });
  const seen = [];
  page.move(3);
  await quiet();
  if (open) write(page, open);
  late = true;
  for (const step of ['undo', 'undo', 'redo']) {
    page.editor[step]();
    await quiet();
    seen.push(state(page));
    if (answer !== 'never') while (waiting.length) { waiting.shift()?.(answer !== 'no'); await sleep(10); }
    flew += page.glides().length;
    seen.push(state(page));
    await page.rest();
    seen.push(state(page));
    deepEqual(page.left(), []);
  }
  page.editor.remove();
  return { seen, flew };
}

for (const answer of ['', 'yes', 'no', 'never']) for (const open of ['', 'b1', 'b3']) {
  const app = answer ? `an app that answers late says ${answer}` : 'no app';
  const words = open ? `words not stored in ${open}` : 'no open text';
  test(`${app}, ${words}: words, focus and caret are as without a flight`,
    async (t) => {
      const still = await lived(t, true, open, answer), flown = await lived(t, false, open, answer);
      equal(still.flew, 0);
      if (!open) equal(flown.flew > 0, answer === '' || answer === 'yes', `${flown.flew} glided`);
      deepEqual(flown.seen, still.seen);
      for (const { ids, words: all } of flown.seen) {
        equal(new Set(ids.split(',')).size, 6);
        equal(all.length, 6);
      }
    });
}
