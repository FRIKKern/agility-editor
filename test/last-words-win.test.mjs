// The same paragraph is open in "Edit paragraph" and in the panel's Text field. The words that were changed last stand
// in the page, whatever ends the writing, and stand in one place in the block. The other words are one Undo away, and
// the bar says so. A form that can't go in keeps its words, and never puts them over newer ones by itself.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mountBindingPanel } from '../src/chrome/binding-mount.js';
import { mountBlockInspector } from '../src/chrome/block-inspector-row.js';
import { REPLACED } from '../src/chrome/form-said.js';
import { shortOf } from '../src/chrome/said-fit.js';
import { paragraphRuns } from '../src/model/paragraph-runs.js';
import { mouse } from '../test-support/drawn-page.mjs';
import { own, quiet, view } from '../test-support/held-saves.mjs';

const doc = view.document, FORM = '[aria-label="Edit paragraph"][role=group]', HREF = 'https://example.org/lamp';
const SAID = shortOf(REPLACED), later = (ms = 20) => new Promise((done) => { setTimeout(done, ms); });
const PANELS = [{ id: 'block-inspector', mount: mountBlockInspector },
  { id: 'binding', mount(/** @type {any} */ { editor, details, setFields, onBusy }) {
    const binding = mountBindingPanel(editor, details, { onFields: setFields });
    onBusy((/** @type {boolean} */ busy) => busy ? binding.sync() : binding.setFields(editor.fields ?? []));
    return binding.load;
  } }];

/** @param {import('node:test').TestContext} t @param {any} [start] the paragraph */
async function page(t, start = { id: 'p1', type: 'paragraph', text: 'The lamp stands here.' }) {
  const blocks = [{ id: 'h1', type: 'heading', level: 1, heading: 'Lamp notes' }, start,
    { id: 'h2', type: 'heading', level: 2, heading: 'Second' }];
  const section = { type: 'section', id: 's1', blocks, layout: { mode: 'place', article: true,
    compactOrder: 'article', grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [], frames: { wide: {
      cols: 24, ref: true, places: Object.fromEntries(blocks.map(({ id }, i) => [id,
        { area: [i * 2 + 1, 5, i * 2 + 3, 21] }])) } } } };
  const me = await own(t, PANELS, /** @type {any} */ ({ section })), { editor } = me;
  const canvas = editor.querySelector('[data-slot=agility-canvas]');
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
  const press = async (/** @type {string} */ label) => {
    /** @type {any} */ (doc.querySelector(`ui-button[aria-label="${label}"] [data-slot=button]`)).click();
    await quiet();
  };
  const it = { ...me, canvas, area, field, press, start: structuredClone(start),
    block: () => editor.section.blocks.find((/** @type {any} */ each) => each.id === 'p1'),
    async choose(/** @type {string} */ id) { editor.focusBlock(id); await quiet(); },
    async open() { await it.choose('p1'); await press('Edit paragraph'); assert.ok(area(), 'the form is open'); },
    inForm: (words = 'In the form') => write(area(), words),
    inField: (words = 'In the field') => write(field(), words),
    /** The first two letters in the form become a link. */
    async link() {
      const box = area(), address = /** @type {any} */ (doc.querySelector(`${FORM} input[type=url]`));
      box.setSelectionRange(0, 2);
      await write(address, HREF);
      await press('Apply link');
    },
    async pressOn(/** @type {string} */ id) {
      canvas.dispatchEvent(new view.Event('pointerdown', { bubbles: true }));
      /** @type {any} */ (doc.activeElement)?.blur();
      await it.choose(id);
      canvas.dispatchEvent(new view.Event('pointerup', { bubbles: true }));
      await later();
    },
    async back(/** @type {'undo' | 'redo'} */ side = 'undo') { me[side](); await quiet(); await later(); },
    shown: () => [...editor.querySelectorAll('[data-slot=agility-said-line] > div')]
      .filter((each) => !each.closest('[hidden]')).map((each) => each.textContent.trim()).filter(Boolean).join(' | '),
    /** Plain words, in one place and no other. */
    plain(/** @type {string} */ words, why = '') {
      const now = it.block();
      assert.deepEqual([now.text, 'content' in now], [words, false], `${why} ${JSON.stringify(now)}`);
    },
    /** The form's words, in one place and no other. */
    formed(/** @type {string} */ words, linked = false) {
      const now = it.block(), runs = /** @type {any[]} */ (paragraphRuns(now.content) ?? []);
      assert.deepEqual([runs.map(({ text }) => text).join(''), 'text' in now, runs.some(({ href }) => href === HREF)],
        [words, false, linked], JSON.stringify(now));
    } };
  return it;
}
/** @typedef {Awaited<ReturnType<typeof page>>} Me */

const enter = async (/** @type {Me} */ me) => { await me.key('Enter', { ctrlKey: true }); };
/** What the author does when they have written. @type {Record<string, (me: Me) => Promise<unknown>>} */
const ENDS = {
  'a press on another block': (me) => me.pressOn('h2'),
  'another block chosen, without a press': (me) => me.choose('h2'),
  'Tab out of the field, then another block': async (me) => { me.box().blur(); await quiet(); await me.choose('h2'); },
  'Tab out of the field, then a press': async (me) => { me.box().blur(); await quiet(); await me.pressOn('h2'); },
  'back in the form, then Ctrl+Enter': async (me) => { me.area().focus(); await quiet(); await enter(me); },
  'back in the form, then Apply paragraph': async (me) => {
    me.area().focus();
    await quiet();
    await me.press('Apply paragraph');
  },
  'back in the form, then a press': async (me) => { me.area().focus(); await quiet(); await me.pressOn('h2'); },
  'back in the form, then another block': async (me) => { me.area().focus(); await quiet(); await me.choose('h2'); },
  'Ctrl+Enter in the field, then another block': async (me) => { await enter(me); await me.choose('h2'); },
  'Escape in the field, then another block': async (me) => { await me.key('Escape'); await me.choose('h2'); },
  'back in the form, then Escape': async (me) => { me.area().focus(); await quiet(); await me.key('Escape'); },
};

for (const [how, end] of Object.entries(ENDS)) {
  test(`form, then field, ended by ${how}: the field’s words stand`, async (t) => {
    const me = await page(t);
    await me.open();
    await me.inForm();
    await me.link();
    await me.inField();
    await end(me);
    await later();
    me.plain('In the field', how);
    assert.ok(!me.area(), 'the form is closed');
    assert.ok(me.shown().includes(SAID), me.shown());
    await me.back();
    me.formed('In the form', true);
    await me.back();
    assert.deepEqual(me.block(), me.start, 'and then what was there first');
    await me.back('redo');
    me.formed('In the form', true);
    await me.back('redo');
    me.plain('In the field');
    await me.settle();
    assert.deepEqual(me.stored().blocks[1], me.block(), 'and that is what is saved');
  });
}

for (const [how, end] of Object.entries(ENDS).slice(0, 2)) {
  test(`field, then form, ended by ${how}: the form’s words stand`, async (t) => {
    const me = await page(t);
    await me.open();
    await me.inField();
    me.area().focus();
    await quiet();
    // Nothing is replaced out of sight: the author writes over the words they see.
    assert.equal(me.area().value, 'In the field');
    await me.inForm();
    await end(me);
    await later();
    me.formed('In the form');
    assert.ok(!me.area());
    await me.back();
    me.plain('In the field');
    await me.back();
    assert.deepEqual(me.block(), me.start);
    await me.settle();
  });

  test(`form, field, and the form again, ended by ${how}: what was changed last stands`, async (t) => {
    const me = await page(t);
    await me.open();
    await me.inForm();
    await me.inField();
    me.area().focus();
    await quiet();
    assert.equal(me.area().value, 'In the field', 'the form goes on from the newest words');
    await me.inForm('In the field, and the form');
    await end(me);
    await later();
    me.formed('In the field, and the form');
    await me.back();
    me.plain('In the field');
    await me.back();
    me.formed('In the form');
    await me.back();
    assert.deepEqual(me.block(), me.start);
    await me.settle();
  });

  test(`a field typed back to what it was has no words, ended by ${how}: the form’s stand`, async (t) => {
    const me = await page(t);
    await me.open();
    await me.inForm();
    await me.inField();
    await me.inField(me.start.text);
    await end(me);
    await later();
    me.formed('In the form');
    await me.back();
    assert.deepEqual(me.block(), me.start);
    await me.settle();
  });
}

test('a link made in the form is a change of its own: it goes on the newest words', async (t) => {
  const me = await page(t);
  await me.open();
  await me.inForm();
  await me.inField();
  me.area().focus();
  await quiet();
  await me.link();
  await me.choose('h2');
  me.formed('In the field', true);
  await me.back();
  me.plain('In the field');
  await me.settle();
});

/** Presses a box in the form as a browser does: the caret is there from the way down, and the button comes up later.
 * @param {any} box @param {number} [at] the letter the caret comes before */
async function pressBox(box, at) {
  const { send } = mouse(view, quiet), place = { x: 1, y: 1 };
  send(box, 'pointerdown', place, { buttons: 1 });
  box.focus();
  if (at !== undefined) box.setSelectionRange(at, at);
  await later(30);
  send(box, 'pointerup', place);
  send(box, 'click', place);
  await later();
}

test('a press in the form’s text goes on in it, in the same place: letters and Delete are the text’s', async (t) => {
  const me = await page(t);
  await me.open();
  await me.inForm();
  await me.inField();
  await pressBox(me.area(), 7);
  assert.ok(doc.activeElement === me.area(), `the caret is in the form, not on ${doc.activeElement?.localName}`);
  assert.deepEqual([me.area().value, me.area().selectionStart, me.area().selectionEnd], ['In the field', 7, 7]);
  await me.type('old ');
  await me.key('Delete');
  assert.equal(me.area()?.value, 'In the old field');
  assert.equal(me.editor.section.blocks.map((/** @type {any} */ each) => each.id).join(), 'h1,p1,h2');
  await me.choose('h2');
  me.formed('In the old field');
  await me.back();
  me.plain('In the field');
  await me.back();
  me.formed('In the form');
  await me.settle();
});

for (const [where, at, words, place] of /** @type {const} */ ([
  ['last', 11, 'In the field', 12], ['in what both have', 7, 'In the field', 7], ['first', 0, 'Field', 0],
  ['before the end they share', 3, 'Now in the form', 7]])) {
  test(`the press in the form’s text is ${where}: the caret is there in the newer words too`, async (t) => {
    const me = await page(t);
    await me.open();
    await me.inForm();
    await me.inField(words);
    await pressBox(me.area(), at);
    assert.deepEqual([me.area().value, me.area().selectionStart, me.area().selectionEnd], [words, place, place]);
    await me.settle();
  });
}

test('a press in the form’s address goes on in it: Delete is the address’s', async (t) => {
  const me = await page(t);
  await me.open();
  await me.inForm();
  await me.inField();
  const address = /** @type {any} */ (doc.querySelector(`${FORM} input[type=url]`));
  await pressBox(address);
  assert.ok(doc.activeElement === address, `the caret is in the address, not on ${doc.activeElement?.localName}`);
  me.plain('In the field');
  await me.key('Delete');
  assert.ok(me.area(), 'the form is open');
  assert.equal(me.editor.section.blocks.map((/** @type {any} */ each) => each.id).join(), 'h1,p1,h2');
  await me.settle();
});

test('Undo with the form still open: its own words are in the page, and in the form', async (t) => {
  const me = await page(t);
  await me.open();
  await me.inForm();
  await me.inField();
  me.box().blur();
  await quiet();
  me.plain('In the field');
  assert.equal(me.area().value, 'In the field');
  await me.back();
  me.formed('In the form');
  await me.settle();
});

test('an old paragraph with its words as its label: one place, and all of it comes back', async (t) => {
  const me = await page(t, { id: 'p1', type: 'paragraph', text: '', label: 'Old words' });
  await me.open();
  await me.inForm();
  await me.inField();
  await me.choose('h2');
  me.plain('In the field');
  await me.back();
  me.formed('In the form');
  await me.back();
  assert.deepEqual(me.block(), me.start);
  await me.settle();
});

for (const [how, leave] of /** @type {[string, (me: Me) => Promise<unknown>][]} */ ([
  ['Escape', (me) => me.key('Escape')], ['Cancel', (me) => me.press('Cancel paragraph')]])) {
  test(`the form’s step was refused, and ${how} in it: the field’s newer words stay, and no words go in silence`,
    async (t) => {
      const me = await page(t), { editor } = me, { apply } = editor;
      await me.open();
      await me.inForm();
      await me.inField();
      let no = true;
      editor.apply = (/** @type {any} */ op, /** @type {any[]} */ ...rest) =>
        !(no && op.op === 'paragraph-content' && op.set.content) && apply.call(editor, op, ...rest);
      me.area().focus();
      await later();
      me.plain('In the field');
      no = false;
      me.area().focus();
      await leave(me);
      await later();
      me.plain('In the field');
      if (how === 'Escape') {
        assert.equal(me.area()?.value, 'In the form', 'the form keeps its own');
        assert.match(me.shown(), /isn’t applied/);
        await me.inForm('In the form again');
        await me.key('Escape');
        me.formed('In the form again');
      } else {
        assert.ok(!me.area());
        assert.match(me.shown(), /You pressed Cancel.* the form/);
      }
      await me.settle();
    });
}

test('Cancel after both went in: the page keeps the newest words, and the bar names the form’s as gone', async (t) => {
  const me = await page(t);
  await me.open();
  await me.inForm();
  await me.inField();
  me.area().focus();
  await quiet();
  await me.press('Cancel paragraph');
  me.plain('In the field');
  assert.ok(!me.area());
  assert.match(me.shown(), /You pressed Cancel.*: In the form\./);
  await me.settle();
});

test('Cancel after both went in, and more was written in the form: both are named', async (t) => {
  const me = await page(t);
  await me.open();
  await me.inForm();
  await me.inField();
  me.area().focus();
  await quiet();
  await me.inForm('In the field delta');
  await me.press('Cancel paragraph');
  me.plain('In the field');
  assert.match(me.shown(), /You pressed Cancel.*: In the form … delta\./);
  await me.settle();
});

for (const [how, end] of Object.entries(ENDS).slice(0, 2)) {
  test(`the form’s step is refused, ended by ${how}: the field’s words go in, and the form keeps its own`, async (t) => {
    const me = await page(t), { editor } = me, { apply } = editor;
    await me.open();
    await me.inForm();
    await me.inField();
    let no = true;
    editor.apply = (/** @type {any} */ op, /** @type {any[]} */ ...rest) =>
      !(no && op.op === 'paragraph-content' && op.set.content) && apply.call(editor, op, ...rest);
    await end(me);
    await later();
    me.plain('In the field');
    assert.equal(me.area()?.value, 'In the form', 'the form is open with its words');
    assert.match(me.shown(), /isn’t applied/);
    assert.ok(me.warns(), 'leaving asks');
    // It could go in now, but its words are the older ones: the author decides.
    no = false;
    await me.choose('h1');
    await me.choose('p1');
    await me.pressOn('h2');
    me.plain('In the field');
    assert.equal(me.area()?.value, 'In the form');
    assert.match(me.shown(), /isn’t applied/);
    await me.press('Apply paragraph');
    me.formed('In the form');
    assert.match(me.shown(), /replaced a change/);
    await me.back();
    me.plain('In the field');
    await me.settle();
  });

  test(`a form without words, ended by ${how}: the field’s words go in, and the bar says why the form didn’t`,
    async (t) => {
      const me = await page(t);
      await me.open();
      await me.inForm('');
      await me.inField();
      await end(me);
      await later();
      me.plain('In the field');
      assert.ok(me.area());
      assert.match(me.shown(), /isn’t applied: Enter paragraph text/);
      await me.settle();
    });
}

test('an address in the form that isn’t used yet: the words go in, the form stays with the address', async (t) => {
  const me = await page(t);
  await me.open();
  await me.inForm();
  const address = /** @type {any} */ (doc.querySelector(`${FORM} input[type=url]`));
  address.value = HREF;
  address.dispatchEvent(new view.Event('input', { bubbles: true }));
  await me.inField();
  await me.choose('h2');
  me.plain('In the field');
  assert.ok(me.area());
  assert.equal(address.value, HREF);
  assert.match(me.shown(), /Press Apply link/);
  await me.back();
  await me.settle();
});

for (const [how, end] of Object.entries(ENDS).slice(0, 2)) {
  test(`both steps are refused, ended by ${how}: both keep their words, and the form says what is true`, async (t) => {
    const me = await page(t), { editor } = me, { apply } = editor;
    await me.open();
    await me.inForm();
    await me.inField();
    editor.apply = () => false;
    await end(me);
    await later();
    assert.deepEqual(me.block(), me.start);
    assert.equal(me.area()?.value, 'In the form');
    const said = () => `${me.shown()} ${me.area().closest(FORM).querySelector('[role=status]').textContent}`;
    assert.match(said(), /isn’t applied: The editor refused the change\..* The editor refused the change\./);
    assert.doesNotMatch(said(), /has changed/, 'the paragraph is as it was');
    // The editor takes steps again. The older words don't go in alone, and in the block both go in, in their order.
    editor.apply = apply;
    await me.choose('h1');
    assert.deepEqual(me.block(), me.start);
    assert.doesNotMatch(said(), /has changed/);
    await me.choose('p1');
    assert.equal(me.field().value, 'In the field');
    await end(me);
    await later();
    me.plain('In the field');
    await me.back();
    me.formed('In the form');
    await me.settle();
  });
}

test('both steps are refused, and go in later while the form is open: the old reason is gone', async (t) => {
  const me = await page(t), { editor } = me, { apply } = editor;
  await me.open();
  await me.inForm();
  editor.apply = () => false;
  await me.inField();
  me.box().blur();
  await quiet();
  const note = () => me.area().closest(FORM).querySelector('[role=status]').textContent;
  assert.match(note(), /refused the change/);
  assert.match(me.shown(), /isn’t applied/);
  editor.apply = apply;
  await me.inField('In the field again');
  me.box().blur();
  await quiet();
  me.plain('In the field again');
  assert.equal(me.area().value, 'In the field again', 'the form is open with what is stored');
  assert.equal(note(), '');
  assert.doesNotMatch(me.shown(), /isn’t applied/);
  await me.back();
  me.formed('In the form');
  await me.settle();
});

test('the field’s own step is refused after the form’s: its words are named', async (t) => {
  const me = await page(t), { editor } = me, { apply } = editor;
  await me.open();
  await me.inForm();
  await me.inField();
  editor.apply = (/** @type {any} */ op, /** @type {any[]} */ ...rest) =>
    !([op].flat()[0].set?.text) && apply.call(editor, op, ...rest);
  await me.choose('h2');
  await later();
  me.formed('In the form');
  assert.match(me.shown(), /In the field/);
  await me.settle();
});

/** Presses a button in the form straight from the field, all in one turn: with a wait in it the field's words are in
 * the page before the click, and the test shows nothing. A finger gives the focus only when it is up again.
 * @param {string} label @param {'mouse' | 'touch'} [by] */
async function straightTo(label, by = 'mouse') {
  const at = /** @type {any} */ (doc.querySelector(`ui-button[aria-label="${label}"] [data-slot=button]`));
  const { send } = mouse(view, quiet, by), place = { x: 1, y: 1 };
  const focus = () => {
    at.closest('[tabindex], button').focus();
    assert.notEqual(doc.activeElement?.localName, 'textarea', 'the author has left the field');
  };
  send(at, 'pointerdown', place, { buttons: 1 });
  if (by === 'mouse') focus();
  send(at, 'pointerup', place);
  if (by === 'touch') focus();
  send(at, 'click', place);
  await later(40);
}
const note = () => doc.querySelector(`${FORM} [role=status]`)?.textContent;

for (const by of /** @type {const} */ (['mouse', 'touch', 'key'])) {
  test(`straight from the field to Apply paragraph, by ${by}: the field’s words stand`, async (t) => {
    const me = await page(t);
    await me.open();
    await me.inForm();
    await me.link();
    await me.inField();
    if (by === 'key') {
      const at = /** @type {any} */ (doc.querySelector('ui-button[aria-label="Apply paragraph"] [data-slot=button]'));
      at.closest('[tabindex], button').focus(); // Tab
      const how = { key: 'Enter', bubbles: true, cancelable: true };
      if (at.dispatchEvent(new view.KeyboardEvent('keydown', how))) at.click();
      await later();
    } else await straightTo('Apply paragraph', by);
    me.plain('In the field');
    assert.ok(!me.area(), 'the form is closed');
    assert.ok(me.shown().includes(SAID), me.shown());
    await me.back();
    me.formed('In the form', true);
    await me.back();
    assert.deepEqual(me.block(), me.start);
    await me.back('redo');
    await me.back('redo');
    me.plain('In the field');
    await me.settle();
    assert.deepEqual(me.stored().blocks[1], me.block(), 'and that is what is saved');
  });
}

test('straight from the field to Apply paragraph, the form changed last: the form’s words stand', async (t) => {
  const me = await page(t);
  await me.open();
  await me.inField();
  await me.inForm();
  await straightTo('Apply paragraph');
  me.formed('In the form');
  assert.ok(!me.area());
  await me.back();
  me.plain('In the field');
  await me.settle();
});

test('straight to Apply paragraph, and the form’s step is refused once: it goes in at the next press', async (t) => {
  const me = await page(t), { editor } = me, { apply } = editor;
  await me.open();
  await me.inForm();
  await me.inField();
  let no = 1;
  editor.apply = (/** @type {any} */ op, /** @type {any[]} */ ...rest) =>
    !(op.op === 'paragraph-content' && op.set.content && no-- > 0) && apply.call(editor, op, ...rest);
  await straightTo('Apply paragraph');
  me.plain('In the field', 'the older words don’t go over them in the same press');
  assert.equal(me.area()?.value, 'In the form');
  assert.match(note() ?? '', /has changed\. Applying this puts these words in its place/);
  assert.match(me.shown(), /isn’t applied: The editor refused the change/);
  assert.ok(me.warns(), 'leaving asks');
  await straightTo('Apply paragraph');
  me.formed('In the form');
  assert.ok(!me.area());
  await me.back();
  me.plain('In the field');
  await me.settle();
});

test('straight to Apply paragraph, and every step is refused: both keep their words', async (t) => {
  const me = await page(t), { editor } = me, { apply } = editor;
  await me.open();
  await me.inForm();
  await me.inField();
  editor.apply = () => false;
  await straightTo('Apply paragraph');
  assert.deepEqual(me.block(), me.start);
  assert.deepEqual([me.area()?.value, me.field().value], ['In the form', 'In the field']);
  assert.match(note() ?? '', /refused the change/);
  editor.apply = apply;
  await me.settle();
});

// The editor refused both before. What is written in the form while Apply paragraph waits for the end of its press is
// newer than the field's words, so Escape tries nothing. It says why the form's can't go in now.
for (const [what, words, lock, why] of /** @type {const} */ ([
  ['the page is locked meanwhile', 'In the form, more', true, /This page can’t be edited now/],
  ['the form is emptied meanwhile', '', false, /Enter paragraph text/],
  ['a letter is written meanwhile', 'In the form, more', false, /The editor refused the change/]])) {
  test(`straight to Apply paragraph after a refusal, and ${what}: Escape gives the reason that is true`, async (t) => {
    const me = await page(t), { editor } = me, { apply } = editor;
    let tried = 0;
    await me.open();
    await me.inForm();
    await me.inField();
    editor.apply = () => { tried++; return false; };
    await straightTo('Apply paragraph');
    assert.match(note() ?? '', /refused the change/);
    const over = straightTo('Apply paragraph'), box = me.area();
    box.value = words;
    box.dispatchEvent(new view.Event('input', { bubbles: true }));
    editor.readOnly = lock;
    await over;
    assert.match(note() ?? '', why, 'Apply paragraph says it');
    me.area().focus();
    await quiet();
    tried = 0;
    await me.key('Escape');
    await later();
    assert.match(note() ?? '', why);
    assert.match(me.shown(), why);
    assert.equal(tried, 0, 'nothing is tried');
    assert.deepEqual([me.area()?.value, me.field().value, me.block()], [words, 'In the field', me.start]);
    editor.readOnly = false;
    editor.apply = apply;
    await quiet();
    await me.settle();
  });
}

test('straight to Apply paragraph on a locked page: nothing goes in, and both keep their words', async (t) => {
  const me = await page(t), { editor } = me;
  await me.open();
  await me.inForm();
  await me.inField();
  editor.readOnly = true;
  await straightTo('Apply paragraph');
  assert.deepEqual(me.block(), me.start);
  assert.deepEqual([me.area()?.value, me.field().value], ['In the form', 'In the field']);
  assert.notEqual(note(), '', 'the form says why');
  editor.readOnly = false;
  await quiet();
  await me.settle();
});

test('straight to Apply paragraph with an address that isn’t used: the field’s words stand, the form stays',
  async (t) => {
    const me = await page(t);
    await me.open();
    await me.inForm();
    const address = /** @type {any} */ (doc.querySelector(`${FORM} input[type=url]`));
    address.value = HREF;
    address.dispatchEvent(new view.Event('input', { bubbles: true }));
    await me.inField();
    await straightTo('Apply paragraph');
    me.plain('In the field');
    assert.equal(address.value, HREF);
    assert.ok(me.area());
    assert.match(note() ?? '', /Press Apply link/);
    await me.back();
    me.plain('In the field', 'Undo doesn’t go past the address');
    assert.match(me.shown(), /isn’t applied: Press Apply link/);
    address.value = '';
    address.dispatchEvent(new view.Event('input', { bubbles: true }));
    await me.back();
    me.formed('In the form');
    await me.settle();
  });

/** The first letters in the form get what `label` gives, a link or italics. @param {Me} me @param {string[]} labels */
async function mark(me, ...labels) {
  for (const label of labels) {
    if (label === 'Apply link') await me.link();
    else {
      me.area().setSelectionRange(3, 6);
      await me.press(label);
    }
  }
}
/** The editor refuses the field's own step, and takes the form's. @param {Me} me @returns {() => void} no more */
function refuseField({ editor }) {
  const { apply } = editor;
  editor.apply = (/** @type {any} */ op, /** @type {any[]} */ ...rest) =>
    !([op].flat()[0].set?.text) && apply.call(editor, op, ...rest);
  return () => { editor.apply = apply; };
}
const count = (/** @type {string} */ text, /** @type {string} */ part) => text.split(part).length - 1;
const MARKS = /** @type {const} */ ([['a link', ['Apply link'], 'The links are gone. '],
  ['italics', ['Italic'], 'The italics are gone. '],
  ['a link and italics', ['Apply link', 'Italic'], 'The links and italics are gone. ']]);

for (const [what, labels, lost] of MARKS) for (const words of ['In the field', 'In the form']) {
  test(`${what} in the form, then “${words}” in the field: the bar says once what went, until Undo`, async (t) => {
    const me = await page(t);
    await me.open();
    await me.inForm();
    await mark(me, ...labels);
    const formed = () => JSON.stringify(me.block().content);
    await me.inField(words);
    await me.choose('h2');
    await later();
    me.plain(words);
    assert.equal(me.shown(), `${lost}${SAID}`);
    await me.back();
    assert.equal(formed()?.includes('"italic"'), labels.some((each) => each === 'Italic'));
    assert.equal(formed()?.includes('"link"'), labels.some((each) => each === 'Apply link'));
    assert.doesNotMatch(me.shown(), /are gone|replaced/, 'they are there again');
    await me.back('redo');
    me.plain(words);
    assert.ok(count(me.shown(), 'are gone') <= 1, me.shown());
    await me.back();
    await me.back();
    assert.deepEqual(me.block(), me.start);
    assert.doesNotMatch(me.shown(), /are gone|replaced/);
    await me.settle();
  });
}

for (const [how, end] of Object.entries(ENDS).slice(0, 2)) for (const words of ['In the field', 'In  the field ']) {
  test(`the field’s “${words}” is refused after the form’s, ended by ${how}: named once, and not after Undo`,
    async (t) => {
      const me = await page(t);
      await me.open();
      await me.inForm();
      await mark(me, 'Apply link');
      await me.inField(words);
      const over = refuseField(me);
      await end(me);
      await later();
      over();
      me.formed('In the form', true);
      assert.equal(count(me.shown(), 'are gone: In the field'), 1, me.shown());
      assert.doesNotMatch(me.shown(), /links/, 'the links are there');
      // Another block in between: two steps back.
      me.editor.apply({ op: 'patch-block', id: 'h2', set: { heading: 'More' } }, 'More');
      await later();
      assert.equal(count(me.shown(), 'are gone: In the field'), 1, me.shown());
      await me.back();
      assert.equal(count(me.shown(), 'are gone: In the field'), 1, 'the form’s words stand there still');
      await me.back();
      assert.deepEqual(me.block(), me.start);
      assert.doesNotMatch(me.shown(), /gone/);
      await me.back('redo');
      me.formed('In the form', true);
      assert.equal(count(me.shown(), 'are gone: In the field'), 1, 'Redo takes them from the field again');
      await me.back();
      assert.doesNotMatch(me.shown(), /gone/);
      await me.choose('p1');
      assert.equal(me.field().value, words, 'they are in the field');
      await me.settle();
    });
}

/** A mouse on another block, as a browser tells of it. @param {Me} me */
const clickOn = async ({ canvas }) => {
  await mouse(view, quiet).click(canvas.querySelector('[data-block-id=h2]'));
  await later();
};
for (const [how, end] of /** @type {[string, (me: Me) => Promise<unknown>][]} */ ([
  ['a press on another block', ENDS['a press on another block']], ['a click on another block', clickOn]])) {
  test(`the field’s words are refused, ended by ${how}, and Undo comes before the save has answered: they are back`,
    async (t) => {
      const me = await page(t);
      // The second time the words that came back are refused once more.
      for (const time of ['first', 'second']) {
        await me.open();
        await me.inForm();
        await me.inField();
        const over = refuseField(me);
        await end(me);
        await later();
        over();
        me.formed('In the form');
        assert.equal(count(me.shown(), 'are gone: In the field'), 1, `${time}: ${me.shown()}`);
        // Nothing in between: Undo is the first the panel hears after the press.
        assert.ok(me.waiting(), 'the save has not answered');
        await me.back();
        assert.deepEqual(me.block(), me.start);
        assert.doesNotMatch(me.shown(), /gone/, `${time}: they are in the field`);
        await me.back('redo');
        me.formed('In the form');
        assert.equal(count(me.shown(), 'are gone: In the field'), 1, `${time}: Redo takes them from the field again`);
        await me.back();
        assert.doesNotMatch(me.shown(), /gone/, `${time}: and Undo brings them back`);
        await me.choose('p1');
        assert.equal(me.field().value, 'In the field');
      }
      await me.settle();
    });
}

test('the same words are refused twice, the last time while the author stays, and Redo gives them back', async (t) => {
  const me = await page(t), refused = async (/** @type {(me: Me) => Promise<unknown>} */ end) => {
    await me.open();
    await me.inForm();
    await me.inField();
    const over = refuseField(me);
    await end(me);
    await later();
    over();
  };
  const other = async () => {
    await me.choose('h2');
    me.editor.apply({ op: 'patch-block', id: 'p1', set: { text: 'Another lamp.' } }, 'Another');
    await later();
  };
  await other();
  await refused(ENDS['another block chosen, without a press']);
  await me.back();
  assert.doesNotMatch(me.shown(), /gone/, 'they are in the field');
  await me.back();
  assert.ok(count(me.shown(), 'are gone: In the field'), 'the paragraph they were written on is gone');
  await refused(async () => { me.box().blur(); });
  await me.back();
  assert.ok(count(me.shown(), 'are gone: In the field'), 'they are in no field');
  await other();
  await me.back();
  assert.ok(count(me.shown(), 'are gone: In the field'), 'nor now');
  await me.back('redo');
  assert.doesNotMatch(me.shown(), /gone/, 'the paragraph is what it was, and they are in the field');
  await me.choose('p1');
  assert.equal(me.field().value, 'In the field');
  await me.settle();
});
