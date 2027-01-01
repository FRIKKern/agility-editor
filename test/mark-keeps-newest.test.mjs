// The author writes in "Edit paragraph", then in the panel's field for the same paragraph, and goes straight from there
// to Italic or Apply link in the form. The words that were written last are the ones that get the mark, and the older
// don't take their place when another block is chosen. Words that can't be found again in the newer get none.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mountBindingPanel } from '../src/chrome/binding-mount.js';
import { mountBlockInspector } from '../src/chrome/block-inspector-row.js';
import { paragraphRuns } from '../src/model/paragraph-runs.js';
import { mouse } from '../test-support/drawn-page.mjs';
import { own, quiet, view } from '../test-support/held-saves.mjs';

const doc = view.document, FORM = '[aria-label="Edit paragraph"][role=group]', HREF = 'https://example.org/lamp';
const START = { id: 'p1', type: 'paragraph', text: 'The lamp stands here.' };
const MARKS = /** @type {const} */ (['Italic', 'Apply link']);
const later = (ms = 20) => new Promise((done) => { setTimeout(done, ms); });
const PANELS = [{ id: 'block-inspector', mount: mountBlockInspector },
  { id: 'binding', mount(/** @type {any} */ { editor, details, setFields, onBusy }) {
    const binding = mountBindingPanel(editor, details, { onFields: setFields });
    onBusy((/** @type {boolean} */ busy) => busy ? binding.sync() : binding.setFields(editor.fields ?? []));
    return binding.load;
  } }];

/** The page with the form open. @param {import('node:test').TestContext} t */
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
  const button = (/** @type {string} */ label) =>
    /** @type {any} */ (doc.querySelector(`ui-button[aria-label="${label}"] [data-slot=button]`));
  const write = async (/** @type {any} */ box, /** @type {string} */ value) => {
    box.focus();
    await quiet();
    box.value = value;
    box.dispatchEvent(new view.Event('input', { bubbles: true }));
    await quiet();
  };
  const block = () => editor.section.blocks.find((/** @type {any} */ each) => each.id === 'p1');
  const it = { ...me, area, field, block,
    inForm: (words = 'In the form') => write(area(), words),
    inField: (words = 'In the field') => write(field(), words),
    /** What the form says, last in it. The address has a line of its own. */
    note: () => [...doc.querySelectorAll(`${FORM} > [role=status]`)].at(-1)?.textContent ?? '',
    selected: () => [area().value, area().selectionStart, area().selectionEnd],
    async choose(/** @type {string} */ id) { editor.focusBlock(id); await quiet(); await later(); },
    async back(/** @type {'undo' | 'redo'} */ side = 'undo') { me[side](); await quiet(); await later(); },
    /** Marks these words in the form, and has an address ready for Apply link. @param {string} words */
    async select(words, label = 'Italic') {
      if (label === 'Apply link') {
        const address = /** @type {any} */ (doc.querySelector(`${FORM} input[type=url]`));
        if (address.value !== HREF) await write(address, HREF);
      }
      const at = area().value.indexOf(words);
      area().setSelectionRange(at, at + words.length);
    },
    /** Straight to a button in the form, all in one turn. A finger gives the focus only when it is up again.
     * `under`: what happens under the press. @param {string} label @param {'mouse' | 'touch' | 'key'} [by]
     * @param {() => void} [under] */
    async straightTo(label, by = 'mouse', under = () => {}) {
      const at = button(label), focus = () => at.closest('[tabindex], button').focus();
      if (by === 'key') {
        focus(); // Tab
        const how = { key: 'Enter', bubbles: true, cancelable: true };
        if (at.dispatchEvent(new view.KeyboardEvent('keydown', how))) at.click();
        return void await later(40);
      }
      const { send } = mouse(view, quiet, by), place = { x: 1, y: 1 };
      send(at, 'pointerdown', place, { buttons: 1 });
      if (by === 'mouse') focus();
      under();
      send(at, 'pointerup', place);
      if (by === 'touch') focus();
      send(at, 'click', place);
      await later(40);
    },
    /** Somebody else's step, as the server tells of it. @param {string} id @param {any} set */
    agent(id, set) {
      const prevRev = me.version();
      me.elsewhere((/** @type {any} */ stored) => {
        Object.assign(stored.section.blocks.find((/** @type {any} */ each) => each.id === id), set);
      });
      live.onmessage?.({ data: JSON.stringify({ prevRev, rev: me.version(), actor: 'agent', start: false,
        patch: { op: 'patch-block', id, set } }) });
    },
    /** The page has these words, and what is marked of them. @param {string} words @param {string} [marked]
     * @param {string} [label] */
    has(words, marked = '', label = 'Italic') {
      const now = block(), runs = /** @type {any[]} */ (paragraphRuns(now.content ?? now.text) ?? [{ text: now.text }]);
      const those = runs.filter(({ italic, href }) => italic || href);
      assert.deepEqual([runs.map(({ text }) => text).join(''), those.map(({ text }) => text).join('')],
        [words, marked], JSON.stringify(now));
      if (marked) assert.ok(those.every(({ italic, href }) => label === 'Italic' ? italic && !href
        : !italic && href === HREF), JSON.stringify(now));
    } };
  await it.choose('p1');
  button('Edit paragraph').click();
  await quiet();
  assert.ok(area(), 'the form is open');
  return it;
}
/** @typedef {Awaited<ReturnType<typeof page>>} Me */

/** An app that is asked about each step, and answers when the test lets it. @param {Me} me */
function asked({ editor }) {
  /** @type {(() => void)[]} */ const answers = [];
  let rev = 100;
  editor.accept = () => new Promise((done) => { answers.push(() => done({ rev: String(++rev) })); });
  return async () => {
    assert.ok(answers.length, 'the app is asked');
    while (answers.length) { answers.shift()?.(); await later(); }
  };
}

for (const label of MARKS) {
  for (const by of /** @type {const} */ (['mouse', 'touch', 'key'])) {
    test(`straight from the field to ${label}, by ${by}: the newest words get the mark, and stand`, async (t) => {
      const me = await page(t);
      await me.inForm();
      await me.select('In', label);
      await me.inField();
      await me.straightTo(label, by);
      assert.deepEqual(me.selected(), ['In the field', 0, 2]);
      assert.ok(doc.activeElement === me.area(), 'the author goes on in the form');
      assert.equal(me.note(), label === 'Italic' ? 'Italics applied to “In”.' : 'Link applied to “In”.');
      await me.choose('h2');
      assert.ok(!me.area(), 'the form is closed');
      me.has('In the field', 'In', label);
      await me.back();
      me.has('In the field');
      await me.back();
      me.has('In the form');
      await me.back();
      assert.deepEqual(me.block(), START);
      for (let i = 0; i < 3; i++) await me.back('redo');
      me.has('In the field', 'In', label);
      await me.settle();
      assert.deepEqual(me.stored().blocks[1], me.block(), 'and that is what is saved');
    });
  }

  test(`${label}, and Undo with the form still open: the mark goes first, then the words`, async (t) => {
    const me = await page(t);
    await me.inForm();
    await me.select('In', label);
    await me.inField();
    await me.straightTo(label);
    await me.back();
    me.has('In the field');
    await me.back();
    me.has('In the form');
    await me.settle();
  });

  test(`${label} with nothing written in the form: the field’s words get the mark`, async (t) => {
    const me = await page(t);
    await me.select('lamp', label);
    await me.inField('The lamp stands there.');
    await me.straightTo(label);
    assert.deepEqual(me.selected(), ['The lamp stands there.', 4, 8]);
    await me.choose('h2');
    me.has('The lamp stands there.', 'lamp', label);
    await me.back();
    me.has('The lamp stands there.');
    await me.back();
    assert.deepEqual(me.block(), START);
    await me.settle();
  });

  test(`${label} in an app that answers later: the form can’t go in there, so its older words get no mark`,
    async (t) => {
      const me = await page(t), answer = asked(me);
      await me.inForm();
      await me.select('In', label);
      await me.inField();
      await me.straightTo(label);
      assert.match(me.note(), /^Nothing is marked\. The editor refused the change/);
      assert.equal(doc.querySelector('[data-block-id=p1] p :is(em, a)'), null, 'nor in sight');
      await answer();
      me.has('In the field');
      await me.choose('h2');
      me.has('In the field');
      assert.equal(me.area()?.value, 'In the form', 'the form keeps its own');
      assert.match(me.note(), /has changed/);
      me.editor.accept = null;
      await me.choose('h1');
      me.has('In the field', '', 'nor when it could go in');
      await me.settle();
    });

  test(`${label} in an app that answers later, nothing written in the form: after the answer the newest are marked`,
    async (t) => {
      const me = await page(t), answer = asked(me);
      await me.select('lamp', label);
      await me.inField('The lamp stands there.');
      await me.straightTo(label);
      assert.match(me.note(), /^Nothing is marked\. The newer words in the panel aren’t in the page yet/);
      assert.deepEqual(me.selected(), [START.text, 4, 8]);
      await answer();
      assert.deepEqual(me.selected(), ['The lamp stands there.', 4, 8], 'they are still selected');
      me.editor.accept = null;
      await me.straightTo(label);
      assert.equal(me.note(), label === 'Italic' ? 'Italics applied to “lamp”.' : 'Link applied to “lamp”.');
      await me.choose('h2');
      me.has('The lamp stands there.', 'lamp', label);
      await me.settle();
    });

  for (const by of /** @type {const} */ (['mouse', 'key'])) {
    test(`the form’s step is refused, then ${label} by ${by}: its older words never go over the newer by themselves`,
      async (t) => {
        const me = await page(t), { editor } = me, { apply } = editor;
        await me.inForm();
        await me.select('In', label);
        await me.inField();
        let no = 1;
        editor.apply = (/** @type {any} */ op, /** @type {any[]} */ ...rest) =>
          !(op.op === 'paragraph-content' && op.set.content && no-- > 0) && apply.call(editor, op, ...rest);
        await me.straightTo(label, by);
        me.has('In the field');
        if (by === 'mouse') {
          assert.match(me.note(), /^Nothing is marked\. The paragraph has changed/);
          await me.straightTo(label); // now the author has been told
        }
        await me.choose('h2');
        me.has('In the field');
        assert.equal(me.area()?.value, 'In the form');
        assert.match(me.note(), /has changed/);
        await me.straightTo('Apply paragraph');
        me.has('In the form', 'In', label);
        await me.settle();
      });
  }

  test(`${label} on a page that is locked: nothing is marked, and the form says why`, async (t) => {
    const me = await page(t);
    await me.inForm();
    await me.select('In', label);
    await me.inField();
    me.editor.readOnly = true;
    await me.straightTo(label);
    assert.match(me.note(), /^Nothing is marked\. This page can’t be edited now/);
    assert.deepEqual([me.block(), me.area().value, me.field().value], [START, 'In the form', 'In the field']);
    me.editor.readOnly = false;
    await quiet();
    await me.straightTo(label);
    await me.choose('h2');
    me.has('In the field');
    await me.settle();
  });
}

test('both steps are refused, and Italic: both keep their words, without a mark', async (t) => {
  const me = await page(t), { editor } = me, { apply } = editor;
  await me.inForm();
  await me.select('In');
  await me.inField();
  editor.apply = () => false;
  await me.straightTo('Italic');
  assert.match(me.note(), /^Nothing is marked\. The editor refused the change/);
  assert.deepEqual([me.block(), me.area().value, me.field().value], [START, 'In the form', 'In the field']);
  // Another block, and Italic again: the field's words are kept in the panel, and are still the newer.
  await me.choose('h2');
  await me.straightTo('Italic');
  assert.match(me.note(), /^Nothing is marked\./);
  editor.apply = apply;
  await me.settle();
});

for (const [what, form, select, inField, at] of /** @type {[string, string, string, string, number][]} */ ([
  ['the same words', 'In the form', 'form', 'In the form', 7],
  ['words before it', 'In the form', 'the form', 'Now in the form', 7],
  ['a sentence after it', 'It is here.', 'here', 'It is here. So is more.', 6],
  ['an emoji before it', 'In 👩‍👩‍👧 form', 'form', 'In 👩‍👩‍👦 form', 12]])) {
  test(`the field has ${what}: what was selected is marked there, and still selected`, async (t) => {
    const me = await page(t);
    await me.inForm(form);
    await me.select(select);
    await me.inField(inField);
    await me.straightTo('Italic');
    assert.deepEqual(me.selected(), [inField, at, at + select.length]);
    await me.choose('h2');
    me.has(inField, select);
    await me.settle();
  });
}

for (const [what, form, select, inField] of /** @type {[string, string, string, string][]} */ ([
  ['other words there', 'In the form', 'form', 'In the field'],
  ['only some of them', 'In the form', 'the form', 'In the field'],
  ['a longer word there', 'In the form', 'form', 'In the forms'],
  ['one of two equal words', 'ha ha', 'ha', 'ha'],
  ['the same word twice', 'A lamp', 'lamp', 'A lamp and A lamp'],
  ['an accent more', 'In cafe', 'cafe', 'In cafe\u0301']])) {
  for (const by of /** @type {const} */ (['mouse', 'key'])) {
    test(`the field has ${what}, ${by}: nothing is marked, the form says why, and nothing is selected`, async (t) => {
      const me = await page(t);
      await me.inForm(form);
      await me.select(select);
      await me.inField(inField);
      await me.straightTo('Italic', by);
      assert.match(me.note(), /^Nothing is marked\. The text you selected has changed\. Select it again/);
      const [words, from, to] = me.selected();
      assert.deepEqual([words, from], [inField, to]);
      await me.straightTo('Italic', by);
      assert.match(me.note(), /^Nothing is marked\./, 'nor at the next press');
      await me.choose('h2');
      me.has(inField);
      assert.ok(!('content' in me.block()), 'the field’s step is the last');
      await me.settle();
    });
  }
}

test('nothing is selected in the form: it says so, and the field’s words are in', async (t) => {
  const me = await page(t);
  await me.inForm();
  me.area().setSelectionRange(3, 3);
  await me.inField();
  await me.straightTo('Italic');
  assert.equal(me.note(), 'Select words to format first.');
  me.has('In the field');
  await me.settle();
});

test('an address that can’t be used: the field’s words are in, nothing is marked, and the form says why', async (t) => {
  const me = await page(t);
  await me.inForm();
  await me.select('In', 'Apply link');
  const address = /** @type {any} */ (doc.querySelector(`${FORM} input[type=url]`));
  address.value = 'javascript:alert(1)';
  address.dispatchEvent(new view.Event('input', { bubbles: true }));
  await me.inField();
  await me.straightTo('Apply link');
  assert.equal(me.note(), 'Enter a valid link.');
  assert.deepEqual(me.selected(), ['In the field', 0, 2]);
  me.has('In the field');
  address.value = '';
  address.dispatchEvent(new view.Event('input', { bubbles: true }));
  await me.settle();
});

test('the form was written last: it is marked at once, and stands', async (t) => {
  const me = await page(t);
  await me.inField();
  await me.inForm();
  await me.select('form');
  await me.straightTo('Italic');
  await me.choose('h2');
  me.has('In the form', 'form');
  await me.back();
  me.has('In the field');
  await me.settle();
});

test('a field typed back to what it was has no newer words: the form’s own are marked', async (t) => {
  const me = await page(t);
  await me.inForm();
  await me.select('form');
  await me.inField();
  await me.inField(START.text);
  await me.straightTo('Italic');
  await me.choose('h2');
  me.has('In the form', 'form');
  await me.settle();
});

for (const written of [true, false]) {
  test(`somebody else changes the paragraph under the press, the field ${written ? 'written' : 'untouched'}: their `
    + 'words are never marked as the author’s', async (t) => {
    const me = await page(t);
    await me.inForm();
    await me.select('In');
    await me.settle();
    if (written) await me.inField();
    await me.straightTo('Italic', 'mouse', () => me.agent('p1', { text: 'In their words' }));
    await later();
    const mine = written ? 'In the field' : 'In the form';
    assert.deepEqual(me.selected(), [mine, 0, 2]);
    await me.choose('h2');
    me.has(mine, 'In');
    await me.settle();
  });
}

test('somebody else changed the paragraph before, and the form was not written in: Italic marks what is there',
  async (t) => {
    const me = await page(t);
    me.area().blur();
    me.agent('p1', { text: 'The lamp is theirs.' });
    await later();
    assert.equal(me.area().value, 'The lamp is theirs.');
    await me.select('lamp');
    await me.straightTo('Italic');
    await me.choose('h2');
    me.has('The lamp is theirs.', 'lamp');
    await me.settle();
  });
