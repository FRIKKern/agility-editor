// Whether the page draws anything of the field a block is filled from. It is asked of the page itself, for this block:
// one kind of block draws a picture or a list where another draws only words. When the drawing changes along with the
// field's words, it shows them, also if a label or a title in the block says the same.
import { fieldPath } from '../model/binding.js';
import { hasText } from '../model/block-words.js';
import { fieldSlot, withFieldSlot } from '../model/field-slot.js';
import { liveReaderBlock } from '../model/reader-words.js';
import { blockHtml } from './page-render.js';

/** The value with each word and address in it changed, and all else as it was. @param {any} value @returns {any} */
function changed(value) {
  if (typeof value === 'string') return hasText(value) ? `x${value}` : value;
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(changed);
  return Object.fromEntries(Object.entries(value).map(([key, part]) =>
    [key, key === 'type' || key === '_type' ? part : changed(part)]));
}

/** @param {import('../model/binding.js').BindingBlock} block @param {import('../model/binding.js').DocValues} values
 * @param {import('../model/bound-display.js').FieldTitles} [fields] */
export function drawsField(block, values, fields) {
  const { binding } = block, path = fieldPath(binding?.field);
  if (!path) return false;
  /** The words, pictures and addresses in the page's markup, without what only styles them.
   * @param {any} each @param {import('../model/binding.js').DocValues} doc */
  const seen = (each, doc) => {
    const html = blockHtml(liveReaderBlock(each, fields, doc), fields, new Set(), undefined);
    return [html.replace(/<[^>]*>/g, ''), ...(html.match(/ (?:src|href|alt)="[^"]*"/g) ?? [])].join('\n');
  };
  const slot = fieldSlot(values, path), { fallback } = binding;
  const other = { ...block, binding: { ...binding, ...(fallback !== undefined && { fallback: changed(fallback) }) } };
  return seen(block, values) !== seen(other,
    Object.hasOwn(slot, 'value') ? withFieldSlot(values, path, { value: changed(slot.value) }) : values);
}
