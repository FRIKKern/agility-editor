import { cleanWords } from '../model/block-words.js';
import { boundField } from '../model/bound-display.js';
import { FORM_INTRO_KEYS, FORM_LABEL_KEYS, formIntroBound } from '../model/form-words.js';
import { listItem } from '../model/list-items.js';
import { isDataRecord } from '../model/intent.js';

/** @param {unknown} value @returns {value is Record<string, unknown>} */
const record = (value) => !Array.isArray(value) && isDataRecord(value);
const visible = (value) => Boolean(cleanWords(value));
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
      if (!record(old) || !record(next)) return sameData(old, next);
      const dropped = FORM_LABEL_KEYS.some((key) => Object.hasOwn(old, key) && !Object.hasOwn(next, key));
      return (!dropped || FORM_LABEL_KEYS.some((key) => visible(next[key]))) &&
        onlyTextChanges(old, next, questionWords);
    });
}

/** @param {unknown} value @param {import('../model/types.js').Block} block */
function submit(value, block) {
  const old = block.submit;
  if (!record(old)) return visible(value);
  return record(value) && (!Object.hasOwn(old, 'label') || Object.hasOwn(value, 'label')) &&
    onlyTextChanges(old, value, { label: visible });
}

const itemKeys = new Set(['text', 'content', 'checked']);
const itemWords = (value) => Number.isFinite(value) || (typeof value === 'string' && value === cleanWords(value));

/** @param {unknown} value @param {unknown} [old] */
function validItem(value, old) {
  if (!record(value)) return itemWords(value) && Boolean(listItem(value).text);
  if (Object.hasOwn(value, 'checked') && typeof value.checked !== 'boolean') return false;
  const previous = record(old) ? old : old === undefined ? {} : { text: old };
  const keys = Object.keys(value).filter((key) => !itemKeys.has(key));
  if (keys.length !== Object.keys(previous).filter((key) => !itemKeys.has(key)).length ||
    keys.some((key) => !Object.hasOwn(previous, key) || !sameData(value[key], previous[key]))) return false;
  for (const key of ['text', 'content']) {
    if (Object.hasOwn(value, key) && !itemWords(value[key]) &&
      !(Object.hasOwn(previous, key) && sameData(previous[key], value[key]))) return false;
  }
  const { text, lists } = listItem(value);
  return Boolean(text || lists.length);
}

/** @param {unknown} value @param {import('../model/types.js').Block} block */
function items(value, block) {
  if (!Array.isArray(value)) return false;
  const previous = Array.isArray(block.items) ? block.items : [];
  // Each carried-over structure or legacy row needs its own source. Reassign a source if two rows could use it.
  const candidates = value.filter((item) => !validItem(item))
    .map((item) => previous.flatMap((old, index) => sameData(old, item) || validItem(item, old) ? [index] : []));
  const claimed = new Map();
  function assign(index, seen = new Set()) {
    const free = candidates[index].find((source) => !claimed.has(source));
    if (free !== undefined) {
      claimed.set(free, index);
      return true;
    }
    for (const source of candidates[index]) {
      if (seen.has(source)) continue;
      seen.add(source);
      if (assign(claimed.get(source), seen)) {
        claimed.set(source, index);
        return true;
      }
    }
    return false;
  }
  return candidates.every((_, index) => assign(index));
}

export const COLLECTION_FIELDS = {
  list: { items, ordered: (value) => typeof value === 'boolean', start: Number.isSafeInteger },
  form: { title: optional, intro: optional, text: optional, description: optional, questions, submit },
};
