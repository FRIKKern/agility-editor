import { resolveBlockValue } from './binding.js';
import { hasText } from './block-words.js';
import { shortFieldTitle } from './bound-display.js';
import { fieldGone } from './missing-field.js';

/** @typedef {import('./bound-display.js').FieldTitles} FieldTitles */

/**
 * How Document field names each field: by its short title, with its name after a title two fields share.
 * @param {FieldTitles} fields @returns {Map<string, string>}
 */
export function fieldLabels(fields) {
  const entries = fields.map((field) => [field.name, shortFieldTitle(field.name, [field])]);
  const counts = new Map();
  for (const [, label] of entries) counts.set(label, (counts.get(label) ?? 0) + 1);
  return new Map(entries.map(([name, label]) => [name, counts.get(label) > 1 ? `${label} (${name})` : label]));
}

/** Read the field without the heading's own words or fallback.
 * @param {string} name @param {FieldTitles | undefined} fields @param {import('./binding.js').DocValues} values */
export function emptyFieldLabel(name, fields, values) {
  const value = resolveBlockValue({ id: '', type: 'heading', binding: { field: name } }, values);
  if (typeof value !== 'string' || hasText(value) || fieldGone(name, fields)) return '';
  return fields ? fieldLabels(fields).get(name) : name;
}
