// The words a text box on the canvas shows while it is open: how it ends, in the key note, gone once focus moves on.
import { equal } from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { backspaceHint, editHintText, showEditHint, TAP_SAVES } from './edit-hint.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

test('Backspace names the forward delete key on this platform', () => {
  equal(backspaceHint('MacIntel'), 'Block kept. Press Fn+Delete to remove it.');
  equal(backspaceHint('Win32'), 'Block kept. Press Delete to remove it.');
});

test('a heading ends on Enter; a paragraph on Cmd+Enter on a Mac and Ctrl+Enter elsewhere', () => {
  equal(editHintText(false, 'MacIntel'), 'Enter or Esc saves your words.');
  equal(editHintText(false, 'MacIntel', false, 'heading'),
    'Enter saves and goes on below. Esc saves.');
  equal(editHintText(true, 'MacIntel'), '⌘Enter saves your words. Esc saves too. Enter adds a line.');
  for (const [platform, key] of [['MacIntel', '⌘'], ['Win32', 'Ctrl+']]) {
    equal(editHintText(true, platform, true), `Esc or ${key}Enter saves. Enter splits or adds a paragraph. `
      + 'Shift+Enter adds a line.');
  }
  equal(editHintText(true, 'Win32'), 'Ctrl+Enter saves your words. Esc saves too. Enter adds a line.');
});

test('the key note says how the open box ends, and empties once focus leaves the box', () => {
  // The box stands in for the text box: anything focusable inside a block.
  const { document: doc } = new JSDOM('<main><div id="canvas"><div id="a" tabindex="0"><p id="box" tabindex="0"></p>'
    + '</div><div id="b" tabindex="0"></div></div></main>').window;
  const canvas = /** @type {HTMLElement} */ (doc.getElementById('canvas'));
  const box = /** @type {HTMLTextAreaElement} */ (/** @type {unknown} */ (doc.getElementById('box')));
  box.focus();
  showEditHint(canvas, box, true);
  const note = () => doc.querySelector('main > [data-slot=agility-key-note]')?.textContent;
  equal(note(), editHintText(true, doc.defaultView?.navigator.platform ?? ''));
  box.focus();
  equal(note(), editHintText(true, doc.defaultView?.navigator.platform ?? ''), 'focus in the box keeps it');
  doc.getElementById('b')?.focus();
  equal(note(), '', 'focus on a block, as when the edit ends');
});

test('by touch it says to tap outside, in the box\'s description too, which follows what the author uses', () => {
  const { window } = new JSDOM('<main><div id="canvas"><p id="box" tabindex="0"></p><p id="b" tabindex="0"></p></div>'
    + '</main>'), { document: doc } = window;
  const [canvas, box, other] = ['canvas', 'box', 'b'].map((id) => /** @type {any} */ (doc.getElementById(id)));
  const use = (/** @type {string} */ type, /** @type {object} */ how) =>
    doc.body.dispatchEvent(Object.assign(new window.Event(type, { bubbles: true }), how));
  const described = () => box.getAttribute('aria-description');
  const note = () => doc.querySelector('[data-slot=agility-key-note]')?.textContent;
  const keys = editHintText(true, window.navigator.platform);
  box.focus();
  showEditHint(canvas, box, true);
  equal(described(), keys);
  use('pointerdown', { pointerType: 'touch' });
  equal(described(), TAP_SAVES);
  showEditHint(canvas, box, true);
  equal(note(), TAP_SAVES);
  use('keydown', { key: 'Tab' });
  equal(described(), keys);
  other.focus();
  equal(note(), '', 'it goes with the edit, in either words');
  use('pointerdown', { pointerType: 'touch' });
  equal(described(), keys, 'a closed box follows nothing');
});
