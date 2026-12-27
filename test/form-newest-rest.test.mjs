// "Edit paragraph" and the panel's Text field hold words for the same paragraph, and the field was changed last. After
// the host has locked the page for a while, the form's older words never go in alone, over the newer. When the
// paragraph is deleted, Undo of that brings the words back in both, and which are the newer is still known. No other
// step opens a form that went with its paragraph.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mountBindingPanel } from '../src/chrome/binding-mount.js';
import { mountBlockInspector } from '../src/chrome/block-inspector-row.js';
import { paragraphRuns } from '../src/model/paragraph-runs.js';
import { own, quiet, view } from '../test-support/held-saves.mjs';

const doc = view.document, FORM = '[aria-label="Edit paragraph"][role=group]';
const later = (ms = 20) => new Promise((done) => { setTimeout(done, ms); });
const PANELS = [{ id: 'block-inspector', mount: mountBlockInspector },
  { id: 'binding', mount(/** @type {any} */ { editor, details, setFields, onBusy }) {
    const binding = mountBindingPanel(editor, details, { onFields: setFields });
    onBusy((/** @type {boolean} */ busy) => busy ? binding.sync() : binding.setFields(editor.fields ?? []));
    return binding.load;
  } }];
const START = { id: 'p1', type: 'paragraph', text: 'The lamp stands here.' };

/** @param {import('node:test').TestContext} t */
async function page(t) {
  /** @type {any} */ let live;
  Object.assign(view, { EventSource: class {
    constructor() { live = this; }
    close() {}
  } });
  t.after(() => { Reflect.deleteProperty(view, 'EventSource'); });
  const blocks = [{ id: 'h1', type: 'heading', level: 1, heading: 'Lamp notes' }, START,
    { id: 'h2', type: 'heading', level: 2, heading: 'Second' }];
  const section = { type: 'section', id: 's1', blocks, layout: { mode: 'place', article: true,
    compactOrder: 'article', grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [], frames: { wide: {
      cols: 24, ref: true, places: Object.fromEntries(blocks.map(({ id }, i) => [id,
        { area: [i * 2 + 1, 5, i * 2 + 3, 21] }])) } } } };
  const me = await own(t, PANELS, /** @type {any} */ ({ section, watch: true })), { editor } = me;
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
  const it = { ...me, area, field, write,
    block: () => editor.section.blocks.find((/** @type {any} */ each) => each.id === 'p1'),
    async choose(/** @type {string} */ id) { editor.focusBlock(id); await quiet(); await later(); },
    async press(/** @type {string} */ label) {
      /** @type {any} */ (doc.querySelector(`ui-button[aria-label="${label}"] [data-slot=button]`)).click();
      await quiet();
    },
    async open() {
      await it.choose('p1');
      await it.press('Edit paragraph');
      assert.ok(area(), 'the form is open');
    },
    /** Both have words, and the field's are the newer. */
    async both() {
      await it.open();
      await write(area(), 'In the form');
      await write(field(), 'In the field');
    },
    async lock(/** @type {boolean} */ on) { editor.readOnly = on; await quiet(); },
    /** Somebody else's step, which the page hears of. @param {any} patch @param {(blocks: any[]) => void} store */
    async theirs(patch, store) {
      /** @type {any} */ (doc.activeElement)?.blur();
      await me.settle();
      const prevRev = me.version();
      me.elsewhere(({ section: { blocks: stored } }) => store(stored));
      live.onmessage({ data: JSON.stringify({ prevRev, rev: me.version(), actor: 'agent', start: false, patch }) });
      await later();
    },
    async back(/** @type {'undo' | 'redo'} */ side = 'undo') { me[side](); await quiet(); await later(); },
    shown: () => [...editor.querySelectorAll('[data-slot=agility-said-line] > div')]
      .filter((each) => !each.closest('[hidden]')).map((each) => each.textContent.trim()).filter(Boolean).join(' | '),
    /** What the paragraph says, and whose it is: the field's are plain, the form's formatted. */
    has(/** @type {string} */ words, why = '') {
      const { text, content } = it.block() ?? {};
      const said = text ?? (/** @type {any[]} */ (paragraphRuns(content) ?? [])).map((each) => each.text).join('');
      assert.equal(said, words, why);
    } };
  return it;
}
/** @typedef {Awaited<ReturnType<typeof page>>} Me */

/** The field's words stand, the form's are one Undo away, and what was there first is one more.
 * @param {Me} me */
async function newestStand(me) {
  me.has('In the field');
  assert.ok(!me.area(), 'the form is closed');
  assert.match(me.shown(), /You replaced a change/);
  assert.doesNotMatch(me.shown(), /gone/);
  await me.back();
  me.has('In the form');
  await me.back();
  assert.deepEqual(me.block(), START);
  await me.back('redo');
  await me.back('redo');
  me.has('In the field');
  await me.settle();
  assert.deepEqual(me.stored().blocks[1], me.block(), 'and that is what is saved');
}

/** The page is locked while both have words, and the author chooses another block. Then it is let go. @param {Me} me */
async function afterLock(me) {
  await me.both();
  await me.lock(true);
  await me.choose('h2');
  assert.deepEqual(me.block(), START);
  assert.match(me.shown(), /isn’t applied: This page can’t be edited now/);
  await me.lock(false);
}

test('after a lock a third block is chosen: the form’s older words stay out, and the bar says why', async (t) => {
  const me = await page(t);
  await afterLock(me);
  await me.choose('h1');
  assert.deepEqual(me.block(), START, 'neither is in the page');
  assert.equal(me.area()?.value, 'In the form');
  assert.match(me.shown(), /isn’t applied: The newer words in the panel aren’t in the page yet/);
  assert.ok(me.warns(), 'leaving asks');
  await me.choose('p1');
  assert.equal(me.field().value, 'In the field');
  await me.choose('h2');
  await newestStand(me);
});

test('a late lock notice leaves the paragraph’s refusal in the bar', async (t) => {
  const me = await page(t);
  await me.both();
  t.mock.timers.enable({ apis: ['setTimeout'] });
  try {
    await me.lock(true);
    me.editor.focusBlock('h2');
    await quiet();
    const refused = me.shown();
    assert.match(refused, /The lamp stands here.*isn’t applied: This page can’t be edited now/);
    t.mock.timers.tick(1000);
    await quiet();
    assert.equal(me.shown(), refused);
    assert.deepEqual(me.block(), START);
    assert.equal(me.waiting(), 0);
    await me.lock(false);
    await me.lock(true);
    t.mock.timers.tick(1000);
    await quiet();
    assert.equal(me.shown(), 'This page can’t be edited now. The words are still here.', 'a new lock speaks');
  } finally { t.mock.timers.reset(); }
  await me.lock(false);
  await me.choose('p1');
  assert.equal(me.area()?.value, 'In the form');
  assert.equal(me.field().value, 'In the field');
  await me.choose('h2');
  await newestStand(me);
});

test('writing past a paragraph refusal while locked still shows the lock', async (t) => {
  const me = await page(t);
  await me.both();
  t.mock.timers.enable({ apis: ['setTimeout'] });
  try {
    await me.lock(true);
    me.editor.focusBlock('h2');
    await quiet();
    assert.match(me.shown(), /isn’t applied: This page can’t be edited now/);
    t.mock.timers.tick(1000);
    await me.write(me.area(), 'More words');
    assert.equal(me.shown(), 'This page can’t be edited now. The words are still here.');
    assert.deepEqual(me.block(), START);
  } finally { t.mock.timers.reset(); }
});

test('locked twice in a row: the form’s older words stay out until the field’s can follow', async (t) => {
  const me = await page(t);
  await afterLock(me);
  await me.choose('h1');
  await me.lock(true);
  await me.choose('h2');
  await me.lock(false);
  await me.choose('h1');
  assert.deepEqual(me.block(), START);
  assert.equal(me.area()?.value, 'In the form');
  await me.choose('p1');
  assert.equal(me.field().value, 'In the field');
  await me.choose('h2');
  await newestStand(me);
});

test('somebody else changes the paragraph during the lock: the form’s older words don’t go in alone', async (t) => {
  const me = await page(t);
  await me.both();
  await me.lock(true);
  await me.choose('h2');
  await me.theirs({ op: 'patch-block', id: 'p1', set: { text: 'Theirs' } }, ([, p1]) => { p1.text = 'Theirs'; });
  assert.deepEqual(me.block(), START, 'a locked page takes no step');
  await me.lock(false);
  await me.choose('h1');
  assert.deepEqual(me.block(), START);
  assert.equal(me.area()?.value, 'In the form');
  await me.choose('p1');
  await me.choose('h2');
  me.has('In the field');
  await me.settle();
  assert.match(me.shown(), /This page changed somewhere else/);
  assert.equal(me.stored().blocks[1].text, 'Theirs', 'and theirs is still stored');
  await me.back();
  me.has('In the form');
});

/** @type {[string, (me: Me) => Promise<unknown>][]} */ const APPLIES = [
  ['Ctrl+Enter', (me) => me.key('Enter', { ctrlKey: true })],
  ['Apply paragraph', (me) => me.press('Apply paragraph')]];
for (const [how, end] of /** @type {typeof APPLIES} */ ([['Escape', (me) => me.key('Escape')], ...APPLIES])) {
  test(`after a lock, back in the form, and ${how}: the field’s newer words stand`, async (t) => {
    const me = await page(t);
    await afterLock(me);
    me.area().focus();
    await quiet();
    await end(me);
    await later();
    await newestStand(me);
  });
}

for (const [how, end] of APPLIES) {
  test(`the editor refused both, and ${how} in the form later: the field’s newer words stand`, async (t) => {
    const me = await page(t), { editor } = me, { apply } = editor;
    await me.both();
    editor.apply = () => false;
    await me.choose('h2');
    assert.deepEqual(me.block(), START);
    editor.apply = apply;
    me.area().focus();
    await quiet();
    await end(me);
    await later();
    await newestStand(me);
  });
}

test('after a lock, Undo with another block chosen: the form’s older words don’t go in alone', async (t) => {
  const me = await page(t);
  await afterLock(me);
  await me.back();
  assert.deepEqual(me.block(), START);
  assert.equal(me.area()?.value, 'In the form');
  assert.match(me.shown(), /The newer words in the panel aren’t in the page yet/);
  // The author is in the form now, so its paragraph is chosen, and Undo finishes both.
  await me.choose('p1');
  await me.back();
  me.has('In the form');
  await me.back();
  assert.deepEqual(me.block(), START);
  await me.settle();
});

test('the app deletes the paragraph, and Undo brings it back: the form and the field have their words', async (t) => {
  const me = await page(t);
  await me.both();
  assert.ok(me.editor.apply({ op: 'remove-block', id: 'p1' }, 'Deleted'));
  await later();
  assert.ok(!me.area());
  assert.match(me.shown(), /gone: In the form\./);
  assert.match(me.shown(), /gone: In the field/);
  await me.back();
  assert.deepEqual(me.block(), START);
  assert.equal(me.area()?.value, 'In the form');
  await me.choose('p1');
  assert.equal(me.field().value, 'In the field');
  assert.doesNotMatch(me.shown(), /gone/);
  await me.choose('h2');
  await newestStand(me);
});

/** Only the form has words, and the app deletes the paragraph. @param {Me} me */
async function formGone(me) {
  await me.open();
  await me.write(me.area(), 'In the form');
  assert.ok(me.editor.apply({ op: 'remove-block', id: 'p1' }, 'Deleted'));
  await later();
  assert.match(me.shown(), /gone: In the form\./);
}

test('deleted with words only in the form: Undo opens it again, and another block chosen puts them in', async (t) => {
  const me = await page(t);
  await formGone(me);
  await me.back();
  assert.deepEqual(me.block(), START);
  assert.equal(me.area()?.value, 'In the form');
  assert.doesNotMatch(me.shown(), /gone/);
  assert.ok(me.warns(), 'leaving asks');
  await me.choose('h2');
  me.has('In the form');
  await me.back();
  assert.deepEqual(me.block(), START);
  await me.settle();
});

test('deleted, and the app puts in another paragraph with the same id: it gets none of the words', async (t) => {
  const me = await page(t);
  await formGone(me);
  assert.ok(me.editor.apply({ op: 'insert-after', afterId: 'h1', block: START }, 'Added'));
  await later();
  assert.deepEqual(me.block(), START);
  assert.ok(!me.area());
  assert.match(me.shown(), /gone: In the form\./, 'they are still named');
  await me.settle();
});

const edit = (/** @type {Me} */ { editor }, /** @type {string} */ id, /** @type {object} */ set) =>
  assert.ok(editor.apply({ op: 'patch-block', id, set }, 'Edited'));

const AGAIN = { op: 'insert-after', afterId: 'h1', block: START };
/** @type {[string, (me: Me) => unknown][]} */ const PUTS = [
  ['the app', (me) => assert.ok(me.editor.apply(AGAIN, 'Added'))],
  ['somebody else', (me) => me.theirs(AGAIN, (blocks) => { blocks.splice(1, 0, START); })]];
for (const [who, put] of PUTS) {
  test(`deleted, and ${who} puts it in again: Undo and Redo of something else don’t open the form`, async (t) => {
    const me = await page(t);
    await formGone(me);
    await put(me);
    await later();
    assert.deepEqual(me.block(), START);
    edit(me, 'h2', { heading: 'Other' });
    await later();
    for (const [side, heading] of /** @type {const} */ ([['undo', 'Second'], ['redo', 'Other']])) {
      await me.back(side);
      assert.equal(me.editor.section.blocks[2].heading, heading);
      assert.ok(!me.area(), side);
      assert.match(me.shown(), /gone: In the form\./, side);
      await me.choose('h1');
      assert.deepEqual(me.block(), START, side);
    }
    await me.settle();
  });
}

test('deleted, put in again, and written anew: Undo of the new words doesn’t open the old form', async (t) => {
  const me = await page(t);
  await formGone(me);
  assert.ok(me.editor.apply(AGAIN, 'Added'));
  await later();
  await me.open();
  await me.write(me.area(), 'Better words');
  await me.press('Apply paragraph');
  me.has('Better words');
  await me.back();
  assert.deepEqual(me.block(), START);
  assert.ok(!me.area());
  await me.choose('h2');
  assert.deepEqual(me.block(), START);
  await me.back('redo');
  me.has('Better words', 'Redo still has them');
  // Undo of all of it: the paragraph the app put in, and then the deletion itself.
  for (let i = 0; i < 3; i++) await me.back();
  assert.deepEqual(me.block(), START);
  assert.ok(!me.area(), 'it isn’t kept to open later');
  await me.settle();
});

test('deleted, and something else done after it: only the Undo of the deletion opens the form', async (t) => {
  const me = await page(t);
  await formGone(me);
  edit(me, 'h2', { heading: 'Other' });
  assert.ok(me.editor.apply({ op: 'insert-after', afterId: 'h1', block: { ...START, text: 'New here' } }, 'Added'));
  await later();
  for (const words of ['nothing', 'nothing', START.text]) {
    assert.ok(!me.area());
    await me.back();
    if (words === 'nothing') assert.ok(!me.block());
  }
  assert.deepEqual(me.block(), START);
  assert.equal(me.area()?.value, 'In the form');
  assert.doesNotMatch(me.shown(), /gone/);
  // Redo finishes the form first. That is a new step, so the paragraph isn't deleted again.
  await me.back('redo');
  me.has('In the form');
  assert.ok(!me.area());
  await me.settle();
});
