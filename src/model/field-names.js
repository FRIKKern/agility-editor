// What a document field is called on every surface, and which field a block is filled from.
import { fieldPath } from './binding.js';
import { ownRecord } from './own-data.js';
import { shortLabel } from './short-label.js';

/** @typedef {readonly { name: string, title?: string }[]} FieldTitles */

/** @param {string} field @param {FieldTitles} [fields] */
export function fieldTitle(field, fields) {
  const title = fields?.find(({ name }) => name === field)?.title;
  return (typeof title === 'string' && title.replace(/[\s\p{Cc}\p{Bidi_Control}]+/gu, ' ').trim()) || field;
}

/** The display title, preserving raw paths for fields whose titles have yet to be set.
 * @param {string} field @param {FieldTitles} [fields] */
export function shortFieldTitle(field, fields) {
  const title = fieldTitle(field, fields);
  return title === field ? field : shortLabel(title);
}

/** The words a bound field with no value shows on every surface. @param {string} field @param {FieldTitles} [fields] */
export function noValueText(field, fields) {
  return `[${shortFieldTitle(field, fields)}: no value yet]`;
}

/** The field a block is bound to, or '' when it is not bound to a safe field path. @param {unknown} block */
export function boundField(block) {
  const field = ownRecord(ownRecord(block).binding).field;
  return typeof field === 'string' && fieldPath(field) ? field : '';
}
