// What listens to Agility's whole page and not to one part of it: Tab's order and leaving (standalone-leave.js), and
// files dropped or pasted (picture-drop.js). On before the page has loaded, so a file dropped early opens nowhere.
import { mountPictureDrop } from './picture-drop.js';
import { mountPage } from './standalone-leave.js';

/** @param {Document} doc @param {import('./bp-agility.js').BpAgility} editor */
export function mountWholePage(doc, editor) {
  mountPage(doc, editor);
  mountPictureDrop(doc, editor);
}
