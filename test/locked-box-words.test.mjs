import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { mountBlockInspector } from '../src/chrome/block-inspector-row.js';
import { quiet, view } from '../test-support/held-saves.mjs';
import { pageWith } from '../test-support/old-words.mjs';

const { document: doc } = view;

async function open(type, city, fallback) {
  const editor = doc.createElement('bp-agility'), inspector = doc.createElement('aside');
  doc.body.replaceChildren(editor, inspector);
  const list = type === 'list', label = list ? 'Items' : 'Intro';
  const binding = { field: 'city', mode: 'text', ...fallback && { fallback } };
  const section = pageWith({ id: 'b', type, binding, ...list ? { items: ['Stored'] }
    : { questions: [{ id: 'q', type: 'text', prompt: 'When?' }] } });
  editor.section = structuredClone(section);
  editor.fields = [{ name: 'city', title: 'City', type: 'text' }];
  editor.values = { city };
  mountBlockInspector({ doc, editor, inspector, getDraft: () => undefined });
  editor.select(['b']);
  await quiet();
  function check(expected) {
    const block = editor.querySelector('[data-block-id=b]');
    const drawn = list ? block.querySelector('p').textContent
      : block.querySelector('[data-slot=agility-form] > p:first-child')?.textContent ?? '';
    equal(drawn, expected, 'canvas');
    const box = inspector.querySelector(`textarea[aria-label="${label}"]`);
    ok(box.readOnly && !box.closest('[hidden]'));
    deepEqual(editor.section, section);
    equal(box.value, drawn, label);
    equal(block.querySelector('b'), null);
  }
  return { editor, check };
}

for (const type of ['list', 'form']) {
  test(`${type} shows the field before its fallback and follows edits and Undo`, async () => {
    const { editor, check } = await open(type, null, 'York');
    check('York');
    ok(editor.apply({ op: 'field-value', id: 'b', name: 'city', before: { value: null },
      after: { value: '<b>London</b>' } }));
    check('<b>London</b>');
    ok(editor.undo());
    check('York');
    ok(editor.redo());
    check('<b>London</b>');
  });

  test(`${type} follows the app's values while the box is open`, async () => {
    const { editor, check } = await open(type, null);
    check('[City: no value yet]');
    editor.values = { city: 'London' };
    await quiet();
    check('London');
    editor.values = {};
    editor.fields = [];
    await quiet();
    check('[“city”: the document no longer has this field]');
  });

  test(`${type} shows what the canvas makes of a number, a list and an empty string`, async () => {
    for (const city of [0, [{ type: 'text', value: 'Lake' }], '']) {
      const { check } = await open(type, city, 'York');
      check(type === 'list' && city !== '' ? 'List' : '');
    }
  });
}
