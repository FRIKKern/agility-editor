// A block filled from a field, as the author sees it. The words it had before stay stored in it, but on no surface.
import { boundField, displayBlock } from '../model/bound-display.js';

/** Blocks to name or read as the canvas shows them, placeholders too, and no longer as fields.
 * @template {import('../model/binding.js').BindingBlock} B @param {readonly B[]} blocks @param {object} [values]
 * @param {import('../model/bound-display.js').FieldTitles} [fields] @returns {B[]} */
export const asShown = (blocks, values = {}, fields = undefined) => blocks.map((block) => {
  const shown = displayBlock(block, /** @type {any} */ (values), fields);
  if (!boundField(block)) return shown;
  return { ...shown, binding: undefined };
});
