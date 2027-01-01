// One field of the panel on its own. In the panel's closed line (panel-line.js) the author sees no other: Enter there,
// Escape or leaving it, puts that field in also while another one is wrong.
import { BODY, patchSet, patchValue, slotKey, wordsLocked } from '../core/block-content.js';
import { cleanWords } from '../model/block-words.js';
import { boundField, boundSlots } from '../model/bound-display.js';
import { bindingNote } from './inspector-field.js';
import { completeAddressBox } from './address-box.js';

/** @typedef {{ field: HTMLElement, input: HTMLInputElement | HTMLTextAreaElement, key: string, baseline: string,
 *   note?: HTMLElement | null, bound: boolean, rich: boolean, image?: { embedded: boolean } }} Draft */

const RAW = new Set(['src', 'href', 'level', 'anchor']);
/** @param {string} key @param {string} value */
export const inputWords = (key, value) => RAW.has(key) ? value : cleanWords(value, key === 'text' || BODY.has(key));
/** @param {Pick<Draft, 'bound' | 'rich' | 'image'>} draft */
export const editable = ({ bound, rich, image }) => !bound && !rich && !image?.embedded;

/** The words that aren't in the page, by the key of their field. @param {readonly Draft[]} [drafts] */
export const waiting = (drafts = []) => new Map(drafts.filter(editable)
  .filter(({ input, key, baseline }) => inputWords(key, input.value) !== baseline)
  .map(({ key, input }) => [key, input.value]));

/** What a field is to show. @param {Draft} draft @param {string} source as it is stored
 * @param {string | undefined} own the author's words, not in the page @param {string} [value] in place of the source
 * @returns `base`: what the field's words are compared with; `keeps`: whether the author's stay */
export function shownIn(draft, source, own, value) {
  const flat = draft.input.dataset.slot === 'input';
  const stored = value ?? source.replace(flat ? /[\r\n]+/g : /\r\n?/g, flat ? ' ' : '\n');
  const base = inputWords(draft.key, stored);
  return { stored, base, keeps: editable(draft) && own !== undefined && inputWords(draft.key, own) !== base };
}

/** Read the field and show a refusal only while the refused words are still waiting.
 * @param {Draft} draft @param {import('./picture-words.js').PicturePlace} [place] omitted on submission */
export function readWords(draft, place) {
  const { key, input, note, baseline } = draft, value = inputWords(key, input.value);
  if (key === 'label' && note && editable(draft)) {
    note.setAttribute('role', 'status');
    bindingNote(note, '', [], value !== baseline ? place?.first?.says(place.block()?.id, value) : '');
  }
  return value;
}

/** After JSON, Undo can only put back nonblank strings in the keys the button writes.
 * @param {any} block @param {string} key */
export function viewOnlyReason(block, key) {
  if (wordsLocked(block, key)) return 'Rich text is view-only here.';
  if (key === 'label' && boundField(block)) {
    for (const name of Object.keys(patchSet(block, key, ''))) {
      if (typeof block[name] !== 'string' || !block[name].trim()) return 'Link text can’t be changed here.';
    }
  }
  return '';
}

/** Whether a field can write in `block` now. @param {any} block @param {string} key @param {object} [values] */
export const takes = (block, key, values) => !viewOnlyReason(block, key) && !(key === 'src' && boundField(block))
  && !boundSlots(block, [slotKey(block, key)], values).size;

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

/** Before Escape puts in what the author typed in `at`: an address is completed, and a field that needs words and is
 * emptied gets back those it had. @param {readonly Draft[]} drafts @param {Element} at a field, or a button
 * @param {() => void} refresh reads the fields again @param {{ putBack: (input: Element) => void }} [collection] */
export function orOwnWords(drafts, at, refresh, collection) {
  const input = /** @type {HTMLInputElement} */ (at);
  if (input.name === 'href' || input.name === 'src') completeAddressBox(input);
  if (!input.hasAttribute('data-invalid') || input.value.trim()) return;
  const draft = drafts.find((one) => one.input === input);
  if (!draft) return collection?.putBack(input);
  draft.input.value = draft.baseline;
  // An address box takes an input for typing, and would put https:// in front of an address stored without it. The
  // notes under Alt text need to hear of it.
  const { defaultView: win } = input.ownerDocument;
  if (draft.key === 'href' || !win) refresh();
  else input.dispatchEvent(new win.Event('input', { bubbles: true }));
}
