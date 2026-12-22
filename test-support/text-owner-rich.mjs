// The text-owner cases with the box for formatted text (src/canvas/rich-text.js) in place of the plain one:
// TEXT_OWNER_BOX=rich, or node scripts/text-owner.mjs --box rich. Only Agility's own page has it. An app has the plain.
import assert from 'node:assert/strict';

export const rich = (/** @type {string} */ at) => process.env.TEXT_OWNER_BOX === 'rich' && at === 'page';
/** In the page: the shared editor is there, so a text opens in it. @param {string} at */
export const loaded = (at) => rich(at) ? `!!customElements.get('bp-paper-canvas')` : 'true';
/** The text that opened is in that box. No case may pass in the plain one unseen.
 * @param {string} at @param {(expression: string) => Promise<any>} evaluate */
export async function formatted(at, evaluate) {
  if (rich(at)) assert.ok(await evaluate(`!!document.activeElement.closest('bp-paper-canvas')`), 'the formatted box');
}
