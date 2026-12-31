// An app that is asked about each step (`accept`) says no to a drag, a new size by key or a lifted move. The block goes
// back, and the bar says that it does, and why.
import { deepEqual, doesNotMatch, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { NO } from '../src/canvas/refused-text.js';
import { createController } from '../src/element/controller.js';
import { refusedSaid as movedNot, saysRefused } from '../src/element/move-said.js';
import { lostSaid, refusedSaid } from '../src/element/not-saved.js';
import { NOT_YET, notWritten } from '../src/element/one-click-said.js';
import { open, sleep, view } from '../test-support/held-article.mjs';
import { later, slow } from '../test-support/slow-app.mjs';

const NAME = 'Paragraph “Draft”';

/** What can be seen in the bar, each message by itself. @param {any} editor */
const bar = (editor) => [...editor.querySelectorAll('[data-slot=agility-said-line] > div')].filter((at) => !at.hidden)
  .map((at) => at.firstElementChild.textContent);
/** @param {any} editor */
const aloud = (editor) => editor.querySelector('[data-slot=agility-said-aloud]').textContent;

/** The first block is chosen. @param {any} t */
async function app(t) {
  const me = await slow(t), { editor } = me;
  /** @type {string[]} */ const errors = [];
  editor.addEventListener('bp-agility:error', (/** @type {any} */ { detail }) => errors.push(detail.message));
  editor.focusBlock('h1');
  await later();
  const area = () => editor.section.layout.frames.wide.places.h1.area.join();
  return { ...me, area, errors, bar: () => bar(editor),
    async no() {
      equal(me.waiting(), 1, 'the app is asked once');
      me.fail('no');
      await me.answer();
      await later();
      me.fail('');
      equal(me.waiting(), 0, 'nothing more is asked');
    } };
}
/** @typedef {Awaited<ReturnType<typeof app>>} App */

const smaller = (/** @type {App} */ me) => me.key('ArrowLeft', { shiftKey: true });
/** @type {[string, (me: App) => Promise<unknown>, string][]} */ const KEYS = [
  ['a new size with Shift and an arrow', smaller, `Could not resize ${NAME}. No room`],
  ['a new size with Alt, Shift and an arrow', async (me) => {
    await me.key('ArrowLeft', { altKey: true, shiftKey: true });
    me.box().dispatchEvent(new view.KeyboardEvent('keyup', { key: 'Alt', bubbles: true }));
  }, `Could not resize ${NAME}. No room`],
  ['a lifted move that is dropped', async (me) => {
    await me.key(' ');
    await me.key('ArrowRight');
    await me.key(' ');
  }, `Could not move ${NAME}. No room`],
];
for (const [what, step, said] of KEYS) test(`${what}: the app says no, and only that is said, once`, async (t) => {
  const me = await app(t), was = me.area();
  await step(me);
  await later(70);
  ok(me.bar().length, 'the size or the drop is told of at once');
  await me.no();
  deepEqual([me.bar(), me.area(), me.errors], [[said], was, ['No room']]);
  await later(70);
  equal(aloud(me.editor).split('Could not').length - 1, 1, aloud(me.editor));
  me.editor.focusBlock('p1');
  await later();
  deepEqual(me.bar(), [], 'the next choice ends it');
});

test('the app says yes: no refusal is said', async (t) => {
  const me = await app(t), was = me.area();
  await smaller(me);
  await me.answer();
  await later();
  ok(me.area() !== was);
  doesNotMatch(me.bar().join(' | '), /Could not/);
});

/** An article under contract 0.2, where moves and Undo may wait for an answer. @param {any} t */
function waits(t) {
  /** @type {((yes: boolean) => void)[]} */ const answers = [];
  const page = open(t, 5, { accept: () => new Promise((done, no) => {
    answers.push((yes) => yes ? done({ rev: '2', field_revs: {} }) : no(new Error('No room')));
  }) });
  page.editor.focusBlock('b1');
  return { ...page, answers,
    key: (/** @type {string} */ key, how = {}) => page.node('b1').dispatchEvent(
      new view.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...how })),
    async answer(/** @type {boolean} */ yes) {
      equal(answers.length, 1, 'the app is asked once');
      answers.shift()?.(yes);
      await sleep(20);
    } };
}
for (const [what, cancelled, then] of /** @type {[string, string, (me: any) => unknown][]} */ ([
  ['a move', 'waiting moves', (me) => me.key('ArrowDown', { altKey: true })],
  ['an Undo', '1 queued Undo request', ({ editor }) => editor.undo()]])) {
  test(`${what} that waits is cancelled, and that doesn’t cover why`, async (t) => {
    const me = waits(t), { editor, order, places, answers } = me;
    me.key('ArrowLeft', { shiftKey: true });
    await me.answer(true);
    const was = [order(), places()];
    me.key('ArrowLeft', { shiftKey: true });
    then(me);
    await me.answer(false);
    deepEqual([[order(), places()], bar(editor), answers.length], [was,
      [`Could not resize Paragraph “Words of 1”. Cancelled ${cancelled}. No room`], 0]);
  });
}

/** @typedef {ReturnType<typeof waits>} Waits */
const RESIZED = 'Could not resize Paragraph “Words of 1”. No room';
const pulled = async (/** @type {Waits} */ { hand, node, band, move, letGo }) => {
  const y = band('b1').top + 40;
  await hand.down(node('b1').querySelector('[data-resize=e]'), { x: 600, y });
  await move(450, y);
  await letGo(450, y);
};
const widthKey = (/** @type {Waits} */ { node }) => node('b1').querySelector('[data-resize=e]').dispatchEvent(
  new view.KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }));
// As Layout does.
const applied = (/** @type {Waits} */ { editor }) => ok(editor.apply(
  { op: 'place', section: 's1', frame: 'wide', id: 'b1', area: [2, 5, 3, 18] }, 'Resized'));
for (const [what, first, next] of /** @type {[string, (me: Waits) => unknown, (me: Waits) => unknown][]} */ ([
  ['by its edge', pulled, pulled], ['with the keys on its width', widthKey, widthKey],
  ['by its edge, and then under Layout', pulled, applied]])) {
  test(`a new size ${what}: a yes to the next step takes away what was said of the no`, async (t) => {
    const me = waits(t), was = me.places();
    await first(me);
    await me.answer(false);
    await sleep(60);
    deepEqual([me.places(), bar(me.editor)], [was, [RESIZED]]);
    await next(me);
    await me.answer(true);
    await sleep(60);
    ok(me.places() !== was, 'it went in');
    deepEqual([me.editor.selected, bar(me.editor)], [['b1'], []]);
  });
}

test('a step that goes in takes away nothing else that was said of a no', async (t) => {
  const me = await app(t), was = me.area(), no = 'Could not delete this block. No room';
  me.editor.focusBlock('p1');
  ok(me.editor.deleteBlock());
  await me.no();
  deepEqual(me.bar(), [no]);
  ok(me.editor.apply({ op: 'place', section: 's1', frame: 'wide', id: 'h1', area: [1, 5, 2, 18] }, 'Resized'));
  await me.answer();
  await later();
  ok(me.area() !== was, 'it went in');
  deepEqual(me.bar(), [no]);
  ok(saysRefused(movedNot(`Moved ${NAME}`)[0]));
  for (const text of [lostSaid('Draft')[0], notWritten('Draft', NOT_YET)[0],
    refusedSaid('Draft', { why: NO, words: true, how: '' })[0]]) ok(!saysRefused(text), text);
});

test('another block is chosen before the answer: the one that went back is named', async (t) => {
  const me = await app(t);
  await smaller(me);
  me.editor.focusBlock('p1');
  await me.no();
  deepEqual([me.editor.selected, me.bar()], [['p1'], [`Could not resize ${NAME}. No room`]]);
});

test('an app that says no at once: the size it didn’t get isn’t said after it', async (t) => {
  const me = await app(t), was = me.area();
  me.editor.accept = () => { throw new Error('No room'); };
  await smaller(me);
  await later();
  deepEqual([me.bar(), me.area()], [[`Could not resize ${NAME}. No room`], was]);
});

for (const [what, pull, said] of /** @type {const} */ ([
  ['carried down with the mouse', false, 'Could not move Paragraph “Words of 1”. No room'],
  ['pulled by its edge', true, 'Could not resize Paragraph “Words of 1”. No room']])) {
  test(`a text ${what}: the app says no, it goes back, and the bar says why`, async (t) => {
    /** @type {(() => void)[]} */ const answers = [];
    const page = open(t, 5, { accept: () => new Promise((_, no) => {
      answers.push(() => no(new Error('No room')));
    }) }), { editor, hand, node, band } = page, was = [page.order(), page.places()];
    const y = band('b1').top + 40, x = pull ? 600 : 300, [dx, dy] = pull ? [-150, 0] : [30, 200];
    editor.select(['b1']);
    if (pull) await hand.down(node('b1').querySelector('[data-resize=e]'), { x, y });
    else await page.take('b1', x, y);
    await page.move(x + dx, y + dy);
    await page.letGo(x + dx, y + dy);
    equal(answers.length, 1);
    answers[0]();
    await sleep(60);
    deepEqual([page.order(), page.places(), bar(editor), answers.length], [...was, [said], 1]);
  });
}

test('where no app is asked, the page tells of an error itself, and the bar’s note adds nothing', () => {
  const block = { id: 'a', type: 'paragraph', text: 'Draft' };
  const section = { type: 'section', id: 's', blocks: [block], layout: { mode: 'place', relations: [],
    grid: { row: 'token:row.m', gap: 'token:gap.m' },
    frames: { wide: { cols: 24, ref: true, places: { a: { area: [1, 1, 2, 9] } } } } } };
  for (const asks of [false, true]) {
    /** @type {string[]} */ const said = [];
    /** @type {string[]} */ const errors = [];
    const ctrl = createController(/** @type {any} */ ({ getFrame: () => 'wide', isReadOnly: () => false,
      onRender() {}, onSyncChrome() {}, onSyncSelection() {}, onFocusSelected() {},
      onSay: (/** @type {string} */ text) => { if (text) said.push(text); },
      onEmit: (/** @type {string} */ name) => { if (name === 'error') errors.push(name); } }));
    ctrl.setSection(section);
    ctrl.select(['a']);
    if (asks) ctrl.accept = async () => ({ rev: '2' });
    // It can't be done: there is no such block.
    ctrl.drag({ op: 'place', section: 's', frame: 'wide', id: 'gone', area: [1, 1, 2, 9] }, `Moved ${NAME}`);
    deepEqual([said.length, errors.length], [asks ? 1 : 0, 1]);
    if (asks) match(said[0], /^Could not move Paragraph “Draft”\. ./);
  }
});
