// When an app that is asked about each step (`accept`) says no, or the editor itself does: a drop that is refused in
// the same call is never called dropped, and a reason that isn't words is never shown as "[object Object]". An answer
// to a drop that comes later is tested in dropped-when-answered.test.mjs. What the editor refuses is seen, and not only
// read out.
import { deepEqual, doesNotMatch, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { errorDetail } from '../src/element/commit.js';
import { REPLACED, sayWords } from '../src/element/key-note.js';
import { NOT_YET, notWritten } from '../src/element/one-click-said.js';
import { BOUND_BLOCK, ONLY_BLOCK } from '../src/ops/remove-block.js';
import { later, slow, view } from '../test-support/slow-app.mjs';

const NAME = 'Paragraph “Draft”', NO_WORDS = 'It didn’t go through. No reason was given in words.';
/** @param {any} t @param {any[]} [blocks] */
async function app(t, blocks) {
  const me = await slow(t, blocks), { editor } = me;
  const of = (/** @type {string} */ slot) => editor.querySelector(`[data-slot=${slot}]`);
  editor.focusBlock('h1');
  await later(70);
  return { ...me, area: () => editor.section.layout.frames.wide.places.h1.area.join(),
    bar: () => [...of('agility-said-line').children].filter((at) => !at.hidden)
      .map((at) => at.firstElementChild.textContent),
    /** What a screen reader gets: from the alert at once, and from the bar a moment after. */
    async heard() {
      await later(70);
      return [of('agility-status')?.textContent, ...[...of('agility-said-aloud').children]
        .map((at) => at.textContent)].filter(Boolean);
    } };
}
/** @typedef {Awaited<ReturnType<typeof app>>} App */

const bare = Object.create(null);
/** @type {[string, unknown][]} */ const WORDLESS = [['an object', { code: 'full' }], ['nothing', undefined],
  ['an error made of an object', new Error(/** @type {any} */ ({ code: 'full' }))], ['an error without words', Error()],
  ['an object for a message', { message: { text: 'No room' } }], ['an object that can’t be written', bare],
  ['a list of objects', [{}, {}]]];
const quote = { op: 'insert-after', section: 's1', afterId: 'p1', block: { id: 'q1', type: 'quote', text: '' } };
/** @type {[string, (me: App) => unknown, string][]} */ const STEPS = [
  ['a new size', (me) => me.key('ArrowLeft', { shiftKey: true }), `Could not resize ${NAME}. `],
  ['Delete', (me) => { me.editor.focusBlock('p1'); return me.key('Delete'); }, 'Could not delete this block. '],
  ['a quote', (me) => me.editor.apply([quote], 'Inserted Quote', 'q1'), 'Could not add Quote. '],
  ['Undo', (me) => me.editor.undo(), '']];
for (const [what, step, said] of STEPS) test(`${what}: a reason that isn’t words is said to be none`, async (t) => {
  const me = await app(t), accept = me.editor.accept;
  await me.key('ArrowRight', { shiftKey: true });
  await me.key('ArrowLeft', { shiftKey: true });
  await me.all();
  /** @type {string[]} */ const told = [];
  me.editor.addEventListener('bp-agility:error', (/** @type {any} */ { detail }) => told.push(detail.message));
  for (const [, why] of WORDLESS) {
    me.editor.focusBlock('h1');
    me.editor.accept = async () => { throw why; };
    await step(me);
    await later();
    deepEqual([me.bar(), told.splice(0)], [[said + NO_WORDS], [NO_WORDS]]);
  }
  for (const why of ['No room', new Error('No room'), { message: 'No room' }]) {
    me.editor.focusBlock('h1');
    me.editor.accept = async () => { throw why; };
    await step(me);
    await later();
    deepEqual(me.bar(), [said + 'No room']);
  }
  me.editor.accept = accept;
});

test('the words that stand beside an object are kept, and both contracts say the same', () => {
  for (const core of [false, true]) {
    for (const [what, why] of WORDLESS) equal(errorDetail(why, 'rejected', core).message, NO_WORDS, what);
    for (const why of [['No room', {}], [{}, 'No room'], [{}, {}, 'No room', {}]]) {
      equal(errorDetail(why, 'rejected', core).message, 'No room');
    }
    equal(errorDetail(new Error('No room: [object Object]'), 'rejected', core).message, 'No room');
    // An answer that no app gave, as from a server on the way there.
    equal(errorDetail({ status: 502, ok: false }, 'rejected', core).message, NO_WORDS);
    equal(errorDetail(' No [room] ', 'rejected', core).message, ' No [room] ');
  }
});

const PLACED = [['h1', 'Draft'], ['p1', 'Another paragraph']]
  .map(([id, text]) => ({ id, type: 'paragraph', text }));
/** One block is lifted, moved and dropped, or both are. @param {App} me @param {boolean} both */
async function drops(me, both) {
  if (both) {
    const { section } = me.editor;
    section.layout.frames.wide.places.p1 = { area: [2, 5, 3, 21] };
    me.editor.section = section;
    me.editor.select(['h1', 'p1']);
    me.canvas.querySelector('[data-block-id=h1]').focus();
  }
  await me.key(' ');
  await me.key('ArrowRight');
  await later(70);
  await me.key(' ');
}
for (const [both, who, no] of /** @type {const} */ ([[false, NAME, NAME], [true, '2 blocks', 'selected blocks']])) {
  test(`${who}, lifted: an app that says no to the drop at once never hears it called dropped`, async (t) => {
    const me = await app(t, PLACED), was = me.area();
    me.editor.accept = () => { throw new Error('No room'); };
    await drops(me, both);
    const said = `Could not move ${no}. No room`;
    deepEqual([me.bar(), await me.heard(), me.area()], [[said], [said], was]);
    // And nothing of it comes up with the next step.
    me.editor.accept = () => ({ rev: '9' });
    await me.key('ArrowLeft', { shiftKey: true });
    doesNotMatch([...me.bar(), ...await me.heard()].join(' '), /Dropped/);
  });

  test(`${who}, lifted: a yes at once is told of at once, and one that takes its time when it comes`, async (t) => {
    const me = await app(t, PLACED), slowly = me.editor.accept, was = me.area();
    await drops(me, both);
    equal(me.waiting(), 1);
    doesNotMatch([...me.bar(), ...await me.heard()].join(' '), /Dropped/, 'the app has yet to answer');
    await me.answer();
    await later();
    ok(me.area() !== was);
    const dropped = me.bar();
    ok(dropped.length === 1 && dropped[0].startsWith(`Dropped ${who}`));
    ok((await me.heard()).includes(dropped[0]));
    await later(2100);
    deepEqual(await me.heard(), [], 'it isn’t read out again');
    /** @type {string[][]} */ const seen = [];
    me.editor.addEventListener('bp-agility:ops', () => seen.push(me.bar()));
    me.editor.accept = () => ({ rev: '9' });
    await drops(me, false);
    equal(seen.length, 1);
    ok(seen[0][0].startsWith('Dropped '), 'it is said when the app hears of the step');
    deepEqual(await me.heard(), seen[0]);
    me.editor.accept = slowly;
  });
}

const ONE = [{ id: 'h1', type: 'paragraph', text: 'Draft' }];
/** @type {[string, any[] | undefined, (me: App) => unknown, string][]} */ const KEPT = [
  ['the only block', ONE, () => {}, ONLY_BLOCK],
  ['a block that is filled from a field', [{ ...ONE[0], binding: { field: 'intro' } }, PLACED[1]], () => {},
    BOUND_BLOCK],
  ['two blocks', undefined, (me) => me.editor.select(['h1', 'p1']),
    'Delete works on one block at a time. Select one block to delete it.'],
  ['a block on a locked page', undefined, (me) => { me.editor.readOnly = true; }, 'The editor is read-only.'],
  ['a block while the app has yet to answer', undefined, (me) => me.key('ArrowLeft', { shiftKey: true }),
    'Wait for the save to finish before deleting this block.'],
  ['a lifted block', undefined, (me) => me.key(' '), 'Finish moving this block before deleting it.']];
for (const [what, blocks, first, why] of KEPT) test(`Delete on ${what}: why not is seen, and read once`, async (t) => {
  const me = await app(t, blocks), root = view.document.documentElement;
  t.after(() => { delete root.dataset.sheet; });
  await first(me);
  await later(70);
  await later(2100);
  const before = me.bar(), { length } = me.editor.section.blocks;
  // Agility's own page is as it was.
  root.dataset.sheet = '';
  await me.key('Delete');
  deepEqual([me.bar(), await me.heard()], [before, [why]]);
  delete root.dataset.sheet;
  await me.key('Delete');
  deepEqual([me.bar(), await me.heard(), me.editor.section.blocks.length], [[why], [why], length]);
  await me.all();
});

test('Delete refused while an app decides: that hidden words were replaced is said all the same', async (t) => {
  const run = { type: 'text', value: 'Draft', marks: [{ type: 'strong' }] };
  const me = await app(t, [{ ...ONE[0], content: [run] }, PLACED[1]]), why = KEPT[4][3];
  await me.key('Enter');
  await me.type('!');
  await me.key('Escape');
  equal(me.waiting(), 1);
  me.editor.focusBlock('p1');
  await later(2100); // how a text ends has been read out
  for (let press = 0; press < 2; press++) {
    await me.key('Delete');
    deepEqual([me.bar(), await me.heard()], [[why], [why]]);
  }
  await me.answer();
  await later(70);
  deepEqual(me.bar(), [REPLACED]);
  ok((await me.heard()).includes(REPLACED), 'and it is read out');
});

test('Delete refused: words that still wait for a place stay in the bar, and why not is read out', async (t) => {
  const me = await app(t), [waits, how] = notWritten('Draft', NOT_YET);
  await me.key('ArrowLeft', { shiftKey: true });
  sayWords(me.canvas, waits, how);
  await later(70);
  await me.key('Delete');
  deepEqual([me.bar(), (await me.heard())[0]], [[waits], KEPT[4][3]]);
  sayWords(me.canvas, '');
  deepEqual(me.bar(), [], 'they go when that is over');
  await me.key('Delete');
  deepEqual(me.bar(), [KEPT[4][3]]);
  await me.all();
});
