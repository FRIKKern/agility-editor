import { barUndo } from './bar.js';
import { mountUndoKeys } from './undo-keys.js';

/** The keys for Undo and Redo outside the editor, on Agility's own page and in an app. The bar in `host` takes them as
 * its own: with the step the page lends it, as Undo reset, and with why nothing is undone (undo-off.js).
 * @param {Document | HTMLElement} target
 * @param {Element & { undo: () => unknown, redo?: () => unknown }} host */
export function mountBarKeys(target, host) {
  mountUndoKeys(target, () => barUndo(host), () => barUndo(host, 'redo'));
}
