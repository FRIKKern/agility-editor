import { isRecord } from '../model/binding.js';
import { listItem, listItemKey } from '../model/list-items.js';

/** @param {unknown} stored */
export function itemDraft(stored) {
  const item = listItem(stored);
  const key = isRecord(stored) ? listItemKey(stored) : 'text';
  return { ...item, stored, key, rich: Array.isArray(isRecord(stored) ? stored[key] : stored) };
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
  if (checkChanged) next.checked = checked;
  return next;
}
