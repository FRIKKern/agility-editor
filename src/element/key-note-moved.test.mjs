// The note has one fixed place, the last thing in the bar. It used to look for a free spot over the page, and with none
// free it covered words, buttons or what the page says about saving.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { sayKey, syncKeyNote } from './key-note.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

function open() {
  const { window } = new JSDOM('<main><div data-slot="agility-bar"><button>Undo</button></div>'
    + '<div data-slot="agility-canvas" tabindex="0"></div></main>');
  const { document } = window, find = (/** @type {string} */ slot) => /** @type {HTMLElement} */ (
    document.querySelector(`[data-slot="${slot}"]`));
  const canvas = find('agility-canvas');
  syncKeyNote(canvas, ['p1']);
  return { window, canvas, find, note: find('agility-key-note') };
}

test('the note is in the bar, after its buttons, with its height kept before it speaks', () => {
  const { window, canvas, find, note } = open();
  try {
    const place = find('agility-said');
    assert.ok(find('agility-bar').lastElementChild === place && place.contains(note));
    assert.equal(place.style.minHeight, '1.25rem');
    sayKey(canvas, 'Row 5, column 1.');
    assert.deepEqual([note.style.position, note.style.top], ['', ''], 'it goes nowhere to speak');
    sayKey(canvas, 'Row 6, column 1.');
    assert.equal(window.document.querySelectorAll('[data-slot="agility-said"]').length, 1);
    assert.equal(note.textContent, 'Row 6, column 1.');
  } finally { window.close(); }
});

test('on one line a block’s name is cut first, and the whole sentence stays for a screen reader', () => {
  const { window, canvas, note } = open();
  try {
    for (const name of ['Warm water from the harbour', 'She said “no” to Alt']) {
      const text = `Moved Heading “${name}”. Block 2 of 5. The phone page follows.`;
      sayKey(canvas, text);
      assert.equal(note.textContent, text);
      const parts = [...note.children].map((part) => /** @type {HTMLElement} */ (part));
      assert.deepEqual(parts.map((part) => part.textContent),
        ['Moved Heading “', name, '”. Block 2 of 5. The phone page follows.']);
      assert.deepEqual(parts.map((part) => part.style.flexShrink), ['0', '1000', '1']);
    }
    sayKey(canvas, 'Enter saves. Esc cancels.');
    assert.equal(note.children.length, 1, 'a sentence without a name is one part, cut at its end');
    sayKey(canvas, '');
    assert.deepEqual([note.textContent, note.children.length], ['', 0]);
  } finally { window.close(); }
});
