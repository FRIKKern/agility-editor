import { deepEqual, equal, match, throws } from 'node:assert/strict';
import { test } from 'node:test';
import { renderPageShape } from '../src/canvas/page-render.js';
import { mountBlockInspector } from '../src/chrome/block-inspector-row.js';
import { applyBlockPatch } from '../src/ops/patch-block.js';
import { quiet, view } from '../test-support/held-saves.mjs';
import { pageWith } from '../test-support/old-words.mjs';

async function open(words, binding, value = '/visit') {
  const doc = view.document, editor = doc.createElement('bp-agility'), inspector = doc.createElement('aside');
  doc.body.replaceChildren(editor, inspector);
  editor.section = pageWith({ id: 'b', type: 'action', href: '/old', ...words, binding: { field: 'visit', ...binding } });
  editor.fields = [{ name: 'visit', title: 'Visit', type: binding.mode === 'text' ? 'text' : 'url' }];
  editor.values = { visit: value };
  mountBlockInspector({ doc, editor, inspector, getDraft: () => undefined });
  editor.select(['b']);
  await quiet();
  const text = inspector.querySelector('[aria-label="Link text"]');
  const url = inspector.querySelector('[aria-label="Link URL"]');
  function type(words) {
    text.value = words;
    text.dispatchEvent(new view.Event('input', { bubbles: true }));
  }
  function page() {
    const result = renderPageShape({ id: 'guide', draft: false, updatedAt: null, rev: 'a', sections: [editor.section],
      readingOrder: ['top', 'b', 'last'], fields: editor.fields, values: editor.values });
    equal(result.status, 200);
    const template = doc.createElement('template');
    template.innerHTML = result.html;
    const link = template.content.querySelector('[data-block=b]');
    return link && [link.textContent, link.getAttribute('href')];
  }
  const apply = () => inspector.querySelector('[aria-label=Apply] [data-slot=button]').click();
  return { editor, text, url, type, page, apply };
}

const note = box => box.closest('ui-field').querySelector('ui-field-description').textContent;

for (const [key, binding] of [['label', {}], ['text', { mode: 'link' }]]) {
  test(`a field supplies the address alone: edit a button's ${key} and undo once`, async () => {
    const { editor, text, url, type, apply, page } = await open({ [key]: 'Go' }, binding);
    const before = editor.section;
    deepEqual(page(), ['Go', '/visit']);
    deepEqual([url.value, url.readOnly], ['/visit', true]);
    match(note(url), /Filled from Visit/);
    throws(() => applyBlockPatch(before, { op: 'patch-block', id: 'b', set: { href: '/other' } }), { code: 'binding' });
    deepEqual([text.value, text.readOnly, note(text)], ['Go', false, '']);
    type('Come in');
    apply();
    await quiet();
    deepEqual(editor.section.blocks[1], { ...before.blocks[1], [key]: 'Come in' });
    deepEqual(page(), ['Come in', '/visit']);
    equal(editor.undo(), true);
    await quiet();
    deepEqual(editor.section, before);
    deepEqual(page(), ['Go', '/visit']);
  });
}

test('unfinished button words return when Undo brings the address back', async () => {
  const { editor, text, type } = await open({ label: 'Go' }, {});
  equal(text.readOnly, false);
  type('Half written');
  editor.apply({ op: 'field-value', id: 'b', name: 'visit', before: { value: '/visit' }, after: { from: 0 } });
  await quiet();
  deepEqual([text.readOnly, text.value], [true, '[Visit: no value yet]']);
  editor.apply({ op: 'patch-block', id: 'last', set: { text: 'End' } });
  await quiet();
  editor.undo();
  await quiet();
  editor.undo();
  await quiet();
  deepEqual([text.readOnly, text.value], [false, 'Half written']);
});

test('words from the field stay locked, and a fallback address leaves the words alone', async () => {
  const filled = await open({ label: 'Go' }, { mode: 'text' }, 'Read');
  deepEqual([filled.text.value, filled.text.readOnly], ['Read', true]);
  throws(() => applyBlockPatch(filled.editor.section,
    { op: 'patch-block', id: 'b', set: { label: 'New' } }), { code: 'binding' });
  const fallback = await open({ label: 'Go' }, { mode: 'link', fallback: '/map' }, null);
  deepEqual([fallback.text.value, fallback.text.readOnly, fallback.url.value, fallback.url.readOnly],
    ['Go', false, '/map', true]);
});
