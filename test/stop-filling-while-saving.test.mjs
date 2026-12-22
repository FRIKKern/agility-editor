// "Stop filling this block" pressed around a save's answer, on Agility's own page: the step is taken at once and it is
// what the page and the server have afterwards, also when the answer is slow or the save fails.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mountBindingPanel } from '../src/chrome/binding-mount.js';
import { own, quiet, view } from '../test-support/held-saves.mjs';

// As the page mounts it (src/element/standalone.js).
const PANEL = { id: 'binding', mount({ editor, details, setFields, onBusy }) {
  const binding = mountBindingPanel(editor, details, { onFields: setFields });
  onBusy((/** @type {boolean} */ busy) => busy ? binding.sync() : binding.setFields(editor.fields ?? []));
  return binding.load;
} };

/** p1 is filled from Summary, and that save waits for its answer. @param {any} t */
async function filling(t) {
  const page = await own(t, [/** @type {any} */ (PANEL)]);
  const panel = view.document.querySelector('#field-binding');
  const button = (/** @type {string} */ name) => /** @type {any} */ (
    panel.querySelector(`ui-button[aria-label="${name}"] [data-slot=button]`));
  const bound = (/** @type {any} */ section) =>
    section.blocks.find((/** @type {any} */ { id }) => id === 'p1').binding?.field;
  page.editor.select(['p1']);
  for (const [label, value] of [['Field name', 'summary'], ['Field title', 'Summary']]) {
    const input = /** @type {any} */ (panel.querySelector(`input[aria-label="${label}"]`));
    input.value = value;
    input.dispatchEvent(new view.Event('input', { bubbles: true }));
  }
  button('Add field and fill this block').click();
  assert.equal(bound(page.editor.section), 'summary');
  const stop = () => {
    const press = button('Stop filling this block');
    assert.equal(press.hasAttribute('data-disabled'), false, 'the button can be pressed');
    press.click();
    assert.equal(bound(page.editor.section), undefined, 'the step is taken at once');
  };
  const stopped = () => {
    assert.equal(bound(page.editor.section), undefined, 'on the page');
    assert.equal(bound(page.stored()), undefined, 'and stored');
    assert.match(panel.querySelector('[data-slot=agility-current-binding]').textContent, /not filled from a field$/);
    assert.equal(page.unsaved(), false);
  };
  return { page, stop, stopped, bound };
}

test('pressed before the save has its answer, however slow', async (t) => {
  const { page, stop, stopped, bound } = await filling(t);
  await quiet();
  assert.equal(page.waiting(), 1);
  stop();
  await new Promise((done) => { setTimeout(done, 300); });
  assert.equal(bound(page.editor.section), undefined);
  await page.settle();
  stopped();
});

test('pressed at each step of the answer', async (t) => {
  for (let ticks = 0; ticks <= 24; ticks++) await t.test(`${ticks} ticks in`, async (one) => {
    const { page, stop, stopped } = await filling(one);
    await quiet();
    const answered = page.answer();
    for (let i = 0; i < ticks; i++) await undefined;
    stop();
    await answered;
    await page.settle();
    stopped();
  });
});

for (const how of ['500', 'lost']) for (const when of ['before', 'after']) {
  test(`pressed ${when} a save that fails (${how}), and saved by Retry`, async (t) => {
    const { page, stop, stopped, bound } = await filling(t);
    await quiet();
    page.fail(how);
    if (when === 'before') stop();
    await page.answer();
    assert.equal(page.unsaved(), true);
    if (when === 'after') stop();
    await page.settle();
    assert.equal(bound(page.editor.section), undefined, 'a failed save takes nothing back');
    page.fail('');
    view.document.querySelector('#retry-save').dispatchEvent(new view.Event('action'));
    await page.settle();
    stopped();
  });
}
