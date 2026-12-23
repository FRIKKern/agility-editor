// The key note describes the current text box and disappears when editing ends.
import { byTouch } from '../chrome/said-fit.js';
import { sayKey } from './key-note.js';

const NOTE = 'agility-key-note';
const apple = (/** @type {string} */ platform) => /mac|iphone|ipad/i.test(platform);

export function backspaceHint(/** @type {string} */ platform) {
  return `Block kept. Press ${apple(platform) ? 'Fn+Delete' : 'Delete'} to remove it.`;
}

/** @param {boolean} multiline @param {string} platform @param {boolean} [paragraph]
 * @param {boolean | 'heading'} [title] a heading whose Enter goes on below: the article's title, or another */
export function editHintText(multiline, platform, paragraph = false, title = false) {
  if (title === 'heading') return 'Enter saves and goes on below. Esc saves.';
  if (title) return 'Enter saves and goes to the first paragraph below. Esc saves here.';
  if (!multiline) return 'Enter or Esc saves your words.';
  const mod = apple(platform) ? '⌘' : 'Ctrl+';
  if (paragraph) return `Esc or ${mod}Enter saves. Enter splits or adds a paragraph. Shift+Enter adds a line.`;
  return `${mod}Enter saves your words. Esc saves too. Enter adds a line.`;
}

/** The same where there is little room: what saves. On a touch screen, without those keys, a tap outside does.
 * @param {boolean} multiline @param {boolean} paragraph @param {boolean} leads @param {boolean} touch */
export function editHintShort(multiline, paragraph, leads, touch) {
  if (touch) return 'Tap outside to save.';
  if (leads) return 'Enter saves and goes on below.';
  return `${multiline ? 'Esc saves.' : 'Enter or Esc saves.'}${
    paragraph ? ' Enter adds a paragraph.' : multiline ? ' Enter adds a line.' : ''}`;
}

/** Says how `box`, just opened on `canvas`, ends; takes the words back once focus leaves it.
 * @param {HTMLElement} canvas @param {HTMLTextAreaElement} box @param {boolean} multiline
 * @param {boolean} [paragraph] @param {boolean | 'heading'} [title] */
export function showEditHint(canvas, box, multiline, paragraph = false, title = false, added = '',
  cancel = false) {
  const platform = canvas.ownerDocument.defaultView?.navigator?.platform ?? '';
  const text = cancel ? 'Enter saves. Esc cancels.'
    : (added && `${added} `) + editHintText(multiline, platform, paragraph, title);
  box.setAttribute('aria-description', text);
  const touch = byTouch(canvas.ownerDocument);
  // One line on a phone, also after what was added: then only what saves.
  const short = cancel && !touch ? '' : [added,
    editHintShort(multiline, paragraph, !!title && !added, touch)].filter(Boolean).join(' ');
  sayKey(canvas, text, { short, keys: true });
  const done = (/** @type {Event} */ ev) => {
    if (ev.type === 'focusin' && ev.target === box) return;
    canvas.removeEventListener('focusin', done);
    box.removeEventListener('blur', done);
    const note = canvas.parentElement?.querySelector(`[data-slot="${NOTE}"]`);
    if (note?.textContent === text) sayKey(canvas, '');
  };
  canvas.addEventListener('focusin', done);
  box.addEventListener('blur', done);
}
