// One field of the panel on its own. In the panel's closed line (panel-line.js) the author sees no other: Enter there,
// or leaving it, puts that field in also while another one is wrong, and Escape puts back that field and no other.
import { BODY, patchSet, patchValue } from '../core/block-content.js';
import { cleanWords } from '../model/block-words.js';

/** @typedef {{ field: HTMLElement, input: HTMLInputElement | HTMLTextAreaElement, key: string, baseline: string,
 *   bound: boolean, rich: boolean, image?: { embedded: boolean } }} Draft */

const RAW = new Set(['src', 'href', 'level', 'anchor']);
/** @param {string} key @param {string} value */
export const inputWords = (key, value) => RAW.has(key) ? value : cleanWords(value, key === 'text' || BODY.has(key));
/** @param {Pick<Draft, 'bound' | 'rich' | 'image'>} draft */
export const editable = ({ bound, rich, image }) => !bound && !rich && !image?.embedded;

/** Whether the form is closed over what `node` is in, and only the line is seen. @param {Element} node */
export const inClosedLine = (node) => Boolean(node.closest('[data-line]:not([data-open])'));

/** What the one field `input` changes in `block`, if it is in the closed line and nothing is wrong in it.
 * @param {readonly Draft[]} drafts @param {Element | undefined} input @param {any} block */
export function oneChange(drafts, input, block) {
  const draft = input && inClosedLine(input) ? drafts.find((one) => one.input === input) : undefined;
  if (!draft || !editable(draft) || draft.field.hasAttribute('invalid')) return undefined;
  const { key, baseline } = draft, value = inputWords(key, draft.input.value);
  if (patchValue(key, value) === patchValue(key, baseline)) return undefined;
  return { drafts: [draft], set: /** @type {Record<string, unknown>} */ (patchSet(block, key, value)) };
}

/** Puts back what is stored in the one field `input`. @param {readonly Draft[]} drafts @param {Element} input */
export function putBack(drafts, input) {
  const draft = drafts.find((one) => one.input === input);
  if (!draft || !editable(draft)) return;
  draft.input.value = draft.baseline;
  const { defaultView: win } = input.ownerDocument;
  if (win) input.dispatchEvent(new win.Event('input', { bubbles: true }));
}
