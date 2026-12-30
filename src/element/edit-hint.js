// The key note describes the current text box and disappears when editing ends.
import { byTouch, followHands } from '../canvas/hands.js';
import { forTouch, shortOf, withShort } from '../chrome/said-fit.js';
import { ONLY_BLOCK } from '../ops/remove-block.js';
import { announce } from './canvas-said.js';
import { endReplaced, keySaid, saidReplaced, sayKey, sayNo, standing, stopWith } from './key-note.js';

export { announce, sayCount } from './canvas-said.js';

export const apple = (/** @type {string} */ platform) => /mac|iphone|ipad/i.test(platform);

export function backspaceHint(/** @type {string} */ platform) {
  return `Block kept. Press ${apple(platform) ? 'Fn+Delete' : 'Delete'} to remove it.`;
}

withShort(ONLY_BLOCK, 'Add another block before deleting it.');
withShort('Delete works on one block at a time. Select one block to delete it.', 'Select one block to delete it.');
withShort('Wait for the save to finish before deleting this block.', 'Wait for the save to finish.');
/** Delete did nothing, and why. On Agility's own page it is only read out (docs/FAULTS.md).
 * @param {HTMLElement} canvas @param {string} why */
export function sayKept(canvas, why) {
  if (canvas.ownerDocument.documentElement?.dataset?.sheet !== undefined) announce(canvas, why);
  else sayNo(canvas, why, shortOf(why), true);
}

/** @param {boolean} multiline @param {string} platform @param {boolean} [paragraph]
 * @param {boolean} [title] a heading whose Enter goes on below */
export function editHintText(multiline, platform, paragraph = false, title = false) {
  if (title) return 'Enter saves and goes on below. Esc saves.';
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

/** How a text ends, and how a new page goes on: each has its own place in the browser's storage. */
const HELP = 'agility.writing-help', NEW_PAGE_HELP = 'agility.new-page-help';
/** The canvases each has stood by, also where the browser keeps nothing. */
const told = { [HELP]: new WeakSet(), [NEW_PAGE_HELP]: new WeakSet() };
/** Whether to show it. On Agility's own page it stands there the first time on this machine, and never again: it is a
 * manual on top of the page. An app that embeds the editor has it each time, and a screen reader always gets it as the
 * text's description. @param {HTMLElement} canvas @param {keyof typeof told} name */
function firstTime(canvas, name) {
  const doc = canvas.ownerDocument;
  if (doc.documentElement?.dataset?.sheet === undefined) return true;
  if (told[name].has(canvas)) return false;
  told[name].add(canvas);
  try {
    const store = doc.defaultView?.localStorage;
    if (store?.getItem(name)) return false;
    store?.setItem(name, '1');
  } catch { /* A browser that keeps nothing shows it once in each page. */ }
  return true;
}

/** Says how `box`, just opened on `canvas`, ends; takes the words back once focus leaves it.
 * @param {HTMLElement} canvas @param {HTMLTextAreaElement} box @param {boolean} multiline
 * @param {boolean} [paragraph] @param {boolean | 'new'} [title] */
export function showEditHint(canvas, box, multiline, paragraph = false, title = false, added = '') {
  const doc = canvas.ownerDocument, platform = doc.defaultView?.navigator?.platform ?? '';
  const first = added && `${added} `;
  const text = title === 'new' ? NEW_PAGE : first + editHintText(multiline, platform, paragraph, title);
  // One line on a phone, also after what was added: then only what saves.
  const how = title === 'new' ? {} : { keys: true, touch: first + TAP_SAVES,
    short: added && paragraph ? `${first}Esc saves.` : first + editHintShort(multiline, paragraph, !!title && !added) };
  const describe = () => {
    // From keys to touch, where Enter is no advice.
    const quiet = title === 'new' && byTouch(doc);
    box.setAttribute('aria-description', quiet ? '' : forTouch(doc, text, how) || text);
    if (quiet) sayKey(canvas, '', { help: true });
  };
  describe();
  const leave = followHands(doc, describe);
  stopWith(canvas, leave);
  // By touch nothing is said of a new page, so its first time is still to come. So it is where something else stands
  // that the author can't have read yet.
  const waits = !added && standing(canvas);
  if (!waits && (title === 'new' ? !byTouch(doc) && firstTime(canvas, NEW_PAGE_HELP) : firstTime(canvas, HELP))) {
    sayKey(canvas, text, { ...how, help: true });
  } else {
    const words = title === 'new' ? '' : added;
    // What a click here just stored may have replaced words nobody saw. Without words of its own this text leaves that.
    if (words || !saidReplaced(canvas)) sayKey(canvas, words, { help: true });
  }
  // Beside new words it would seem to be about them, and Undo takes them first.
  box.addEventListener('input', () => endReplaced(canvas), { once: true });
  const done = (/** @type {Event} */ ev) => {
    if (ev.type === 'focusin' && ev.target === box) return;
    canvas.removeEventListener('focusin', done);
    box.removeEventListener('blur', done);
    leave();
    if ([text, how.touch, added].includes(keySaid(canvas))) sayKey(canvas, '');
  };
  canvas.addEventListener('focusin', done);
  box.addEventListener('blur', done);
}
