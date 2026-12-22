// The note has one fixed place, the last thing in the bar. It used to look for a free spot over the page, and with none
// free it covered words, buttons or what the page says about saving.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { sayKey, syncKeyNote } from './key-note.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

function open() {
  const { window } = new JSDOM('<main><div data-slot="agility-bar"><a>Undo</a></div>'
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
    assert.match(place.style.minHeight, /^clamp\(1\.25rem,/);
    sayKey(canvas, 'Row 5, column 1.');
    assert.deepEqual([note.style.position, note.style.top], ['', ''], 'it goes nowhere to speak');
    sayKey(canvas, 'Row 6, column 1.');
    assert.equal(window.document.querySelectorAll('[data-slot="agility-said"]').length, 1);
    assert.equal(note.textContent, 'Row 6, column 1.');
  } finally { window.close(); }
});

/** A window where a line holds `letters` letters. @param {any} window @param {number} letters @param {boolean} touch */
function lines(window, letters, touch = false) {
  window.matchMedia = (/** @type {string} */ query) => ({ matches: touch && query === '(hover: none)' });
  const real = window.getComputedStyle.bind(window);
  window.getComputedStyle = (/** @type {Element} */ node) => node.getAttribute('data-slot') === 'agility-said'
    ? { minHeight: '20px' } : real(node);
  Object.defineProperty(window.HTMLElement.prototype, 'offsetHeight', { get() {
    return 20 * Math.ceil((this.dataset.said ?? this.textContent).length / letters);
  } });
}

test('too long, a name is cut first, then the short sentence stands for it, and nothing else is ever cut', () => {
  const { window, canvas, note } = open();
  try {
    const text = 'Moved Heading “Warm water from the harbour”. Block 2 of 5. The phone page follows.';
    const short = 'Moved to block 2 of 5, phone page too.';
    const shown = () => note.dataset.said ?? note.textContent;
    lines(window, 100);
    sayKey(canvas, text, { short });
    assert.equal(shown(), text);
    lines(window, 70);
    sayKey(canvas, text, { short });
    assert.equal(shown(), 'Moved Heading “Warm water…”. Block 2 of 5. The phone page follows.');
    lines(window, 50);
    sayKey(canvas, text, { short });
    assert.equal(shown(), short);
    assert.equal(note.textContent, text, 'a screen reader gets the whole sentence');
    lines(window, 20);
    sayKey(canvas, text, { short });
    assert.equal(shown(), short, 'on more lines rather than cut');
    sayKey(canvas, 'Could not add Quote. The server said no.');
    assert.equal(shown(), 'Could not add Quote. The server said no.');
  } finally { window.close(); }
});

test('a touch screen gets no advice about keys, also where there is room', () => {
  for (const touch of [true, false]) {
    const { window, canvas, note } = open();
    try {
      lines(window, 200, touch);
      const text = '2 blocks selected. Alt+Up or Alt+Down moves them together.';
      sayKey(canvas, text, { short: '2 blocks selected.', keys: true });
      // Nor does a screen reader that comes upon it: the words for touch are all there is.
      const words = touch ? '2 blocks selected.' : text;
      assert.deepEqual([note.dataset.said ?? note.textContent, note.textContent], [words, words]);
    } finally { window.close(); }
  }
});
