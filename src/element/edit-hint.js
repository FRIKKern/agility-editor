// The key note describes the current text box and disappears when editing ends.
import { sayKey } from './key-note.js';

const NOTE = 'agility-key-note';

/** @param {boolean} multiline @param {string} platform */
export function editHintText(multiline, platform, paragraph = false) {
  if (!multiline) return 'Enter or Esc saves your words.';
  const mod = /mac|iphone|ipad/i.test(platform) ? '⌘' : 'Ctrl+';
  if (paragraph) return `Esc or ${mod}Enter saves. Enter at the end adds a paragraph. Shift+Enter adds a line.`;
  return `${mod}Enter saves your words. Esc saves too. Enter adds a line.`;
}

/** Says how `box`, just opened on `canvas`, ends; takes the words back once focus leaves it.
 * @param {HTMLElement} canvas @param {HTMLTextAreaElement} box @param {boolean} multiline */
export function showEditHint(canvas, box, multiline, paragraph = false) {
  const text = editHintText(multiline, canvas.ownerDocument.defaultView?.navigator?.platform ?? '', paragraph);
  box.setAttribute('aria-description', text);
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
