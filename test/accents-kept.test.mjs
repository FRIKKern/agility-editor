import { equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { createCommentsPanel } from '../src/chrome/comments-panel.js';
import { quiet, view } from '../test-support/held-saves.mjs';
import { pageWith } from '../test-support/old-words.mjs';

const doc = view.document;
function open(section) {
  const editor = doc.createElement('bp-agility');
  doc.body.replaceChildren(editor);
  editor.section = section;
  return editor;
}

function type(box, value) {
  box.value = value;
  box.dispatchEvent(new view.Event('input', { bubbles: true }));
}

test('changing just the spaces in a heading is an edit', async () => {
  const section = pageWith(), before = 'Deux mots !', after = 'Deux\u00a0mots\u202f!';
  section.blocks[0].heading = before;
  const editor = open(section);
  const enter = () => doc.activeElement.dispatchEvent(new view.KeyboardEvent('keydown', { key: 'Enter',
    bubbles: true, cancelable: true }));
  editor.focusBlock('top');
  await quiet();
  enter();
  await quiet();
  equal(doc.activeElement.localName, 'textarea');
  type(doc.activeElement, after);
  enter();
  await quiet();
  equal(editor.section.blocks[0].heading, after);
  ok(editor.undo());
  equal(editor.section.blocks[0].heading, before);
});

test('Comments keeps the accent in the short name and the full name at forty characters', () => {
  const { panel, sync } = createCommentsPanel(doc, { onSelectBlock() {}, onAddComment() {} });
  const start = 'Le prochain train pour Paris part de Se\u0300';
  for (const [text, label] of [[start + 'te', start + '…'], [start + 't', start + 't']]) {
    const section = pageWith({ id: 'p', type: 'paragraph', text });
    sync({ section, selectedIds: ['p'], comments: [{ id: 'c', body: 'When?', anchor: { kind: 'block', blockId: 'p' } }] });
    const pick = panel.querySelector('li span[aria-label^=Select]');
    equal(pick.getAttribute('aria-label'), 'Select block “' + label + '”');
    equal(pick.title, 'Select block “' + text + '”');
    equal(panel.querySelector('ui-field-description').textContent, 'Commenting on “' + label + '”');
  }
});
