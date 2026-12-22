// The blocks inside an older container (a section, a callout's later blocks, a figure around words), and an older block
// inside any other, when a document field fills them. Web drew nothing there before, so one rule holds for every type:
// such a block is its field's value, or the fallback, as words, and nothing that was stored under it. A paragraph, a
// heading, a quote and a callout keep their look. With no value, an empty one, or one that is only the address of a
// picture, an embed or a link, it is nothing. A block with nothing to fill comes back as it is. Read as own data, a
// bounded number of values, with built-ins taken at load.
import { resolveBlockValue } from './binding.js';
import { isOlder, isUnknown } from './content-fields.js';
import { plainRuns, richText, textOf } from './plain-runs.js';
import { isInline, itemAt, joined, names, push, recordOf, rowsOf, sizeOf, trimmed } from './plain-tools.js';
import { getTypeContract } from './type-contracts.js';

/** @typedef {import('./plain-tools.js').Data} Data */
/** @typedef {import('./binding.js').DocValues} DocValues */

const call = Reflect.apply, keysOf = Object.keys;
const MAX_DEPTH = 64, MAX_VALUES = 250000;
/** The types that keep their look around a value. */
const LOOKS = names(['heading', 'quote', 'callout']);
const ADDRESS = names(['media', 'link']);

/** What readers get of a block that a field fills: its value alone. @param {Data} d @param {Data} binding
 * @param {DocValues} doc @returns {Data} */
function filledIn(d, binding, doc) {
  // A type nobody knows keeps its neutral line.
  if (isUnknown(d)) return { ...(d.id !== undefined && { id: d.id }), type: d.type };
  const contract = typeof d.type === 'string' ? getTypeContract(d.type) : null;
  const inline = d.type === undefined || isInline(d.type);
  /** @type {Data} */ const out = { ...(d.id !== undefined && { id: d.id }),
    type: LOOKS[d.type] ? d.type : inline ? 'text' : 'paragraph', text: '' };
  if (typeof d.level === 'number') out.level = d.level;
  if (ADDRESS[binding.mode ?? contract?.bindingModes[0]]) return out;
  const { field, fallback } = binding, probe = { id: '', type: 'text', binding: { field, fallback } };
  const value = resolveBlockValue(/** @type {any} */ (probe), doc);
  const runs = plainRuns(typeof value === 'boolean' ? `${value}` : value), text = textOf(runs);
  if (!trimmed(text)) return out;
  // A heading and a run take plain words on one row.
  out.text = d.type === 'heading' || inline ? joined(rowsOf(text), ' ') : typeof value === 'object' ? richText(runs)
    : text;
  return out;
}

/** Whether a figure's child is something other than its picture. @param {Data} d */
function aroundWords(d) {
  const type = d.type === 'figure' ? recordOf(d.child)?.type : undefined;
  return typeof type === 'string' && type !== 'image' && type !== 'figure';
}

/** @template B @param {B} block @param {DocValues} doc @returns {B} */
export function liveParts(block, doc) {
  const values = /** @type {DocValues} */ (recordOf(doc) ?? {});
  let left = MAX_VALUES;
  /** @param {any} value @param {number} depth @param {boolean} inside an older container @returns {any} */
  function visit(value, depth, inside) {
    if (value === null || typeof value !== 'object') return value;
    if (depth > MAX_DEPTH || left-- <= 0) return inside ? undefined : value;
    const d = recordOf(value);
    if (!d) {
      const size = sizeOf(value);
      let same = true;
      /** @type {any[]} */ const items = [];
      for (let i = 0; i < size && left > 0; i++) {
        const item = itemAt(value, i), next = visit(item, depth + 1, inside);
        same &&= next === item;
        push(items, next);
      }
      return same && (items.length === size || !inside) ? value : items;
    }
    const older = isOlder(d.type), binding = depth ? recordOf(d.binding) : null;
    if (binding && (inside || older)) return filledIn(d, binding, values);
    const keys = call(keysOf, undefined, [d]);
    let same = true;
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      if (key === 'marks' || key === 'binding') continue;
      const next = visit(d[key], depth + 1, inside || older || (d.type === 'callout' && key === 'slots')
        || (key === 'child' && aroundWords(d)));
      if (next === d[key]) continue;
      same = false;
      d[key] = next;
    }
    return same ? value : { ...d };
  }
  return visit(block, 0, false);
}
