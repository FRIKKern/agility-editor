// Something typed and not applied, on Agility's own page (docs/TEXT-OWNER.md, rule 5 and "The step before publishing"):
// a number under Layout, a new field's name or title in Details, words in "Edit paragraph". Publish request says what
// to do first, and leaving asks. The same in an app: unapplied-asks-app.test.mjs.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mountBindingPanel } from '../src/chrome/binding-mount.js';
import { mountBlockInspector } from '../src/chrome/block-inspector-row.js';
import { own, quiet, view } from '../test-support/held-saves.mjs';

const doc = view.document;
const PANELS = [{ id: 'block-inspector', mount: mountBlockInspector },
  { id: 'binding', mount({ editor, details, setFields, onBusy }) {
    const binding = mountBindingPanel(editor, details, { onFields: setFields });
    onBusy((busy) => busy ? binding.sync() : binding.setFields(editor.fields ?? []));
    return binding.load;
  } }];
const FIELD = 'Add the new field you began under “Fill from a field”, or empty its name and title. Then publish.';
const WORDS = 'Apply what you have typed, or put the old words back. Then publish.';
const READY = /so nothing was sent\.$/;
view.scrollBy = () => {}; // jsdom has none
const bar = () => doc.querySelector('[data-slot=agility-said-line]')?.textContent ?? '';

/** The page with its panels, and an author. @param {import('node:test').TestContext} t
 * @param {any} [also] what else the page has */
async function page(t, also) {
  const me = await own(t, PANELS, also), { editor } = me;
  const input = (/** @type {string} */ label) => /** @type {HTMLInputElement} */ ([...doc.querySelectorAll(
    `input[aria-label="${label}"], textarea[aria-label="${label}"]`)].find((each) => !each.closest('[hidden]')));
  const it = { ...me, input,
    async leave() { /** @type {HTMLElement | null} */ (doc.activeElement)?.blur(); await quiet(); },
    async choose(/** @type {string} */ id) { editor.focusBlock(id); await quiet(); },
    async press(/** @type {string} */ label) {
      await it.leave();
      /** @type {HTMLElement} */ ([...doc.querySelectorAll(`ui-button[aria-label="${label}"] [data-slot=button]`)]
        .find((each) => !each.closest('[hidden]'))).click();
      await quiet();
    },
    /** The author types in a field, and leaves it. */
    async write(/** @type {string} */ label, /** @type {string} */ value) {
      input(label).focus();
      input(label).value = value;
      input(label).dispatchEvent(new view.Event('input', { bubbles: true }));
      await quiet();
      await it.leave();
    },
    /** Publish request on a version that has passed its check: what Proof says then. */
    async publishes() {
      editor.setProof({ status: 'pass', rev: editor.rev });
      await it.press('Publish request');
      return doc.querySelector('#proof-next').textContent;
    },
  };
  await it.choose('p1');
  return it;
}

// More about numbers: layout-number-publish.test.mjs.
for (const value of ['0', '9']) {
  test(`Publish request publishes nothing for Column span ${value} that isn’t applied: it ${
    value === '9' ? 'goes in' : 'is named, and stays'}`, async (t) => {
    const me = await page(t), page0 = JSON.stringify(me.editor.section);
    await me.press('Layout');
    const was = me.input('Column span').value;
    await me.write('Column span', value);
    assert.equal(await me.publishes(), '');
    assert.equal(me.input('Column span').value, value);
    assert.equal(JSON.stringify(me.editor.section) === page0, value === '0', 'only one that can be used goes in');
    assert.equal(/Not applied on .*Column span 0/.test(bar()), value === '0', bar());
    await me.settle();
    if (value === '0') await me.write('Column span', was);
    assert.match(await me.publishes(), READY, 'put back, or in the page');
  });
}

test('with a number and a new field, the number goes in first, and the next request asks for the field', async (t) => {
  const me = await page(t);
  await me.write('Field name', 'summ');
  await me.press('Layout');
  await me.write('Column span', '9');
  assert.equal(await me.publishes(), '');
  await me.settle();
  assert.equal(await me.publishes(), FIELD);
});

test('a number that is applied holds back neither Publish request nor leaving', async (t) => {
  const me = await page(t);
  await me.press('Layout');
  await me.write('Column span', '9');
  assert.ok(me.warns());
  await me.press('Apply layout');
  await me.settle();
  assert.equal(me.warns(), false);
  assert.match(await me.publishes(), READY);
});

test('words in Edit paragraph that aren’t applied stop Publish request, until they are given up', async (t) => {
  const me = await page(t);
  await me.press('Edit paragraph');
  await me.write('Paragraph text', 'Mine');
  assert.equal(await me.publishes(), WORDS);
  await me.press('Cancel paragraph');
  assert.match(await me.publishes(), READY);
});

for (const [label, words] of [['Paragraph text', 'x'], ['Link URL', 'https://example.org']]) {
  test(`${label} in Edit paragraph, typed and put back, stops nobody while the form is open`, async (t) => {
    const me = await page(t);
    await me.press('Edit paragraph');
    const was = me.input(label).value;
    await me.write(label, was + words);
    assert.ok(me.warns());
    assert.equal(await me.publishes(), WORDS);
    await me.write(label, was);
    assert.equal(me.warns(), false, 'the old words are back');
    assert.match(await me.publishes(), READY);
    assert.ok(me.input(label), 'the form is still open');
  });
}

test('a new field begun before the page got its last one can still be emptied, and then nothing stops', async (t) => {
  const fields = Array.from({ length: 499 }, (_, i) => ({ name: `f${i}`, title: `Field ${i}`, type: 'image' }));
  const me = await page(t, { fields });
  await me.write('Field name', 'summ');
  await me.choose('h1');
  await me.write('Field name', 'last');
  await me.write('Field title', 'Last');
  await me.press('Add field and fill this block');
  await me.settle();
  assert.equal(me.editor.fields.length, 500);
  assert.equal(await me.publishes(), FIELD);
  await me.choose('p1');
  assert.deepEqual([me.input('Field name').value, me.input('Field name').disabled], ['summ', false]);
  assert.doesNotMatch(doc.querySelector('#field-binding').textContent, /Add a field title/, 'no field can be added');
  await me.write('Field name', '');
  assert.equal(me.warns(), false);
  assert.match(await me.publishes(), READY);
  await me.choose('h1');
  await me.choose('p1');
  assert.ok(me.input('Field name').disabled, 'empty, it is shut as before');
});

for (const label of ['Field title', 'Field name']) {
  test(`${label} half-written: leaving asks, and Publish request says what to do first`, async (t) => {
    const me = await page(t);
    assert.equal(me.warns(), false);
    await me.write(label, 'Summ');
    assert.ok(me.warns(), 'leaving asks');
    assert.equal(await me.publishes(), FIELD);
    await me.choose('h1');
    assert.ok(me.warns(), 'also while it waits at another block');
    await me.choose('p1');
    assert.equal(me.input(label).value, 'Summ');
    for (const empty of ['  ', '']) {
      await me.write(label, empty);
      assert.equal(me.warns(), false, 'empty, it asks nothing');
    }
    assert.match(await me.publishes(), READY);
  });
}

test('a new field that is added asks nothing', async (t) => {
  const me = await page(t);
  await me.write('Field name', 'summ');
  await me.write('Field title', 'Summary');
  await me.press('Add field and fill this block');
  assert.equal(me.editor.section.blocks.find((/** @type {any} */ { id }) => id === 'p1').binding?.field, 'summ');
  await me.settle();
  assert.equal(me.warns(), false);
});

test('a new field that is named as gone with its block asks nothing more', async (t) => {
  const me = await page(t);
  await me.write('Field name', 'summ');
  await me.press('Delete block');
  await me.settle();
  assert.equal(me.warns(), false);
});
