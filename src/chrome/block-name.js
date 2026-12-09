// How a preview panel's rows and buttons name a block: by the words the canvas names it with (canvasLabel), ending in
// its type's name ('Figure'), never its id. A long name wraps in its row.
import { canvasLabel, displayBlock } from '../canvas/grid.js';
import { typeName } from '../model/block-type-name.js';

/** @param {unknown} block @returns {string} */
export function blockName(block) {
  try {
    return canvasLabel(displayBlock(/** @type {import('../model/types.js').Block} */ (block)));
  } catch {
    return typeName(/** @type {{ type?: unknown }} */ (block)?.type);
  }
}

/**
 * The names of the blocks a panel may point at, by id: blocks whose id is a non-empty string seen once.
 * @param {readonly unknown[]} blocks @param {(block: unknown) => unknown} idOf @returns {Map<string, string>}
 */
export function blockNames(blocks, idOf) {
  const ids = blocks.map(idOf);
  /** @type {Map<string, string>} */ const names = new Map();
  blocks.forEach((block, i) => {
    const id = ids[i];
    if (typeof id === 'string' && id.trim() && ids.indexOf(id) === i && ids.lastIndexOf(id) === i) {
      names.set(id, blockName(block));
    }
  });
  return names;
}
