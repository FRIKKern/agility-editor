// The author writes in "Edit paragraph", then in the panel's field for the same paragraph, and leaves the field. Both
// go in. Cancel in the form then takes the form's words out of Undo and Redo too: they are gone, the bar names them,
// and the field's newer words stand. Where that can't be done for certain, the history stays, and the bar says so.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mountBlockInspector } from '../src/chrome/block-inspector-row.js';
import { mountBindingPanel } from '../src/chrome/binding-mount.js';
import { STANDALONE_HISTORY } from '../src/history/stack.js';
import { paragraphRuns } from '../src/model/paragraph-runs.js';
import { own, quiet, view } from '../test-support/held-saves.mjs';

const doc = view.document, FORM = '[aria-label="Edit paragraph"][role=group]';
const START = { id: 'p1', type: 'paragraph', text: 'The lamp stands here.' };
const GONE = /You pressed Cancel.* [Gg]one: In the form\./, UNDO = /Undo brings/;
const LEFT = /Cancel (left a step from this form|didn’t take back what had already gone in)/;
const later = (ms = 20) => new Promise((done) => { setTimeout(done, ms); });
const PANELS = [{ id: 'block-inspector', mount: mountBlockInspector },
  { id: 'binding', mount(/** @type {any} */ { editor, details, setFields, onBusy }) {
    const binding = mountBindingPanel(editor, details, { onFields: setFields });
    onBusy((/** @type {boolean} */ busy) => busy ? binding.sync() : binding.setFields(editor.fields ?? []));
    return binding.load;
  } }];

/** Agility's own page with the form open. @param {import('node:test').TestContext} t */
async function page(t) {
  /** @type {any} */ let live;
  Object.assign(view, { EventSource: class {
    constructor() { live = this; }
    close() {}
  } });
  t.after(() => { Reflect.deleteProperty(view, 'EventSource'); });
  const blocks = [{ id: 'h1', type: 'heading', level: 1, heading: 'Lamp notes' }, START,
    { id: 'p2', type: 'paragraph', text: 'Another one.' }];
  const section = { type: 'section', id: 's1', blocks, layout: { mode: 'place', article: true,
    compactOrder: 'article', grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [], frames: { wide: {
      cols: 24, ref: true, places: Object.fromEntries(blocks.map(({ id }, i) => [id,
        { area: [i * 2 + 1, 5, i * 2 + 3, 21] }])) } } } };
  const me = await own(t, PANELS, /** @type {any} */ ({ section, watch: true })), { editor } = me;
  const area = () => /** @type {any} */ (doc.querySelector(`${FORM} textarea`));
  const field = () => /** @type {any} */ (doc.querySelector(
    '[data-slot=agility-block-inspector] [data-block-type]:not([hidden]) textarea[name=text]'));
  const press = async (/** @type {string} */ label) => {
    /** @type {any} */ (doc.querySelector(`ui-button[aria-label="${label}"] [data-slot=button]`)).click();
    await quiet();
    await later();
  };
  const write = async (/** @type {any} */ box, /** @type {string} */ value) => {
    box.focus();
    await quiet();
    box.value = value;
    box.dispatchEvent(new view.Event('input', { bubbles: true }));
    await quiet();
  };
  const block = (id = 'p1') => editor.section.blocks.find((/** @type {any} */ each) => each.id === id);
  const it = { ...me, area, field, press, block,
    inForm: (words = 'In the form') => write(area(), words),
    /** Writes in the panel's field, and leaves it for the form. */
    async inField(words = 'In the field') {
      await write(field(), words);
      area().focus();
      await later();
    },
    async both() { await it.inForm(); await it.inField(); },
    cancel: async () => { await press('Cancel paragraph'); assert.ok(!area(), 'the form is closed'); },
    async choose(/** @type {string} */ id) { editor.focusBlock(id); await quiet(); await later(); },
    async back(/** @type {'undo' | 'redo'} */ side = 'undo') { me[side](); await quiet(); await later(); },
    /** The words of the paragraph after each Undo, as far as it goes, and then after each Redo. */
    async walk() {
      const seen = [words()];
      for (const side of /** @type {const} */ (['undo', 'redo'])) {
        for (let was = ''; was !== JSON.stringify(editor.section);) {
          was = JSON.stringify(editor.section);
          await it.back(side);
          if (was !== JSON.stringify(editor.section)) seen.push(words());
        }
      }
      return seen;
    },
    said: () => [...editor.querySelectorAll('[data-words]')].map((/** @type {any} */ each) => each.textContent)
      .join(' '),
    /** Somebody else's step, as the server tells of it. @param {string} id @param {any} set */
    async agent(id, set) {
      const prevRev = me.version();
      me.elsewhere((/** @type {any} */ stored) => {
        Object.assign(stored.section.blocks.find((/** @type {any} */ each) => each.id === id), set);
      });
      live.onmessage?.({ data: JSON.stringify({ prevRev, rev: me.version(), actor: 'agent', start: false,
        patch: { op: 'patch-block', id, set } }) });
      await later();
    } };
  const words = () => block().text ?? paragraphRuns(block().content)?.map(({ text }) => text).join('');
  await it.choose('p1');
  await press('Edit paragraph');
  assert.ok(area(), 'the form is open');
  return it;
}

test('Cancel takes the form’s step: one Undo gives the paragraph as it was, and one Redo the field’s words',
  async (t) => {
    const me = await page(t);
    await me.both();
    await me.cancel();
    const said = me.said();
    assert.deepEqual(await me.walk(), ['In the field', START.text, 'In the field']);
    assert.match(said, GONE);
    assert.doesNotMatch(said, UNDO);
    await me.settle();
    assert.deepEqual(me.stored().blocks[1], me.block());
  });

test('the field is written in twice: each of its steps stands, and none of the form’s', async (t) => {
  const me = await page(t);
  await me.both();
  await me.inField('In the field again');
  await me.cancel();
  assert.deepEqual(await me.walk(),
    ['In the field again', 'In the field', START.text, 'In the field', 'In the field again']);
  await me.settle();
});

test('both are written in twice, and the last of the form isn’t in the page: Cancel drops all of the form’s',
  async (t) => {
    const me = await page(t);
    await me.both();
    await me.inForm('More from here');
    await me.inField('More in the field');
    await me.inForm('Never in the page');
    await me.cancel();
    const said = me.said();
    assert.deepEqual(await me.walk(),
      ['More in the field', 'In the field', START.text, 'In the field', 'More in the field']);
    for (const words of ['In the form', 'More from here', 'Never']) assert.match(said, new RegExp(words));
    await me.settle();
  });

test('only italics came from the form: Cancel says that an edit is gone', async (t) => {
  const me = await page(t);
  me.area().focus();
  me.area().setSelectionRange(4, 8);
  await me.press('Italic');
  await me.inField('The lamp stood here.');
  await me.cancel();
  const said = me.said();
  assert.deepEqual(await me.walk(), ['The lamp stood here.', START.text, 'The lamp stood here.']);
  assert.match(said, /an edit is gone|your edit that wasn’t applied there is gone/i);
  assert.doesNotMatch(said, UNDO);
  await me.settle();
});

test('Undo closes the form first, so Cancel never meets a step that is undone', async (t) => {
  const me = await page(t);
  await me.both();
  await me.back();
  assert.ok(!me.area(), 'the form is closed');
  assert.deepEqual(await me.walk(), ['In the form', START.text, 'In the form', 'In the field']);
  await me.settle();
});

test('a form’s step and a field’s that together do nothing are left as they are', async (t) => {
  const { editor, settle } = await page(t), form = Symbol('form'), field = Symbol('field');
  const history = () => editor[STANDALONE_HISTORY](), forms = new Set([form]);
  const put = (/** @type {symbol} */ of, /** @type {string} */ text) => history().as(of, 'p1', () =>
    editor.apply({ op: 'paragraph-content', id: 'p1', set: { text } }, 'Edited paragraph'));
  put(form, 'In the form');
  put(field, START.text);
  assert.equal(history().joinForm(editor.section, forms, field), null);
  assert.equal(history().steps().length, 2);
  put(field, 'In the field');
  assert.equal(history().joinForm(editor.section, forms, field), null, 'also under another step');
  await settle();
});

test('a step of the form that nothing of the field’s followed is left, and what else is made meanwhile isn’t marked',
  async (t) => {
    const { editor, settle } = await page(t), form = Symbol('form'), field = Symbol('field');
    const history = () => editor[STANDALONE_HISTORY](), forms = new Set([form]);
    const set = { text: 'Another change.' };
    history().as(form, 'p1', () => editor.apply({ op: 'patch-block', id: 'p2', set }, 'Mine'));
    assert.equal(history().holds(form), false);
    assert.equal(history().joinForm(editor.section, forms, field), undefined);
    history().as(form, 'p1', () => editor.apply({ op: 'patch-block', id: 'p1', set }, 'Form'));
    assert.equal(history().joinForm(editor.section, forms, field), null);
    assert.equal(history().holds(form), true);
    await settle();
  });

test('the field’s step is refused: the form’s words are the page, so all stays, and the bar says so', async (t) => {
  const me = await page(t), { editor } = me, { apply } = editor;
  await me.inForm();
  editor.apply = (/** @type {any} */ op, /** @type {any[]} */ ...rest) => !Array.isArray(op)
    && apply.call(editor, op, ...rest);
  await me.inField();
  editor.apply = apply;
  assert.equal(me.block().text, undefined);
  await me.cancel();
  const said = me.said();
  assert.deepEqual(await me.walk(), ['In the form', START.text, 'In the form']);
  assert.match(said, LEFT);
  await me.settle();
});

for (const who of ['the author', 'somebody else']) {
  test(`${who} changes another block after it: nothing in the history is touched, and the bar says so`, async (t) => {
    const me = await page(t), other = { text: 'Another change.' };
    await me.both();
    await me.settle();
    doc.activeElement?.blur?.();
    if (who === 'the author') me.editor.apply({ op: 'patch-block', id: 'p2', set: other }, 'Mine');
    else await me.agent('p2', other);
    await later();
    assert.equal(me.block('p2').text, other.text);
    await me.cancel();
    const said = me.said();
    await me.back();
    assert.equal(me.block('p2').text, 'Another one.', 'that step is the last still');
    assert.equal(me.block().text, 'In the field');
    await me.back();
    assert.equal(me.block().text, undefined, 'the form’s words, formatted');
    assert.match(said, LEFT);
    assert.doesNotMatch(said, GONE);
    await me.settle();
  });

  test(`${who} changed another block before it: that step stands where it was`, async (t) => {
    const me = await page(t), other = { text: 'Another change.' };
    await me.settle();
    doc.activeElement?.blur?.();
    if (who === 'the author') me.editor.apply({ op: 'patch-block', id: 'p2', set: other }, 'Mine');
    else await me.agent('p2', other);
    await later();
    await me.both();
    await me.cancel();
    await me.back();
    assert.deepEqual([me.block(), me.block('p2').text], [START, other.text]);
    await me.back();
    assert.equal(me.block('p2').text, 'Another one.');
    await me.settle();
  });
}

test('Undo after Cancel is one step for whoever hears of it', async (t) => {
  const me = await page(t);
  await me.both();
  await me.cancel();
  /** @type {any[]} */ const heard = [];
  me.editor.addEventListener('bp-agility:ops', (/** @type {any} */ event) => { heard.push(event.detail); });
  await me.back();
  assert.equal(heard.length, 1);
  assert.equal(heard[0].history, 'undo');
  assert.ok(heard[0].ops.every((/** @type {any} */ op) => op.id === 'p1'));
  await me.settle();
});

for (const when of ['before the save is answered', 'after it']) {
  test(`a reload, with Cancel pressed ${when}: the form’s words don’t come back there either`, async (t) => {
    const me = await page(t);
    await me.both();
    if (when === 'after it') await me.settle();
    await me.cancel();
    await me.settle();
    assert.equal(me.stored().blocks[1].text, 'In the field');
    await me.reopened();
    const editor = /** @type {any} */ (doc.querySelector('bp-agility'));
    const words = () => editor.section.blocks[1].text;
    assert.equal(words(), 'In the field');
    editor.undo();
    await later();
    assert.equal(words(), START.text);
    editor.redo();
    await later();
    assert.equal(words(), 'In the field');
    await me.settle();
  });
}

test('Cancel with words only in the form does what it did: the page and its history stay', async (t) => {
  const me = await page(t);
  await me.inForm();
  await me.cancel();
  assert.deepEqual(me.block(), START);
  assert.match(me.said(), GONE);
  assert.equal(await me.back(), undefined);
  assert.deepEqual(me.block(), START);
  await me.settle();
});

test('an app that answers each step later: no words of the form come back', async (t) => {
  const me = await page(t), { editor } = me;
  /** @type {(() => void)[]} */ const answers = [];
  let rev = 100;
  editor.accept = () => new Promise((done) => { answers.push(() => done({ rev: String(++rev) })); });
  const answer = async () => { while (answers.length) { answers.shift()?.(); await later(); } };
  const steps = async (/** @type {'undo' | 'redo'} */ side) => { await me.back(side); await answer(); };
  await me.both();
  await answer();
  assert.equal(me.block().text, 'In the field');
  await me.cancel();
  assert.match(me.said(), GONE);
  await steps('undo');
  assert.deepEqual(me.block(), START);
  await steps('redo');
  assert.equal(me.block().text, 'In the field');
  await me.settle();
});
