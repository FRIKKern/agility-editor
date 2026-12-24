// The cursor stands in the title of a page nobody has written on: when it opens, and after Reset, Undo reset and Load.
// The first letter then takes the place of "Title". A finger opens the title itself: a phone brings no keyboard before
// that, and an open text takes the page's top away. Only Agility's own page does this. In an app, focus is the app's.
import { byTouch } from '../canvas/hands.js';
import { drawnAway } from '../canvas/kept-text.js';
import { isBlankPage, titleOf } from '../model/new-page.js';

const TEXT = '[data-slot=agility-text]';
/** @typedef {(HTMLElement & { section?: any }) | null} Editor */

export const isWriting = (/** @type {Document} */ doc) => Boolean(doc.activeElement?.closest?.(TEXT));

/** The cursor goes into the text of block `id`, or of the first block where that one is gone, so that the next letters
 * of whoever was writing aren't lost. @param {Editor} editor @param {string | null | undefined} id
 * @returns {boolean} whether it stands there */
export function writeIn(editor, id) {
  const blocks = editor?.section?.blocks ?? [];
  const to = blocks.some((/** @type {any} */ block) => block.id === id) ? id : blocks[0]?.id;
  const canvas = /** @type {(HTMLElement & { write?: (id: string) => boolean }) | null | undefined} */ (
    editor?.querySelector?.('[data-slot=agility-canvas]'));
  if (!to || !canvas?.write?.(to)) return false;
  // The page opened it, and no key: the caret says where the cursor is, without a frame (writing-page.js).
  const text = /** @type {HTMLElement | null} */ (canvas.querySelector(TEXT));
  if (text) text.dataset.by = 'press';
  return true;
}

/** @param {Editor} editor @param {boolean} [asked] the author has just pressed for this page; else focus they have put
 * somewhere stays there
 * @returns {boolean} whether the cursor stands there */
export function startWriting(editor, asked = false) {
  const section = editor?.section, at = editor?.ownerDocument?.activeElement;
  if (!editor || !isBlankPage(section) || (!asked && byTouch(editor.ownerDocument))) return false;
  if (!asked && at && at !== editor.ownerDocument.body && !editor.contains(at)) return false;
  return writeIn(editor, titleOf(section)?.id);
}

/** Somebody else's step comes while the author is in a text. One where a sample word stands gives way, as on every new
 * page, and the cursor is back after the step. Any other text stays, also an empty one: a new paragraph has no block of
 * its own yet, and the next words would land in the one above.
 * @param {Editor} editor @param {Element | null | undefined} text @param {() => void} step
 * @returns {boolean} whether the step was taken: any other text is the author's */
export function giveWay(editor, text, step) {
  const { dataset, value } = /** @type {HTMLTextAreaElement} */ (text);
  if (!text?.matches(TEXT) || !text.closest('[data-sample]') || 'draft' in dataset) return false;
  if (dataset.untouched === undefined || value || 'composing' in dataset) return false;
  const id = text.closest('[data-block-id]')?.getAttribute('data-block-id');
  // It closes as the step is drawn, and is opened anew on what stands there then.
  drawnAway(text, () => { step(); return !text.isConnected; });
  writeIn(editor, id);
  return true;
}
