// The key note describes the current text box and disappears when editing ends.
import { byTouch, followHands } from '../canvas/hands.js';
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
/** All that is said on a page nobody has written on. By touch nothing is. */
export const NEW_PAGE = 'Enter goes on to the text.';

/** The same where there is little room: what saves. @param {boolean} multiline @param {boolean} paragraph
 * @param {boolean} leads */
export function editHintShort(multiline, paragraph, leads) {
  if (leads) return 'Enter saves and goes on below.';
  return `${multiline ? 'Esc saves.' : 'Enter or Esc saves.'}${
    paragraph ? ' Enter adds a paragraph.' : multiline ? ' Enter adds a line.' : ''}`;
}

const TOLD = 'agility.writing-help';
/** The pages it has stood in, also where the browser keeps nothing. @type {WeakSet<Document>} */
const told = new WeakSet();
/** Whether to show how a text ends. On Agility's own page it stands there the first time a text is opened on this
 * machine, and never again: it is a manual on top of the page. An app that embeds the editor has it each time, and a
 * screen reader always gets it as the text's description. @param {Document} doc */
function firstTime(doc) {
  if (doc.documentElement?.dataset?.sheet === undefined) return true;
  if (told.has(doc)) return false;
  told.add(doc);
  try {
    const store = doc.defaultView?.localStorage;
    if (store?.getItem(TOLD)) return false;
    store?.setItem(TOLD, '1');
  } catch { /* A browser that keeps nothing shows it once in each page. */ }
  return true;
}

/** Says how `box`, just opened on `canvas`, ends; takes the words back once focus leaves it.
 * @param {HTMLElement} canvas @param {HTMLTextAreaElement} box @param {boolean} multiline
 * @param {boolean} [paragraph] @param {boolean | 'heading' | 'new'} [title] */
export function showEditHint(canvas, box, multiline, paragraph = false, title = false, added = '') {
  const doc = canvas.ownerDocument, platform = doc.defaultView?.navigator?.platform ?? '';
  const first = added && `${added} `;
  const text = title === 'new' ? NEW_PAGE : first + editHintText(multiline, platform, paragraph, title);
  // One line on a phone, also after what was added: then only what saves.
  const how = title === 'new' ? {} : { keys: true, touch: first + TAP_SAVES,
    short: first + editHintShort(multiline, paragraph, !!title && !added) };
  const describe = () => {
    // From keys to touch, where Enter is no advice.
    const quiet = title === 'new' && byTouch(doc);
    box.setAttribute('aria-description', quiet ? '' : forTouch(doc, text, how) || text);
    if (quiet) sayKey(canvas, '');
  };
  describe();
  const leave = followHands(doc, describe);
  stopWith(canvas, leave);
  if (firstTime(doc)) sayKey(canvas, text, how);
  else sayKey(canvas, added);
  const done = (/** @type {Event} */ ev) => {
    if (ev.type === 'focusin' && ev.target === box) return;
    canvas.removeEventListener('focusin', done);
    box.removeEventListener('blur', done);
    leave();
    const note = canvas.parentElement?.querySelector(`[data-slot="${NOTE}"]`);
    if ([text, how.touch, added].includes(note?.textContent ?? '')) sayKey(canvas, '');
  };
  canvas.addEventListener('focusin', done);
  box.addEventListener('blur', done);
}
