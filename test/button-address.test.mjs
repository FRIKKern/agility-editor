import { deepEqual, equal, match, throws } from 'node:assert/strict';
import { test } from 'node:test';
import { renderPageShape } from '../src/canvas/page-render.js';
import { mountBlockInspector } from '../src/chrome/block-inspector-row.js';
import { applyBlockPatch } from '../src/ops/patch-block.js';
import { quiet, view } from '../test-support/held-saves.mjs';
import { pageWith } from '../test-support/old-words.mjs';

async function open(words, binding, value = '/visit', contract = '0.1') {
  const doc = view.document, editor = doc.createElement('bp-agility'), inspector = doc.createElement('aside');
  doc.body.replaceChildren(editor, inspector);
  editor.contract = contract;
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

for (const contract of ['0.1', '0.2']) {
  for (const [key, fallback] of [['label', undefined], ['text', '/map']]) {
    test(`${contract}: a late no keeps the button’s ${key} for another try and one Undo`, async () => {
      const address = fallback ?? '/visit';
      const { editor, text, type, apply, page } = await open({ [key]: 'Go' },
        fallback ? { mode: 'link', fallback } : { mode: 'link' }, fallback ? null : address, contract);
      const before = editor.section;
      let stored = structuredClone(before);
      let refuse;
      editor.accept = () => new Promise((_, reject) => { refuse = () => reject(new Error('No room')); });
      type('Boxes');
      apply();
      await quiet();
      editor.select(['last']);
      await quiet();
      refuse();
      await quiet();
      editor.select(['b']);
      await quiet();
      deepEqual(page(), ['Go', address]);
      equal(text.value, 'Boxes');
      match(note(text), /not applied/i);

      let rev = 0;
      editor.accept = async ops => {
        for (const { id, patch, set } of JSON.parse(JSON.stringify(ops)))
          stored = applyBlockPatch(stored, { op: 'patch-block', id, set: patch ?? set }).section;
        return { rev: String(++rev), field_revs: {} };
      };
      apply();
      await quiet();
      equal(note(text), '');
      deepEqual(page(), ['Boxes', address]);
      equal(stored.blocks[1][key], 'Boxes');
      equal(editor.undo(), true);
      await quiet();
      deepEqual(stored, before);
      deepEqual(editor.section, before);
      deepEqual(page(), ['Go', address]);
    });
  }

  test(`${contract}: a title alone has no Link text that Undo could put back over JSON`, async () => {
    const { editor, text, url, page } = await open({ title: 'Walk' }, { mode: 'link' }, '/visit', contract);
    editor.accept = async () => ({ rev: '2', field_revs: {} });
    deepEqual(page(), ['Walk', '/visit']);
    deepEqual([text.value, text.readOnly, url.readOnly], ['Walk', true, true]);
    equal(note(text), 'Link text can’t be changed here.');
  });
}

test('a refusal while Link text is still open says what happened until the author writes again', async () => {
  const { editor, text, type, apply } = await open({ label: 'Go' }, {});
  let refuse;
  editor.accept = () => new Promise((_, reject) => { refuse = () => reject(new Error('No room')); });
  type('Boxes');
  apply();
  await quiet();
  refuse();
  await quiet();
  equal(text.value, 'Boxes');
  match(note(text), /not applied/i);
  type('Bags');
  equal(note(text), '');
});

test('a fallback address still needs every word slot to take its old value back', async () => {
  for (const words of [{ title: 'Walk', label: '' }, { title: 'Walk', label: null }, { text: ' ' },
    { text: 'Go', label: [{ type: 'text', text: 'Go' }] }]) {
    const { text, url } = await open(words, { mode: 'link', fallback: '/map' }, null);
    deepEqual([text.readOnly, url.readOnly, url.value], [true, true, '/map'], JSON.stringify(words));
    equal(note(text), 'Link text can’t be changed here.');
  }
});
