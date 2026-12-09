import { boundField } from '../model/bound-display.js';
import { FORM_INTRO_KEYS, FORM_LABEL_KEYS, cleanFormWords, formIntroBound } from '../model/form-words.js';
import { listItem } from '../model/list-items.js';
import { isDataRecord } from '../model/intent.js';

/** @param {unknown} value @returns {value is Record<string, unknown>} */
const record = (value) => !Array.isArray(value) && isDataRecord(value);
const visible = (value) => Boolean(cleanFormWords(value));
const optional = (value) => typeof value === 'string';

/** @param {import('../model/types.js').Block} block @param {string[]} fields */
export function boundCollectionEdit(block, fields) {
  if (block.type === 'list') return Boolean(boundField(block));
  return block.type === 'form' && fields.some((key) => FORM_INTRO_KEYS.some((alias) => alias === key))
    && formIntroBound(block);
}

/** Both arguments have passed the patch's data checks. */
export function sameData(stored, proposed) {
  if (Object.is(stored, proposed)) return true;
  if (!stored || !proposed || typeof stored !== 'object' || typeof proposed !== 'object') return false;
  if (Object.getPrototypeOf(stored) !== Object.getPrototypeOf(proposed)) return false;
  const keys = Object.keys(stored);
  return keys.length === Object.keys(proposed).length &&
    keys.every((key) => Object.hasOwn(proposed, key) && sameData(stored[key], proposed[key]));
}

/** @param {Record<string, unknown>} old @param {Record<string, unknown>} next
 * @param {Record<string, (value: unknown) => boolean>} editable */
function onlyTextChanges(old, next, editable) {
  const keys = new Set([...Object.keys(old), ...Object.keys(next)]);
  return [...keys].every((key) => {
    const kept = Object.hasOwn(old, key) === Object.hasOwn(next, key) && sameData(old[key], next[key]);
    return kept || (Object.hasOwn(editable, key) && (!Object.hasOwn(next, key) || editable[key](next[key])));
  });
}

const questionWords = Object.fromEntries(FORM_LABEL_KEYS.map((key) => [key, visible]));
questionWords.placeholder = optional;

/** @param {unknown} value @param {import('../model/types.js').Block} block */
function questions(value, block) {
  const previous = block.questions;
  return Array.isArray(previous) && Array.isArray(value) && previous.length === value.length &&
    value.every((next, index) => {
      const old = previous[index];
      return record(old) && record(next) ? onlyTextChanges(old, next, questionWords) : sameData(old, next);
    });
}

/** @param {unknown} value @param {import('../model/types.js').Block} block */
function submit(value, block) {
  const old = block.submit;
  return record(old) ? record(value) && onlyTextChanges(old, value, { label: visible }) : visible(value);
}

/** @param {unknown} value */
function validItem(value) {
  const words = (part) => typeof part === 'string' || Number.isFinite(part) || Array.isArray(part);
  const recognized = words(value) || (record(value) &&
    ['text', 'content'].every((key) => value[key] == null || words(value[key])) &&
    (!Object.hasOwn(value, 'checked') || typeof value.checked === 'boolean') &&
    (!Object.hasOwn(value, 'children') || Array.isArray(value.children)));
  if (!recognized) return false;
  const { text, lists } = listItem(value);
  return Boolean(text || lists.length);
}

/** @param {unknown} value @param {import('../model/types.js').Block} block */
function items(value, block) {
  if (!Array.isArray(value)) return false;
  // Already stored blanks and legacy items may be kept or moved. A new occurrence must have visible content.
  const legacy = Array.isArray(block.items) ? block.items.filter((item) => !validItem(item)) : [];
  return value.every((item) => {
    if (validItem(item)) return true;
    const match = legacy.findIndex((old) => sameData(old, item));
    if (match < 0) return false;
    legacy.splice(match, 1);
    return true;
  });
}

export const COLLECTION_FIELDS = {
  list: { items, ordered: (value) => typeof value === 'boolean', start: Number.isSafeInteger },
  form: { title: optional, intro: optional, text: optional, description: optional, questions, submit },
};
