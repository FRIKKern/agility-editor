import { fieldPath, isRecord } from '../model/binding.js';

/** @typedef {import('../ops/binding.js').BindingState<import('../model/types.js').Section>} TemplateState */

/** @param {TemplateState} doc @returns {Set<string>} */
export function reservedNames({ section, schema, doc }) {
  const names = new Set([section.id, ...Object.getOwnPropertyNames(doc)]);
  const seen = new Set();
  /** @type {unknown[]} */ const pending = [section.blocks];
  while (pending.length) {
    const value = pending.pop();
    if (!value || typeof value !== 'object' || seen.has(value)) continue;
    seen.add(value);
    if (isRecord(value)) {
      if (typeof value.id === 'string') names.add(value.id);
      if (isRecord(value.binding)) names.add(fieldPath(value.binding.field)?.[0]);
    }
    for (const child of Object.values(value)) pending.push(child);
  }
  for (const field of schema.fields) names.add(fieldPath(field?.name)?.[0]);
  return names;
}

/** Reserve one suffix across the members so deleting a member cannot mix two groups.
 * @param {Set<string>} used @param {string[]} stems
 */
export function mintGroup(used, stems) {
  let index = 0;
  /** @type {string[]} */ let ids;
  do {
    index++;
    ids = stems.map((stem) => `${stem}-${index}`);
  } while (ids.some((id) => used.has(id)));
  for (const id of ids) used.add(id);
  return ids;
}

/** @param {Set<string>} used @param {string} stem */
export const mint = (used, stem) => mintGroup(used, [stem])[0];
