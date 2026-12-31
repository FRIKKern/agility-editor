// An app sets a contract the editor doesn't support, and then one it does. The page is locked in between, and the
// buttons for the chosen block work again at once.
import { deepEqual, equal, ok } from 'node:assert/strict';
import test from 'node:test';
import { mountAgilityEditor } from '@agility/editor';
import { initialPage } from '../test-support/field-flow-service.mjs';
import { quiet, view } from '../test-support/held-saves.mjs';

const doc = view.document, BACK = /** @type {const} */ (['0.2', '0.1', null]);
const FORM = 'textarea[aria-label="Paragraph text"]';

/** @param {import('node:test').TestContext} t */
async function paragraph(t) {
  const host = doc.createElement('main');
  doc.body.replaceChildren(host);
  const app = await mountAgilityEditor(host, { section: initialPage().sections[0] });
  t.after(app.destroy);
  const editor = /** @type {any} */ (app.editor);
  editor.focusBlock('p1');
  await quiet();
  const button = (/** @type {string} */ label) => /** @type {HTMLElement} */ (
    host.querySelector(`ui-button[aria-label="${label}"] [data-slot=button]`));
  return { host, editor, button,
    contract: async (/** @type {string | null} */ now) => {
      if (now === null) editor.removeAttribute('contract');
      else editor.setAttribute('contract', now);
      await quiet();
    },
    /** Whether each is off, as it looks and as a press meets it. */
    off: () => ['Edit paragraph', 'Lead paragraph'].flatMap((label) =>
      [button(label).closest('ui-button')?.hasAttribute('disabled'), button(label).hasAttribute('data-disabled')]),
    /** Types in a box, with a part of it chosen. @param {string} label */
    type(label) {
      const box = /** @type {HTMLInputElement} */ (host.querySelector(`:is(input, textarea)[aria-label="${label}"]`));
      box.focus();
      box.value = 'chapter';
      box.dispatchEvent(new view.Event('input', { bubbles: true }));
      box.setSelectionRange(2, 5);
      return () => deepEqual([doc.activeElement === box, box.isConnected, box.disabled, box.readOnly, box.value,
        box.selectionStart, box.selectionEnd], [true, true, false, false, 'chapter', 2, 5]);
    } };
}
const ON = [false, false, false, false], OFF = [true, true, true, true];

for (const back of BACK) {
  const name = back ?? 'none';
  test(`after an unsupported contract, ${name} gives the chosen paragraph its buttons back`, async (t) => {
    const { editor, host, button, contract, off } = await paragraph(t);
    let chosen = 0;
    editor.addEventListener('bp-agility:select', () => { chosen++; });
    deepEqual(off(), ON);
    await contract('9.9');
    deepEqual(off(), OFF);
    button('Edit paragraph').click();
    equal(editor.querySelector(FORM), null);
    await contract(back);
    deepEqual(off(), ON);
    deepEqual([editor.selected, chosen], [['p1'], 0]);
    const field = /** @type {HTMLInputElement} */ (host.querySelector('input[aria-label="Field name"]'));
    equal(field.disabled, false);
    button('Edit paragraph').click();
    equal(/** @type {any} */ (doc.activeElement).value, 'Another paragraph');
  });

  test(`after an open form and an unsupported contract, ${name} gives the buttons back`, async (t) => {
    const { button, contract, off, type } = await paragraph(t);
    button('Edit paragraph').click();
    const stands = type('Paragraph text');
    await contract('9.9');
    stands();
    await contract(back);
    stands();
    deepEqual(off(), ON);
  });
}

for (const label of ['Field name', 'Paragraph text']) {
  test(`the chosen paragraph has its buttons under each supported contract, from ${label}`, async (t) => {
    const { button, contract, off, type } = await paragraph(t);
    if (label === 'Paragraph text') button('Edit paragraph').click();
    const stands = type(label);
    for (const next of ['0.2', '0.1', '0.2', null]) {
      await contract(next);
      stands();
      deepEqual(off(), ON);
    }
  });
}

test('an app that locks the page too keeps the buttons off when the contract is supported again', async (t) => {
  const { editor, contract, off } = await paragraph(t);
  await contract('9.9');
  editor.readOnly = true;
  await contract('0.1');
  deepEqual(off(), OFF);
  editor.readOnly = false;
  await quiet();
  ok(!editor.readOnly);
  deepEqual(off(), ON);
});
