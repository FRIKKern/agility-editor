// append-block: a seam 2 verb the element refuses. Barkpark's Patch (patch.ex; goldens/ops/append-block.json:
// { op, block }) appends to the document's top level `blocks` and ignores any `section`, so the block lands after
// the section, not inside it. The element edits one section's blocks and cannot follow it there, and applying it to
// the section instead would leave host and element disagreeing. A host or gesture that wants a block at the end of
// a section sends insert-after the section's last block, which Patch finds anywhere in the tree.
//
// It reads only own data properties, through built-ins saved at load, so a getter, a hostile or revoked proxy, a
// polluted prototype or a replaced built-in cannot change which refusal comes back, or make it something else.

import { OpRefused } from './place.js';

/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {{ op: 'append-block', section?: string, block: Block }} AppendBlockOp */

const GLOBAL = globalThis;
const REFLECT = GLOBAL.Reflect;
const apply = REFLECT.apply, construct = REFLECT.construct;
const ownDescriptor = REFLECT.getOwnPropertyDescriptor, defineOwn = REFLECT.defineProperty;
const hasOwn = GLOBAL.Object.hasOwn, isArray = GLOBAL.Array.isArray;
const ObjectCtor = GLOBAL.Object, ArrayCtor = GLOBAL.Array, ErrorCtor = GLOBAL.Error, StringCtor = GLOBAL.String;
const NONE = { __proto__: null };

/** An OpRefused built with the saved Error and own data fields, so a setter planted on a prototype for `name`,
 * `code` or `findings` never runs. @param {string} code @param {string} message @returns {Error} */
function refusal(code, message) {
  const error = construct(ErrorCtor, [message], OpRefused);
  const fields = [['name', 'OpRefused'], ['code', code], ['findings', []]];
  for (let i = 0; i < 3; i += 1) {
    apply(defineOwn, REFLECT, [error, fields[i][0],
      { __proto__: null, value: fields[i][1], writable: true, enumerable: true, configurable: true }]);
  }
  return error;
}

/** Whether `v` is an object that is not an array; a revoked proxy is neither. @param {unknown} v */
function isRecord(v) {
  if (v === null || typeof v !== 'object') return false;
  try { return !apply(isArray, ArrayCtor, [v]); } catch { return false; }
}

/** The value of `record`'s own data property `key`: undefined when it has none, NONE for an accessor or a read
 * that throws. @param {object} record @param {string} key */
function ownValue(record, key) {
  try {
    const d = apply(ownDescriptor, REFLECT, [record, key]);
    if (d === undefined) return undefined;
    return apply(hasOwn, ObjectCtor, [d, 'value']) ? d.value : NONE;
  } catch { return NONE; }
}

/** Text for a refusal: a primitive as String writes it, anything else by its kind. Only listed primitives reach
 * String, so an object whose typeof is 'undefined' (a browser's legacy all-collection) is shown as an object.
 * @param {unknown} v */
function shown(v) {
  const kind = typeof v;
  if (v === undefined || v === null || kind === 'string' || kind === 'number' || kind === 'boolean'
    || kind === 'bigint' || kind === 'symbol') return apply(StringCtor, undefined, [v]);
  return kind === 'function' ? 'a function' : 'an object';
}

/** Always refuses: see the note at the top. @param {Section} section @param {unknown} op @returns {never} */
export function applyAppendBlock(section, op) {
  const verb = isRecord(op) ? ownValue(/** @type {object} */ (op), 'op') : NONE;
  if (verb !== 'append-block') throw refusal('op', 'expected a append-block op');
  const blocks = isRecord(section) ? ownValue(/** @type {object} */ (section), 'blocks') : NONE;
  let list = false;
  try { list = blocks !== NONE && apply(isArray, ArrayCtor, [blocks]); } catch { list = false; }
  if (!list) throw refusal('section', 'expected a section with a list of blocks');
  const target = ownValue(/** @type {object} */ (op), 'section');
  if (target === NONE) throw refusal('section', 'the op names its section through an accessor');
  if (target !== undefined) {
    const id = ownValue(/** @type {object} */ (section), 'id');
    if (id === NONE) throw refusal('section', 'the section names its id through an accessor');
    if (target !== id) throw refusal('section', `the op is for section ${shown(target)}, not ${shown(id)}`);
  }
  throw refusal('append-block', 'append-block adds to the document\'s top level, outside this section; '
    + 'send insert-after the section\'s last block instead');
}
