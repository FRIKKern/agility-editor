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
  return { app, host, editor, button,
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

const RESET = 'Reset to derived layout', PIN = 'Pin frame';
const number = (host, name) => host.querySelector(`[data-slot=agility-place-inspector] input[name=${name}]`);

for (const back of BACK) {
  test(`Layout works after ${back ?? 'removing the contract'} without choosing the block again`, async (t) => {
    const { host, editor, button, contract } = await paragraph(t);
    editor.frame = 'compact';
    await quiet();
    button('Layout').click();
    const action = back === null ? PIN : RESET;
    if (action === PIN) button(RESET).click();
    editor.select([]);
    await contract('9.9');
    ok(button('Layout').closest('[hidden]'));
    editor.focusBlock('h1');
    await quiet();
    if (button('Layout').getAttribute('aria-expanded') !== 'true') button('Layout').click();
    const off = () => ['row', 'col', 'rowSpan', 'colSpan'].map(name => number(host, name).readOnly);
    deepEqual(off(), OFF);
    equal(button(action).closest('[hidden]'), null);
    equal(button(action).hasAttribute('data-disabled'), true);
    const before = editor.section;
    button(action).click();
    deepEqual(editor.section, before);
    editor.accept = () => ({ rev: '5', field_revs: {} });
    await contract(back);
    deepEqual(editor.selected, ['h1']);
    deepEqual([...off(), button(action).hasAttribute('data-disabled')], [...ON, false]);
    button(action).click();
    await quiet();
    equal(!!editor.section.layout.frames.compact.pin, action === PIN);
  });
}

test('a number typed before the contract changes stays until Apply layout', async (t) => {
  const { host, editor, button, contract } = await paragraph(t);
  editor.frame = 'compact';
  await quiet();
  button('Layout').click();
  const span = number(host, 'colSpan');
  span.focus();
  span.value = '6';
  span.dispatchEvent(new view.Event('input', { bubbles: true }));
  await contract('9.9');
  deepEqual([span.value, span.readOnly, button('Apply layout').hasAttribute('data-disabled')], ['6', true, true]);
  await contract('0.1');
  ok(editor.apply({ op: 'patch-block', id: 'h1', set: { text: 'Clouds' } }, 'Change text'));
  await quiet();
  deepEqual([span.value, span.readOnly, doc.activeElement === span], ['6', false, true]);
  deepEqual(editor.section.layout.frames.compact.places.p1.area, [3, 1, 6, 9]);
  button('Apply layout').click();
  await quiet();
  deepEqual(editor.section.layout.frames.compact.places.p1.area, [3, 1, 6, 7]);
});

test('a new field begun for the chosen block keeps its name when the contract comes back', async (t) => {
  const { contract, type } = await paragraph(t);
  const stands = type('Field name');
  await contract('9.9');
  await contract('0.2');
  stands();
});

async function layout(t) {
  const p = await paragraph(t);
  p.editor.frame = 'compact';
  await quiet();
  p.button('Layout').click();
  const span = number(p.host, 'colSpan');
  return { ...p, span, write() {
    span.focus();
    span.value = '6';
    span.dispatchEvent(new view.Event('input', { bubbles: true }));
  } };
}

for (const name of ['doc-id', 'dataset']) {
  const change = editor => {
    if (name === 'doc-id') editor.docId = 'other';
    else editor.setAttribute(name, 'other');
  };

  for (const back of ['0.2', '0.1']) {
    test(`a span typed after changing ${name} stays for Apply layout under ${back}`, async t => {
      const { editor, app, span, write, contract, button } = await layout(t);
      editor.accept = () => ({ rev: '5', field_revs: {} });
      change(editor);
      await quiet();
      write();
      if (back === '0.1') await contract('9.9');
      await contract(back);
      const apply = button('Apply layout');
      deepEqual([span.value, app.unsaved, apply.hasAttribute('data-disabled')], ['6', true, false]);
      apply.click();
      await quiet();
      deepEqual(editor.section.layout.frames.compact.places.p1.area, [3, 1, 6, 7]);
    });
  }

  test(`a field name typed after changing ${name} stays when the contract comes back`, async t => {
    const { editor, type, contract } = await paragraph(t);
    change(editor);
    await quiet();
    const stands = type('Field name');
    await contract('9.9');
    await contract('0.1');
    stands();
  });
}

for (const next of ['doc-id', 'section']) {
  test(`changing the ${next} leaves the old number and field name behind`, async t => {
    const { editor, host, type, write, app } = await layout(t);
    type('Field name');
    write();
    ok(app.unsaved);
    if (next === 'doc-id') editor.docId = 'other';
    else {
      editor.section = structuredClone(editor.section);
      editor.focusBlock('p1');
    }
    await quiet();
    const field = host.querySelector('input[aria-label="Field name"]');
    deepEqual([number(host, 'colSpan').value, field.value, app.unsaved], ['8', '', false]);
    deepEqual(editor.section.layout.frames.compact.places.p1.area, [3, 1, 6, 9]);
  });
}
