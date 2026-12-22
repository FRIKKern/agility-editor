// The key note describes the current text box and disappears when editing ends.
import { sayKey } from './key-note.js';

const NOTE = 'agility-key-note';
const apple = (/** @type {string} */ platform) => /mac|iphone|ipad/i.test(platform);

export function backspaceHint(/** @type {string} */ platform) {
  return `Block kept. Press ${apple(platform) ? 'Fn+Delete' : 'Delete'} to remove it.`;
}

/** @param {boolean} multiline @param {string} platform */
export function editHintText(multiline, platform, paragraph = false, title = false) {
  if (title) return 'Enter saves and goes to the first paragraph below. Esc saves here.';
  if (!multiline) return 'Enter or Esc saves your words.';
  const mod = apple(platform) ? '⌘' : 'Ctrl+';
  if (paragraph) return `Esc or ${mod}Enter saves. Enter splits or adds a paragraph. Shift+Enter adds a line.`;
  return `${mod}Enter saves your words. Esc saves too. Enter adds a line.`;
}

/** @type {WeakMap<HTMLElement, string>} */ const added = new WeakMap();
/** Words the next hint starts with: what + Block added. @param {HTMLElement} canvas @param {string} words */
export const noteAdded = (canvas, words) => { added.set(canvas, words); };

/** Says how `box`, just opened on `canvas`, ends; takes the words back once focus leaves it.
 * @param {HTMLElement} canvas @param {HTMLElement} box @param {boolean} multiline */
export function showEditHint(canvas, box, multiline, paragraph = false, title = false, cancel = false) {
  const platform = canvas.ownerDocument.defaultView?.navigator?.platform ?? '';
  const ends = cancel ? 'Enter saves. Esc cancels.' : editHintText(multiline, platform, paragraph, title);
  const text = [added.get(canvas), ends].filter(Boolean).join(' ');
  box.setAttribute('aria-description', text);
  sayWhile(canvas, box, text);
}

/** Shows `text` by the canvas until focus leaves `box`. With no box it stays until another block is selected.
 * @param {HTMLElement} canvas @param {Element | null} box @param {string} text */
export function sayWhile(canvas, box, text) {
  sayKey(canvas, text);
  if (!box) return;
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
