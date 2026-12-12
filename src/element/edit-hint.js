// While a heading's or paragraph's words are open on the canvas, the key note says how the edit ends. Without it a
// first visit presses Enter in a paragraph, gets a new line, and has nothing that says how to finish. The words go
// once focus leaves the box: the edit ended, or the author moved on.
import { sayKey } from './key-note.js';

const NOTE = 'agility-key-note';

/** How a box ends: Enter for a heading, Cmd or Ctrl+Enter for a paragraph, whose Enter starts a new line.
 * @param {boolean} multiline @param {string} platform */
export function editHintText(multiline, platform) {
  if (!multiline) return 'Enter saves your words, Esc cancels.';
  const mod = /mac|iphone|ipad/i.test(platform) ? '⌘' : 'Ctrl+';
  return `${mod}Enter saves your words, Enter starts a new line, Esc cancels.`;
}

/** Says how `box`, just opened on `canvas`, ends; takes the words back once focus leaves it.
 * @param {HTMLElement} canvas @param {HTMLTextAreaElement} box @param {boolean} multiline */
export function showEditHint(canvas, box, multiline) {
  const text = editHintText(multiline, canvas.ownerDocument.defaultView?.navigator?.platform ?? '');
  sayKey(canvas, text);
  const done = (/** @type {Event} */ ev) => {
    if (ev.type === 'focusin' && ev.target === box) return;
    canvas.removeEventListener('focusin', done);
    box.removeEventListener('blur', done);
    const note = [...canvas.parentElement?.children ?? []].find((el) => el.getAttribute('data-slot') === NOTE);
    if (note?.textContent === text) sayKey(canvas, '');
  };
  canvas.addEventListener('focusin', done);
  box.addEventListener('blur', done);
}
