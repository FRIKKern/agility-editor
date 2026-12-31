import { equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { placeKept } from '../src/canvas/caret-at.js';
import { cleanText } from '../src/canvas/clean-text.js';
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

function type(box, value, inputType = 'insertText') {
  box.value = value;
  box.dispatchEvent(new view.InputEvent('input', { bubbles: true, inputType }));
}

async function press(key) {
  doc.activeElement.dispatchEvent(new view.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  await quiet();
}

async function heading(editor) {
  editor.focusBlock('top');
  await quiet();
  await press('Enter');
  equal(doc.activeElement.localName, 'textarea');
  return doc.activeElement;
}

test('changing just the spaces in a heading is an edit', async () => {
  const section = pageWith(), before = 'Deux mots !', after = 'Deux\u00a0mots\u202f!';
  section.blocks[0].heading = before;
  const editor = open(section);
  type(await heading(editor), after);
  await press('Enter');
  equal(editor.section.blocks[0].heading, after);
  ok(editor.undo());
  equal(editor.section.blocks[0].heading, before);
});

test('a pasted tab and no-break space at the end are gone when the heading opens again', async () => {
  const editor = open(pageWith());
  type(await heading(editor), 'Paris\t\u00a0', 'insertFromPaste');
  await press('Escape');
  equal(editor.section.blocks[0].heading, 'Paris');
  equal((await heading(editor)).value, 'Paris');
  await press('Escape');
  ok(editor.undo());
  equal(editor.section.blocks[0].heading, 'Top', 'opening and closing made no second edit');
});

test('both kinds of no-break space go at either end, including beside other blanks', () => {
  for (const space of ['\u00a0', '\u202f']) {
    equal(cleanText(space + 'Paris', false), 'Paris');
    equal(cleanText('Paris' + space, false), 'Paris');
    equal(cleanText(' \n' + space + '\tParis ' + space + '\n', false), 'Paris');
    equal(cleanText(space + '\t' + space, false), '');
  }
});

test('mixed spaces between words survive a second cleaning and keep the caret among them', () => {
  const mixed = 'Paris  \u00a0 \u202f  Lyon', raw = '\u00a0' + mixed + '\t\n  Nice\u202f';
  const once = cleanText(raw, false);
  equal(once, mixed + ' Nice');
  equal(cleanText(once, false), once);
  for (let at = 0; at <= mixed.length; at++) equal(placeKept(raw, at + 1, once, false), at);
  equal(placeKept(raw, raw.indexOf('Nice'), once, false), mixed.length + 1);
  equal(placeKept(raw, raw.length, once, false), once.length);
});

test('closing an untouched heading while its replacement waits to be drawn keeps the new words', async () => {
  const section = pageWith();
  section.blocks[0].heading = 'Paris\t\nLyon\u00a0!';
  const editor = open(section), box = await heading(editor);
  box.dispatchEvent(new view.Event('compositionstart', { bubbles: true }));
  ok(editor.apply({ op: 'patch-block', id: 'top', set: { heading: 'Nice' } }, 'Changed'));
  await quiet();
  equal(box.value, section.blocks[0].heading);
  box.dispatchEvent(new view.Event('compositionend', { bubbles: true }));
  await press('Escape');
  equal(editor.querySelector('[data-slot=agility-text]'), null);
  equal(editor.section.blocks[0].heading, 'Nice');
});

test('Comments keeps the accent in the short name and the full name at forty characters', () => {
  const { panel, sync } = createCommentsPanel(doc, { onSelectBlock() {}, onAddComment() {} });
  const start = 'Le train ' + 'e\u0300'.repeat(30); // 39 letters, and no space near the cut
  for (const [text, label] of [[start + 'te', start + '…'], [start + 't', start + 't']]) {
    const section = pageWith({ id: 'p', type: 'paragraph', text });
    sync({ section, selectedIds: ['p'], comments: [{ id: 'c', body: 'When?', anchor: { kind: 'block', blockId: 'p' } }] });
    const pick = panel.querySelector('li span[aria-label^=Select]');
    equal(pick.getAttribute('aria-label'), 'Select block “' + label + '”');
    equal(pick.title, 'Select block “' + text + '”');
    equal(panel.querySelector('ui-field-description').textContent, 'Commenting on “' + label + '”');
  }
});
