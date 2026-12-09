// How a preview panel's rows and buttons name a block: by the words the canvas names it with (canvasLabel), ending in
// its type's name ('Figure'), never its id. Long names are cut at a word.
import { canvasLabel, displayBlock } from '../canvas/grid.js';
import { typeName } from '../model/block-type-name.js';

/** @typedef {import('../model/binding.js').DocValues} DocValues */
/** @typedef {import('../model/bound-display.js').FieldTitles} FieldTitles */

/** @param {string} label */
function cut(label) {
  const chars = [...label.replace(/\s+/g, ' ')];
  return chars.length > 48 ? `${chars.slice(0, 47).join('').replace(/\s+\S*$/, '')}…` : chars.join('');
}

/** @param {unknown} block @param {DocValues} [doc] @param {FieldTitles} [fields] @returns {string} */
export function blockName(block, doc, fields) {
  try {
    return cut(canvasLabel(displayBlock(/** @type {import('../model/types.js').Block} */ (block), doc, fields)));
  } catch {
    return typeName(/** @type {{ type?: unknown }} */ (block)?.type);
  }
}

/**
 * The names of the blocks a panel may point at, by id: blocks whose id is a non-empty string seen once.
 * Blocks with the same name get ordinals in document order, skipping numbers already in use as names.
 * @param {readonly unknown[]} blocks @param {(block: unknown) => unknown} idOf
 * @param {DocValues} [doc] @param {FieldTitles} [fields] @returns {Map<string, string>}
 */
export function blockNames(blocks, idOf, doc, fields) {
  const ids = blocks.map(idOf);
  /** @type {Map<string, string>} */ const names = new Map();
  /** @type {Map<string, number>} */ const counts = new Map();
  blocks.forEach((block, i) => {
    const id = ids[i];
    if (typeof id === 'string' && id.trim() && ids.indexOf(id) === i && ids.lastIndexOf(id) === i) {
      const name = blockName(block, doc, fields);
      names.set(id, name);
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
  });
  /** @type {Map<string, number>} */ const ordinals = new Map();
  for (const [id, name] of names) {
    if (counts.get(name) === 1) continue;
    let ordinal = (ordinals.get(name) ?? 0) + 1;
    while (counts.has(`${name} ${ordinal}`)) ordinal++;
    ordinals.set(name, ordinal);
    names.set(id, `${name} ${ordinal}`);
  }
  return names;
}
