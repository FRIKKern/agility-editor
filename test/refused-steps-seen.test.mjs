// An app that is asked about each step (`accept`) says no to a drag, a new size by key or a lifted move. The block goes
// back, and the bar says that it does, and why.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { createController } from '../src/element/controller.js';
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
test('an Undo that waits is cancelled, and that doesn’t cover why', async (t) => {
  const me = waits(t), { editor, order, places, answers } = me;
  me.key('ArrowLeft', { shiftKey: true });
  await me.answer(true);
  const was = [order(), places()];
  me.key('ArrowLeft', { shiftKey: true });
  editor.undo();
  await me.answer(false);
  deepEqual([[order(), places()], bar(editor), answers.length], [was,
    [`Could not resize Paragraph “Words of 1”. Cancelled 1 queued Undo request. No room`], 0]);
});

/** @typedef {ReturnType<typeof waits>} Waits */
const RESIZED = 'Could not resize Paragraph “Words of 1”. No room';
const pulled = async (/** @type {Waits} */ { hand, node, band, move, letGo }) => {
  const y = band('b1').top + 40;
  await hand.down(node('b1').querySelector('[data-resize=e]'), { x: 600, y });
  await move(450, y);
  await letGo(450, y);
};

test('a new size by its edge: a yes to the next step takes away what was said of the no', async (t) => {
  const me = waits(t), was = me.places();
  await pulled(me);
  await me.answer(false);
  await sleep(60);
  deepEqual([me.places(), bar(me.editor)], [was, [RESIZED]]);
  await pulled(me);
  await me.answer(true);
  await sleep(60);
  ok(me.places() !== was, 'it went in');
  deepEqual([me.editor.selected, bar(me.editor)], [['b1'], []]);
});

test('a text pulled by its edge: the app says no, it goes back, and the bar says why', async (t) => {
  /** @type {(() => void)[]} */ const answers = [];
  const page = open(t, 5, { accept: () => new Promise((_, no) => {
    answers.push(() => no(new Error('No room')));
  }) }), { editor, hand, node, band } = page, was = [page.order(), page.places()];
  const y = band('b1').top + 40;
  editor.select(['b1']);
  await hand.down(node('b1').querySelector('[data-resize=e]'), { x: 600, y });
  await page.move(450, y);
  await page.letGo(450, y);
  equal(answers.length, 1);
  answers[0]();
  await sleep(60);
  deepEqual([page.order(), page.places(), bar(editor), answers.length], [...was, [RESIZED], 1]);
});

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
