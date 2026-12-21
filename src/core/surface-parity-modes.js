// The binding modes a block's binding fits in surface-parity.js, as binding.js's bindingFinding decides them, read
// through the call's shared reader (surface-parity-read.js): the binding, schema and fields are own data read once,
// the tables have no prototype, and lists are walked by index, so no live Array, Map or Set member decides a mode.
import { fieldPath } from '../model/binding.js';
import { BLOCK_CONTRACTS } from '../model/contracts.js';
import { append, EMPTY, newRecord, put } from './surface-parity-read.js';

/** @typedef {import('./surface-parity-read.js').Data} Data */
/** @typedef {import('./surface-parity-read.js').Reader} Reader */

// Each mode has a representative field type for validation when the caller has no schema.
const MODE_TYPES = [
  ['text', 'string'], ['rich', 'portableDoc'], ['media', 'image'], ['link', 'url'], ['value', 'number'],
];
// The mode each field type binds with, and the modes a block type allows, as binding.js checks a binding.
/** @type {Record<string, string>} */
const FIELD_MODES = { __proto__: null, string: 'text', text: 'text', portableDoc: 'rich', image: 'media', url: 'link',
  boolean: 'value', number: 'value' };
/** @type {Record<string, string[]>} */
const BLOCK_MODES = { __proto__: null, heading: ['text'], text: ['text', 'rich'], paragraph: ['text', 'rich'],
  'rich-text': ['rich', 'text'], image: ['media'], figure: ['media'], link: ['link'], button: ['link'] };
/** Each palette type's binding modes, copied at load. @type {Record<string, string[]>} */
const CONTRACT_MODES = newRecord();
const PALETTE = ['heading', 'paragraph', 'figure', 'image', 'action', 'quote', 'callout', 'cards'];
for (let k = 0; k < PALETTE.length; k++) {
  const type = PALETTE[k], modes = BLOCK_CONTRACTS[type]?.bindingModes;
  /** @type {string[]} */ const copy = [];
  for (let i = 0; modes && i < modes.length; i++) append(copy, modes[i]);
  if (modes) put(CONTRACT_MODES, type, copy);
}

/** @param {readonly string[]} list @param {unknown} value */
export function holds(list, value) {
  for (let i = 0; i < list.length; i++) if (list[i] === value) return true;
  return false;
}

/** Whether a binding with `mode` fits, as binding.js's bindingFinding decides for the block with that mode.
 * @param {Reader} read @param {Data} block @param {Data} binding @param {string} mode @param {string} fieldType
 * @param {unknown} schema */
function fits(read, block, binding, mode, fieldType, schema) {
  const field = binding.field;
  if (!fieldPath(field)) return false;
  /** @type {unknown} */ let type = schema == null ? fieldType : undefined;
  const fields = schema == null ? null : read.list((read.data(schema) ?? EMPTY).fields);
  for (let i = 0; fields && i < fields.length; i++) {
    const entry = read.data(fields[i]);
    if (entry !== null && entry.name === field) {
      type = entry.type;
      break;
    }
  }
  const fieldMode = typeof type === 'string' ? FIELD_MODES[type] : undefined;
  const allowed = typeof block.type === 'string' ? BLOCK_MODES[block.type] : undefined;
  if (fieldMode === undefined || (allowed && !holds(allowed, fieldMode)) || fieldMode !== mode) return false;
  return binding.fallback === undefined || typeof binding.fallback === 'string';
}

/** @param {Reader} read @param {Data} block @param {unknown} schema @returns {string[]} */
export function bindingModes(read, block, schema) {
  const binding = read.data(block.binding) ?? EMPTY;
  const contract = typeof block.type === 'string' ? CONTRACT_MODES[block.type] : undefined;
  /** @type {string[]} */ const modes = [];
  for (let i = 0; i < MODE_TYPES.length; i++) {
    const mode = MODE_TYPES[i][0];
    if (binding.mode !== undefined && binding.mode !== mode) continue;
    if (contract?.length && !holds(contract, mode)) continue;
    if (fits(read, block, binding, mode, MODE_TYPES[i][1], schema)) append(modes, mode);
  }
  return modes;
}
