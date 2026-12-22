// The blocks inside a block, each with the value its document field has now, for Web. bound-display.js fills the outer
// block; a nested one used to show its stored words, its fallback or nothing. Only a block with a live value is
// touched, and the rest is handed back as it is. Read as own data, a bounded number of values, with built-ins taken at
// load.
import { projectBlock } from './binding.js';
import { plainRuns, textOf } from './plain-runs.js';
import { itemAt, joined, push, recordOf, rowsOf, sizeOf } from './plain-tools.js';
import { filled } from './plain-words.js';
import { getTypeContract } from './type-contracts.js';

/** @typedef {import('./plain-tools.js').Data} Data */
/** @typedef {import('./binding.js').DocValues} DocValues */

const call = Reflect.apply, keysOf = Object.keys;
const MAX_DEPTH = 64, MAX_VALUES = 250000;

/** A value as one row of plain words. @param {unknown} value */
const plain = (value) => joined(rowsOf(textOf(plainRuns(value))), ' ');

/** A nested block with its field's value, or undefined when it has no field or the field has no value now. The value
 * takes the place of everything stored under it, whatever kind of value it is.
 * @param {Data} d @param {DocValues} doc */
function live(d, doc) {
  if (typeof d.type !== 'string' || !recordOf(d.binding)) return undefined;
  const { fallback: _, ...binding } = /** @type {Data} */ (recordOf(d.binding));
  const block = /** @type {any} */ ({ ...d, binding }), next = /** @type {any} */ (projectBlock(block, doc));
  if (next === block) return undefined;
  const { content: value } = next, modes = getTypeContract(d.type)?.bindingModes ?? [];
  const content = typeof value === 'number' || typeof value === 'boolean' ? `${value}` : value;
  const mode = binding.mode ?? modes[0], { binding: __, ...shown } = next;
  // A type with no place for a value is the value itself. A Hero's place is not one Web draws.
  if (!modes.length || d.type === 'hero') return filled(d, content);
  if (mode === 'media' || mode === 'link') {
    const address = mode === 'media' ? recordOf(value)?.src ?? value : value;
    return typeof address === 'string' ? shown : filled({ id: d.id, type: 'paragraph' }, content);
  }
  const words = plain(content);
  if (d.type === 'heading') return { ...shown, content: words, text: words, heading: words };
  if (modes[0] === 'link') return { ...shown, text: words, label: words };
  const { code: ___, value: ____, slots: _____, ...rest } = shown;
  // Code takes plain words only.
  const text = modes.length > 1 ? content : words;
  return { ...rest, content: text, text };
}

/** @template B @param {B} block @param {DocValues} doc @returns {B} */
export function liveParts(block, doc) {
  const values = recordOf(doc);
  if (!values || !call(keysOf, undefined, [values]).length) return block;
  let left = MAX_VALUES;
  /** @param {any} value @param {number} depth @returns {any} */
  function visit(value, depth) {
    if (value === null || typeof value !== 'object' || depth > MAX_DEPTH || left-- <= 0) return value;
    const d = recordOf(value);
    if (!d) {
      const size = sizeOf(value);
      let same = true;
      /** @type {any[]} */ const items = [];
      for (let i = 0; i < size && left > 0; i++) {
        const item = itemAt(value, i), next = visit(item, depth + 1);
        same &&= next === item;
        push(items, next);
      }
      return same || items.length < size ? value : items;
    }
    const filledIn = depth ? live(d, doc) : undefined;
    if (filledIn) return filledIn;
    const keys = call(keysOf, undefined, [d]);
    let same = true;
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i], next = key === 'marks' || key === 'binding' ? d[key] : visit(d[key], depth + 1);
      if (next === d[key]) continue;
      same = false;
      d[key] = next;
    }
    return same ? value : { ...d };
  }
  return visit(block, 0);
}
