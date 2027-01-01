// Files chosen one after the other for the same Image block, in an app that takes its time to answer each step. What the
// panel says is about the last one: an answer to an earlier file, which comes later, doesn't take that back, and isn't
// told as if it were about the last. And a step that never gets its answer is told as not added.
import { deepEqual, doesNotMatch, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { CHANGED, FAILED, SAID_NO } from '../src/chrome/picture-said.js';
import { EMPTY, field, SRC, story } from '../test-support/first-picture-app.mjs';
import { quiet, view } from '../test-support/held-saves.mjs';
import { file } from '../test-support/new-picture.mjs';
import { picture, url } from '../test-support/picture-panel.mjs';

/** @typedef {import('node:test').TestContext} TestContext */
const PIER = { ...EMPTY, src: SRC, alt: 'A pier' };
const other = (/** @type {number} */ n) => file(`${n}.png`, picture(n));

/** Each file on its way looks again every 200 ms, on a clock of its own. Here the test says which of them looks next.
 * @param {TestContext} t */
function clocks(t) {
  const { setTimeout } = view, /** @type {(() => void)[]} */ held = [];
  Object.assign(view, { setTimeout: (/** @type {any} */ run, /** @type {number} */ ms, /** @type {any[]} */ ...more) =>
    ms === 200 ? held.push(run) : setTimeout.call(view, run, ms, ...more) });
  t.after(() => { Object.assign(view, { setTimeout }); });
  return {
    count: () => held.length,
    /** All that wait now look once. @param {boolean} [newest] the newest first */
    async look(newest = false) {
      const now = held.splice(0);
      for (const run of newest ? now.reverse() : now) {
        run();
        await quiet();
      }
    },
  };
}

for (const newest of [false, true]) for (const way of ['chosen', 'pasted']) {
  const order = `the ${newest ? 'later' : 'earlier'} file looks first`;
  test(`a yes to file one doesn’t take back that file two (${way}) was not added: ${order}`, async (t) => {
    const me = await story(t, EMPTY, { late: true }), clock = clocks(t);
    await me.write('alt', 'A pier');
    await me.bring('chosen');
    await me.bring(way, 100, other(2));
    deepEqual([me.waits(), clock.count(), me.now()], [1, 2, EMPTY], 'one waits for the app, two for its turn');
    match(me.panel(), /“2\.png” ready for the page/);
    await me.answer(false, 0);
    for (let n = 0; n < 3; n++) await clock.look(newest);
    deepEqual([me.now(), me.stored(), me.panel()], [PIER, PIER, CHANGED]);
    equal(clock.count(), 0);
    await me.settle();
  });

  test(`a no to file one isn’t told while file two (${way}) is on its way: ${order}`, async (t) => {
    const me = await story(t, EMPTY, { late: true }), clock = clocks(t);
    await me.write('alt', 'A pier');
    await me.bring('chosen');
    await me.bring(way, 100, other(2));
    await me.answer(true, 0);
    for (let n = 0; n < 3; n++) {
      await clock.look(newest);
      match(me.panel(), /“2\.png” ready for the page/);
      doesNotMatch(me.panel(), /not added/);
    }
    await me.answer(false, 0);
    await clock.look();
    deepEqual([me.now(), me.panel()], [{ ...PIER, src: url(picture(2)) }, '']);
    await me.settle();
  });

  test(`of three files the panel speaks of the last (${way}): ${order}`, async (t) => {
    for (const no of [false, true]) {
      const me = await story(t, EMPTY, { late: true }), clock = clocks(t);
      await me.write('alt', 'A pier');
      await me.bring('chosen');
      await me.bring('chosen', 100, other(2));
      await me.bring(way, 100, other(3));
      await me.answer(no, 0);
      await clock.look(newest);
      await clock.look(newest);
      if (no) {
        match(me.panel(), /“3\.png” ready for the page/);
        await me.answer(true, 0);
        await clock.look();
      }
      deepEqual([me.now(), me.panel()], no ? [EMPTY, SAID_NO] : [PIER, CHANGED]);
      equal(field('alt').value, 'A pier');
      await me.settle();
    }
  });
}

test('with a file for another block between, each block has what is said of its own last file', async (t) => {
  for (const newest of [false, true]) {
    const two = { ...EMPTY, id: 'two' }, me = await story(t, EMPTY, { late: true, more: [two] }), clock = clocks(t);
    await me.bring('chosen');
    me.editor.focusBlock('two');
    await quiet();
    await me.bring('chosen', 100, other(2));
    me.editor.focusBlock('img');
    await quiet();
    await me.bring('chosen', 100, other(3));
    await me.answer(false, 0);
    for (let n = 0; n < 2; n++) await clock.look(newest);
    equal(me.now().src, SRC);
    ok(me.panel().startsWith(CHANGED), me.panel()); // and that the picture has no description
    me.editor.focusBlock('two');
    await quiet();
    match(me.panel(), /“2\.png” ready for the page/);
    await me.answer(true, 0);
    await clock.look();
    deepEqual([me.block('two'), me.panel()], [two, SAID_NO]);
    me.editor.focusBlock('img');
    await quiet();
    ok(me.panel().startsWith(CHANGED), me.panel());
    await me.settle();
  }
});

for (const [what, drop] of /** @type {[string, (editor: any) => void][]} */ ([
  ['rev', (editor) => { editor.rev = '7'; }], ['fieldRevs', (editor) => { editor.fieldRevs = { title: 1 }; }],
])) {
  test(`a host that sets ${what} before it has answered drops the step, and the panel says so`, async (t) => {
    for (const after of [false, true]) {
      const me = await story(t, EMPTY, { late: true }), clock = clocks(t);
      await me.write('alt', 'A pier');
      await me.bring('chosen');
      drop(me.editor);
      // Another step may get its yes before the panel has looked.
      if (after) {
        ok(me.editor.apply({ op: 'patch-block', id: 'p1', set: { text: 'One' } }));
        await me.answer(false, 0);
        await me.answer(false, 0);
      }
      await clock.look();
      deepEqual([me.now(), field('alt').value, me.panel()], [EMPTY, 'A pier', FAILED]);
      await me.settle();
    }
  });
}

test('an error about something else, while the app thinks, isn’t taken for its answer', async (t) => {
  const me = await story(t, EMPTY, { late: true }), clock = clocks(t);
  await me.write('alt', 'A pier');
  await me.bring('chosen');
  me.editor.section = { type: 'section' };
  equal(me.errors.length, 1);
  await clock.look();
  match(me.panel(), /ready for the page/);
  await me.answer(false, 0);
  await clock.look();
  deepEqual([me.now(), me.panel()], [PIER, '']);
  await me.settle();
});

test('Undo right after the yes: the panel doesn’t go on saying that the picture is on its way', async (t) => {
  const more = [{ ...EMPTY, id: 'two' }], me = await story(t, EMPTY, { late: true, more }), clock = clocks(t);
  await me.bring('chosen');
  me.editor.focusBlock('two');
  await quiet();
  await me.answer(false, 0);
  me.undo();
  await quiet();
  await me.answer(false, 0);
  await clock.look();
  me.editor.focusBlock('img');
  await quiet();
  deepEqual([me.now(), me.panel()], [{ ...EMPTY, src: '' }, '']);
  await me.settle();
});

test('after a file and Undo a first alt text goes in with the next file, and Undo and Redo take both', async (t) => {
  const me = await story(t);
  await me.bring('chosen');
  me.undo();
  await quiet();
  deepEqual(me.now(), { ...EMPTY, src: '' });
  await me.write('alt', 'A pier');
  await me.bring('chosen', 100, other(2));
  const both = { ...PIER, src: url(picture(2)) };
  deepEqual([me.now(), me.stored(), me.panel()], [both, both, '']);
  for (let round = 0; round < 2; round++) {
    me.undo();
    await quiet();
    deepEqual([me.now(), me.stored()], [{ ...EMPTY, src: '', alt: '' }, me.now()]);
    me.redo();
    await quiet();
    deepEqual([me.now(), me.stored()], [both, both]);
  }
  await me.settle();
});

test('another block chosen while the file is read: the picture goes in alone, and the alt text is kept', async (t) => {
  const two = { ...EMPTY, id: 'two' }, me = await story(t, EMPTY, { more: [two] }), open = me.slow();
  await me.write('alt', 'A pier');
  await me.bring('chosen', 20);
  me.editor.focusBlock('two');
  await quiet();
  await open();
  await me.later(100);
  deepEqual([me.now(), me.block('two'), field('alt').value], [{ ...EMPTY, src: SRC }, two, '']);
  me.editor.focusBlock('img');
  await quiet();
  equal(field('alt').value, 'A pier');
  await me.settle();
});
