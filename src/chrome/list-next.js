import { starterWords } from '../core/starter-words.js';

/** @typedef {{ box: { input: HTMLInputElement | HTMLTextAreaElement } }} Row */

const sample = (/** @type {Row | undefined} */ row) =>
  !!row && starterWords({ type: 'list', items: [row.box.input.value.trim()] }).size > 0;

/** After Enter on an item of the author's own, goes to the next one if that is still the template's, its words
 * selected: a list written point by point then holds no samples. @param {Row[]} rows @param {Row} row */
export function toSample(rows, row) {
  const next = rows[rows.indexOf(row) + 1];
  if (!sample(next) || sample(row)) return false;
  next.box.input.focus();
  next.box.input.select();
  return true;
}
