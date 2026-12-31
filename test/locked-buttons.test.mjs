import { deepEqual, equal, ok } from 'node:assert/strict';
import test from 'node:test';
import { mountAgilityEditor } from '@agility/editor';
import { initialPage } from '../test-support/field-flow-service.mjs';
import { view } from '../test-support/held-saves.mjs';

const doc = view.document;
async function paragraph(t) {
  const host = doc.createElement('main');
  doc.body.replaceChildren(host);
  const app = await mountAgilityEditor(host, { section: initialPage().sections[0] });
  t.after(app.destroy);
  const { editor } = app;
  editor.focusBlock('p1');
  const button = label => host.querySelector(`ui-button[aria-label="${label}"] [data-slot=button]`);
  return { host, editor, button };
}

for (const label of ['Edit paragraph', 'Lead paragraph']) {
  test(`an app locks and unlocks ${label} without changing the selection`, async t => {
    const { editor, button } = await paragraph(t);
    const block = doc.activeElement, slot = button(label), host = slot.closest('ui-button');
    equal(block.closest('[data-block-id]')?.dataset.blockId, 'p1');
    ok(!slot.closest('[hidden]'));
    const state = () => [host.hasAttribute('disabled'), slot.hasAttribute('data-disabled')];
    deepEqual(state(), [false, false]);
    editor.readOnly = true;
    await Promise.resolve();
    deepEqual(state(), [true, true]);
    slot.click();
    equal(doc.activeElement, block);
    equal(editor.querySelector('textarea[aria-label="Paragraph text"]'), null);
    equal(editor.section.blocks[1].tone, undefined);
    editor.readOnly = false;
    await Promise.resolve();
    equal(doc.activeElement, block);
    deepEqual(state(), [false, false]);
    slot.click();
    if (label === 'Lead paragraph') equal(editor.section.blocks[1].tone, 'lead');
    else equal(doc.activeElement.value, 'Another paragraph');
  });
}

for (const label of ['Field name', 'Paragraph text']) {
  test(`a lock leaves the words and caret in ${label}`, async t => {
    const { editor, host, button } = await paragraph(t);
    if (label === 'Paragraph text') button('Edit paragraph').click();
    const box = host.querySelector(`:is(input, textarea)[aria-label="${label}"]`);
    box.focus();
    box.value = 'chapter';
    box.dispatchEvent(new view.Event('input', { bubbles: true }));
    box.setSelectionRange(2, 5);
    for (const on of [true, false]) {
      editor.readOnly = on;
      await Promise.resolve();
      equal(doc.activeElement, box);
      deepEqual([box.disabled, box.value, box.selectionStart, box.selectionEnd], [false, 'chapter', 2, 5]);
    }
  });
}
