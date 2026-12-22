// The key note describes the current text box and disappears when editing ends.
import { followHands } from '../canvas/hands.js';
import { forTouch } from '../chrome/said-fit.js';
import { sayKey, stopWith } from './key-note.js';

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

/** By touch, without those keys: leaving the box saves it. */
export const TAP_SAVES = 'Tap outside to save.';

/** The same where there is little room: what saves. @param {boolean} multiline @param {boolean} paragraph
 * @param {boolean} leads */
export function editHintShort(multiline, paragraph, leads) {
  if (leads) return 'Enter saves and goes on below.';
  return `${multiline ? 'Esc saves.' : 'Enter or Esc saves.'}${
    paragraph ? ' Enter adds a paragraph.' : multiline ? ' Enter adds a line.' : ''}`;
}

/** Says how `box`, just opened on `canvas`, ends; takes the words back once focus leaves it.
 * @param {HTMLElement} canvas @param {HTMLTextAreaElement} box @param {boolean} multiline
 * @param {boolean} [paragraph] @param {boolean | 'heading'} [title]
 * @param {boolean} [quoteAdded] @param {boolean} [cancel]
 * @param {boolean} [again] the box is put back after a refusal: the bar says why, and the box alone how it ends */
export function showEditHint(canvas, box, multiline, paragraph = false, title = false, quoteAdded = false,
  cancel = false, again = false) {
  const doc = canvas.ownerDocument, platform = doc.defaultView?.navigator?.platform ?? '';
  const added = quoteAdded ? 'Added Quote. ' : '';
  const text = cancel ? 'Enter saves. Esc cancels.' : added + editHintText(multiline, platform, paragraph, title);
  const how = { short: cancel ? '' : added + editHintShort(multiline, paragraph, !!title), keys: true,
    touch: added + TAP_SAVES };
  const describe = () => box.setAttribute('aria-description', forTouch(doc, text, how) || text);
  describe();
  const leave = followHands(doc, describe);
  stopWith(canvas, leave);
  if (!again) sayKey(canvas, text, how);
  const done = (/** @type {Event} */ ev) => {
    if (ev.type === 'focusin' && ev.target === box) return;
    canvas.removeEventListener('focusin', done);
    box.removeEventListener('blur', done);
    leave();
    const note = canvas.parentElement?.querySelector(`[data-slot="${NOTE}"]`);
    if ([text, how.touch].includes(note?.textContent ?? '')) sayKey(canvas, '');
  };
  canvas.addEventListener('focusin', done);
  box.addEventListener('blur', done);
}
