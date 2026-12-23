// The cursor stands in the title of a page nobody has written on: when it opens, and after Reset, Undo reset and Load.
// The first letter then takes the place of "Title". Only Agility's own page does this. In an app, focus is the app's.
import { isBlankPage, titleOf } from '../model/new-page.js';

/** @param {(HTMLElement & { section?: any }) | null} editor
 * @param {boolean} [asked] the author has just pressed for this page; else focus they have put somewhere stays there
 * @returns {boolean} whether the cursor stands there */
export function startWriting(editor, asked = false) {
  const section = editor?.section, at = editor?.ownerDocument?.activeElement;
  if (!editor || !isBlankPage(section)) return false;
  if (!asked && at && at !== editor.ownerDocument.body && !editor.contains(at)) return false;
  const canvas = /** @type {(HTMLElement & { write?: (id: string) => boolean }) | null} */ (
    editor.querySelector?.('[data-slot=agility-canvas]'));
  return Boolean(canvas?.write?.(titleOf(section)?.id ?? section.blocks[0].id));
}
