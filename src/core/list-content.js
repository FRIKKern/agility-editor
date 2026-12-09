import { isRecord } from '../model/binding.js';
import { cleanWords } from '../model/block-words.js';
import { listItem, listItemKey } from '../model/list-items.js';

/** @param {unknown} stored */
export function itemDraft(stored) {
  const item = listItem(stored);
  const key = isRecord(stored) ? listItemKey(stored) : 'text';
  const rich = Array.isArray(isRecord(stored) ? stored[key] : stored);
  return { ...item, text: rich ? item.text : cleanWords(item.text), stored, key, rich };
}

/** @param {ReturnType<typeof itemDraft>} item @param {string} text @param {boolean} checked */
export function writeItem(item, text, checked) {
  const wordsChanged = !item.rich && text !== item.text;
  const checkChanged = checked !== item.checked;
  if (!wordsChanged && !checkChanged) return item.stored;
  if (!isRecord(item.stored) && !checkChanged) return text;
  /** @type {Record<string, unknown>} */
  const next = isRecord(item.stored) ? { ...item.stored } : { text: item.stored };
  if (wordsChanged) next[item.key] = text;
  if (checkChanged || (Object.hasOwn(next, 'checked') && typeof next.checked !== 'boolean')) next.checked = checked;
  return next;
}
