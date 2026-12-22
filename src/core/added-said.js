import { typeName } from '../model/block-type-name.js';

/** What an insert added: "Added Heading.", "Added Hero: heading, paragraph, action.", "Added Metric strip: 3 metrics."
 * @param {string} label the insert's undo step, "Inserted Hero" @param {{ type?: string }[]} blocks the new ones */
export function addedWords(label, blocks) {
  const name = addedName(label);
  if (blocks.length < 2) return `Added ${name}.`;
  /** @type {Map<string, number>} */ const kinds = new Map();
  for (const { type } of blocks) {
    const kind = typeName(type).toLowerCase();
    kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
  }
  return `Added ${name}: ${[...kinds].map(([kind, n]) => (n > 1 ? `${n} ${kind}s` : kind)).join(', ')}.`;
}

/** @param {string} label */
export const addedName = (label) => label.replace(/^Insert(ed)? /, '');
