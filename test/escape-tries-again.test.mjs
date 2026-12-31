// A paragraph is open in "Edit paragraph" and in the panel's Text field, and the editor refused the words of both. When
// it takes steps again, Escape in the form tries once more. The words that were changed last stand in the page, and the
// older are never put over them. If the editor still refuses both, they stay where they are, and the bar says why.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mountBindingPanel } from '../src/chrome/binding-mount.js';
import { mountBlockInspector } from '../src/chrome/block-inspector-row.js';
import { REPLACED } from '../src/chrome/form-said.js';
import { shortOf } from '../src/chrome/said-fit.js';
import { paragraphRuns } from '../src/model/paragraph-runs.js';
import { own, quiet, view } from '../test-support/held-saves.mjs';

const doc = view.document, FORM = '[aria-label="Edit paragraph"][role=group]';
const REFUSED = /isn’t applied: The editor refused the change\./;
const START = { id: 'p1', type: 'paragraph', text: 'The lamp stands here.' };
const later = () => new Promise((done) => { setTimeout(done, 20); });

/** @param {import('node:test').TestContext} t */
async function page(t) {
  const blocks = [{ id: 'h1', type: 'heading', level: 1, heading: 'Lamp notes' }, START,
    { id: 'h2', type: 'heading', level: 2, heading: 'Second' }];
  const section = { type: 'section', id: 's1', blocks, layout: { mode: 'place', article: true,
    compactOrder: 'article', grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [], frames: { wide: {
      cols: 24, ref: true, places: Object.fromEntries(blocks.map(({ id }, i) => [id,
        { area: [i * 2 + 1, 5, i * 2 + 3, 21] }])) } } } };
  const me = await own(t, [{ id: 'block-inspector', mount: mountBlockInspector }, { id: 'binding', mount: bind }],
  /** @type {any} */ ({ section })), { editor } = me, { apply } = editor;
  const area = () => /** @type {any} */ (doc.querySelector(`${FORM} textarea`));
  const field = () => /** @type {any} */ (doc.querySelector(
    '[data-slot=agility-block-inspector] [data-block-type]:not([hidden]) textarea[name=text]'));
  const write = async (/** @type {any} */ box, /** @type {string} */ value) => {
    box.focus();
    await quiet();
    box.value = value;
    box.dispatchEvent(new view.Event('input', { bubbles: true }));
    await quiet();
  };
  const it = { ...me, area, field, tried: 0,
    block: () => editor.section.blocks.find((/** @type {any} */ each) => each.id === 'p1'),
    inForm: (words = 'In the form') => write(area(), words),
    inField: (words = 'In the field') => write(field(), words),
    /** The editor says no to each step, until `takes`. */
    refuses() { editor.apply = () => { it.tried++; return false; }; },
    takes() {
      editor.apply = (/** @type {any[]} */ ...step) => { it.tried++; return apply.apply(editor, step); };
      it.tried = 0;
    },
    async choose(/** @type {string} */ id) { editor.focusBlock(id); await quiet(); },
    /** Out of the field, if that is where the author is, and Escape in the form. */
    async escape() {
      area().focus();
      await later();
      it.tried = 0;
      await me.key('Escape');
      await later();
    },
    async back(/** @type {'undo' | 'redo'} */ side = 'undo') { me[side](); await quiet(); await later(); },
    shown: () => [...editor.querySelectorAll('[data-slot=agility-said-line] > div')]
      .filter((each) => !each.closest('[hidden]')).map((each) => each.textContent.trim()).filter(Boolean).join(' | '),
    note: () => area().closest(FORM).querySelector('[role=status]').textContent,
    plain(/** @type {string} */ words) {
      assert.deepEqual([it.block().text, 'content' in it.block()], [words, false], JSON.stringify(it.block()));
    },
    formed(/** @type {string} */ words) {
      const runs = /** @type {any[]} */ (paragraphRuns(it.block().content) ?? []);
      assert.deepEqual([runs.map(({ text }) => text).join(''), 'text' in it.block()], [words, false],
        JSON.stringify(it.block()));
    },
    /** Both have their words, and the page is as it was. */
    kept(form = 'In the form', inField = 'In the field', block = /** @type {any} */ (START)) {
      assert.deepEqual([area()?.value, field()?.value, it.block()], [form, inField, block]);
    } };
  await it.choose('p1');
  /** @type {any} */ (doc.querySelector('ui-button[aria-label="Edit paragraph"] [data-slot=button]')).click();
  await quiet();
  assert.ok(area(), 'the form is open');
  return it;
}
/** @param {any} panel */
function bind({ editor, details, setFields, onBusy }) {
  const binding = mountBindingPanel(editor, details, { onFields: setFields });
  onBusy((/** @type {boolean} */ busy) => busy ? binding.sync() : binding.setFields(editor.fields ?? []));
  return binding.load;
}

/** The form was written first, then the field, and both were refused. @param {import('node:test').TestContext} t */
async function refused(t) {
  const me = await page(t);
  me.refuses();
  await me.inForm();
  await me.inField();
  me.area().focus();
  await later();
  me.kept();
  assert.match(me.shown(), REFUSED);
  return me;
}

test('refused, then taken, the field written last: its words stand, and the form’s are one Undo away', async (t) => {
  const me = await refused(t);
  me.takes();
  await me.escape();
  me.plain('In the field');
  assert.ok(!me.area(), 'the form is closed');
  assert.ok(me.shown().includes(shortOf(REPLACED)), me.shown());
  assert.doesNotMatch(me.shown(), /isn’t applied/);
  assert.equal(doc.activeElement?.getAttribute('data-block-id'), 'p1', 'the focus is on the block');
  // Nothing goes in twice, whatever the author does then.
  for (const id of ['h2', 'p1', 'h2']) await me.choose(id);
  assert.equal(me.tried, 2, 'one step for each of the two');
  await me.back();
  me.formed('In the form');
  await me.back();
  assert.deepEqual(me.block(), START);
  await me.back('redo');
  await me.back('redo');
  me.plain('In the field');
  await me.settle();
  assert.deepEqual(me.stored().blocks[1], me.block(), 'and that is what is saved');
});

test('refused, then taken, the form written last: its words stand, in one step', async (t) => {
  const me = await page(t);
  me.refuses();
  await me.inField();
  await me.inForm();
  await me.escape();
  me.kept();
  assert.match(me.note(), /refused the change/);
  me.takes();
  await me.escape();
  me.formed('In the form');
  assert.ok(!me.area());
  assert.match(me.shown(), /In the field/, 'the bar names the older words');
  for (const id of ['h2', 'p1', 'h2']) await me.choose(id);
  me.formed('In the form');
  assert.equal(me.tried, 1);
  await me.back();
  assert.deepEqual(me.block(), START);
  await me.settle();
});

test('form, field, and the form again: the last of the form’s words stand', async (t) => {
  const me = await refused(t);
  await me.inForm('In the form again');
  await me.escape();
  me.kept('In the form again');
  me.takes();
  await me.escape();
  me.formed('In the form again');
  await me.choose('h2');
  me.formed('In the form again');
  await me.settle();
});

test('refused twice: it was tried, the words stay in both, and the third time they go in', async (t) => {
  const me = await refused(t);
  await me.escape();
  assert.ok(me.tried > 0, 'Escape tries');
  me.kept();
  assert.match(me.shown(), REFUSED);
  assert.match(me.note(), /refused the change/);
  assert.ok(doc.activeElement === me.area(), 'the caret stays in the form');
  me.takes();
  await me.escape();
  me.plain('In the field');
  assert.ok(!me.area());
  await me.settle();
});

test('only the form is refused again: the field’s words go in, and the form’s don’t follow', async (t) => {
  const me = await refused(t), { editor } = me;
  me.takes();
  const { apply } = editor;
  editor.apply = (/** @type {any} */ op, /** @type {any[]} */ ...rest) =>
    !(op.op === 'paragraph-content' && op.set.content) && apply.call(editor, op, ...rest);
  await me.escape();
  me.plain('In the field');
  assert.equal(me.area()?.value, 'In the form');
  assert.match(me.shown(), /isn’t applied/);
  editor.apply = apply;
  await me.escape();
  me.plain('In the field');
  assert.equal(me.area()?.value, 'In the form', 'only the author puts the older over the newer');
  await me.settle();
});

for (const last of ['field', 'form']) {
  test(`somebody else changed the paragraph in between, the ${last} written last`, async (t) => {
    const me = await refused(t), theirs = { ...START, text: 'Theirs' };
    if (last === 'form') await me.inForm('In the form again');
    me.takes();
    me.editor.apply({ op: 'patch-block', id: 'p1', set: { text: 'Theirs' } }, 'Theirs');
    await quiet();
    await me.escape();
    if (last === 'field') {
      me.kept('In the form', 'In the field', theirs);
      assert.equal(me.tried, 0);
      assert.match(me.shown(), /isn’t applied: The paragraph has changed/);
    } else {
      me.formed('In the form again');
      assert.match(me.shown(), /replaced a change/);
      await me.back();
      assert.deepEqual(me.block(), theirs);
    }
    await me.settle();
  });
}

test('the paragraph is deleted in between: the bar names the words of both', async (t) => {
  const me = await refused(t);
  me.takes();
  me.editor.apply({ op: 'remove-block', id: 'p1' }, 'Deleted');
  await quiet();
  await later();
  assert.equal(me.block(), undefined);
  assert.ok(!me.area());
  assert.match(me.shown(), /In the form.*In the field/);
  await me.settle();
});

test('a locked page: nothing is tried and the bar says that; unlocked, the words go in', async (t) => {
  const me = await refused(t);
  me.takes();
  me.editor.toggleAttribute('readonly', true);
  await quiet();
  await me.escape();
  me.kept();
  assert.equal(me.tried, 0);
  assert.match(me.shown(), /isn’t applied: This page can’t be edited now/);
  me.editor.toggleAttribute('readonly', false);
  await quiet();
  await me.escape();
  me.plain('In the field');
  assert.ok(!me.area());
  await me.settle();
});

test('the field is emptied after the refusal: the form’s older words wait, and the bar says why', async (t) => {
  const me = await refused(t);
  me.takes();
  await me.inField('');
  await me.escape();
  me.kept('In the form', '');
  assert.match(me.shown(), /isn’t applied: Text cannot be empty/);
  await me.settle();
});

// The field counts a space or a line break first or last as no change.
for (const typed of [START.text, ` ${START.text}`, `${START.text} `, `${START.text}\n`]) {
  test(`the field is typed back, ${JSON.stringify(typed)}: the form’s are the only words, and go in`, async (t) => {
    const me = await refused(t);
    await me.inField(typed);
    me.takes();
    await me.escape();
    me.formed('In the form');
    assert.ok(!me.area());
    await me.back();
    assert.deepEqual(me.block(), START);
    await me.settle();
  });
}

for (const ids of [['h2'], ['p1', 'h2']]) {
  test(`${ids.join(' and ')} chosen when Escape is pressed: the words of both go in all the same`, async (t) => {
    const me = await refused(t);
    me.editor.select(ids);
    await quiet();
    me.takes();
    await me.escape();
    me.plain('In the field');
    assert.ok(!me.area());
    await me.back();
    me.formed('In the form');
    await me.settle();
  });
}

test('an app that answers later: Escape again meanwhile doesn’t send the older words', async (t) => {
  const me = await refused(t), /** @type {any[]} */ asked = [], /** @type {(() => void)[]} */ answers = [];
  me.takes();
  me.editor.accept = (/** @type {any} */ ops) => new Promise((done) => {
    asked.push(ops);
    answers.push(() => done({ rev: '9' }));
  });
  for (let i = 0; i < 3; i++) await me.escape();
  while (answers.length) { answers.shift()(); await later(); }
  await me.escape();
  me.plain('In the field');
  assert.equal(asked.length, 1);
  assert.match(JSON.stringify(asked), /In the field/);
  assert.equal(me.area()?.value, 'In the form');
  me.editor.accept = undefined;
  await me.settle();
});
