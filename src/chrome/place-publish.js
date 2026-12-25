import { blockName } from '../model/block-name.js';
import { numbersNotice } from './inspector-notice.js';

/** @typedef {{ block: import('../model/types.js').Block, numbers: string, why: string }} Left */
/** Publish request on Agility's own page, before standalone-shell.js hears it, and instead: numbers typed under Layout
 * go in, or are named and stay. One it would ignore changes nothing.
 * @param {import('./standalone-shell.js').ShellEditor} editor
 * @param {(() => { rev: string } | undefined) | undefined} getDraft the saved page, or none in an app
 * @param {{ pending: () => unknown }} place @param {() => Left | null} finish puts them in the page
 * @param {(words: string) => void} name */
export function publishNumbers(editor, getDraft, place, finish, name) {
  if (getDraft) editor.addEventListener('bp-agility:publish-request', (event) => {
    const { rev } = /** @type {CustomEvent} */ (event).detail ?? {};
    if (event.target !== editor || editor.readOnly || rev !== getDraft()?.rev || rev !== editor.rev
      || !editor.isProofClean() || !place.pending()) return;
    event.stopImmediatePropagation();
    const left = finish();
    if (left) name(numbersNotice(blockName(left.block), left.numbers, left.why));
  }, true);
}
