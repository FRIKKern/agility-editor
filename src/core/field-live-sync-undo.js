// The undo side of field-live-sync.js: the edit's options read as destructuring reads them, the state rebuilt with
// new blocks as a spread builds it, and the op that replays only the slots one gesture changed. Each reads its input
// once per call, as own data, through field-live-sync-read.js, with every built-in taken at load: no getter runs,
// and a restored block is rebuilt from descriptor copies with no prototype, so no key planted on Object.prototype
// turns into a getter or setter.
import { applyBindingOp } from '../ops/binding.js';
import { OpRefused } from '../ops/place.js';
import { blocksOf, descriptorAt, descriptors, itemAt, own, spread } from './field-live-sync-data.js';
import { dataAt, MISSING, newCall, put, slot, touch, typeError, visit, within } from './field-live-sync-read.js';

/** @typedef {import('./field-live-sync-read.js').Call} Call */
/** @typedef {import('../ops/binding.js').BindingState} BindingState */
/** @typedef {[key: PropertyKey, descriptor: PropertyDescriptor | undefined]} Slot */
/** @typedef {{ id: unknown, slots: Slot[] }} BlockChange */
/** @typedef {{ section: BindingState, inverse: HistoryOp }} HistoryResult */
/** @typedef {{ [APPLY]: (state: BindingState) => HistoryResult }} HistoryOp */

const apply = Reflect.apply, create = Object.create, remove = Reflect.deleteProperty;
export const APPLY = Symbol('field live sync');
const LABEL = 'Edited a field';

/** The edit's options as destructuring reads them, from own data: `readOnly`, `label` (a default when undefined),
 * and the rest of the enumerable own keys as the gesture's options, in a record with no prototype.
 * @param {Call} call @param {unknown} options */
export function editOptions(call, options) {
  const entry = visit(call, options, 0);
  if (options === null || options === undefined) typeError(`cannot destructure ${options}`);
  /** @type {Record<PropertyKey, unknown>} */ const step = { __proto__: null };
  let readOnly, label = LABEL;
  for (let i = 0; entry !== null && i < entry.keys.length; i++) {
    const key = entry.keys[i], record = /** @type {object} */ (options), found = slot(record, entry, key);
    if (found === MISSING) return typeError('a listed option has no descriptor');
    const enumerable = /** @type {PropertyDescriptor} */ (found).enumerable === true;
    if (key !== 'readOnly' && key !== 'label' && !enumerable) continue;
    // Each option value read is counted, as every visit is.
    const value = dataAt(record, entry, key);
    touch(call, 1);
    if (key === 'readOnly') readOnly = value;
    else if (key === 'label') label = value === undefined ? LABEL : value;
    else put(step, key, value);
  }
  return { __proto__: null, readOnly, label, step };
}

/** `state` with its section's blocks replaced, as `{ ...state, section: { ...state.section, blocks } }` builds it.
 * @param {Call} call @param {unknown} state @param {unknown[]} blocks */
export function withBlocks(call, state, blocks) {
  const next = spread(call, state, 0, true);
  put(next, 'section', sectionWith(call, state, blocks));
  return next;
}

/** The state's section with `blocks`, as `{ ...state.section, blocks }` builds it. @param {Call} call
 * @param {unknown} state @param {unknown[]} blocks */
function sectionWith(call, state, blocks) {
  const section = spread(call, own(call, state, 'section', 0), 1, true);
  put(section, 'blocks', blocks);
  return section;
}

/** Replays only the field and block slots changed by this gesture, reading the state it is applied to once.
 * @param {unknown} value @param {BlockChange[]} changes @returns {HistoryOp}
 */
export function restore(value, changes) {
  return { [APPLY]: (state) => {
    const call = newCall();
    return within(call, () => {
      const doc = value ? applyBindingOp(state, /** @type {never} */ (value)) : undefined;
      /** @type {BlockChange[]} */ const back = [];
      const list = blocksOf(call, state);
      /** @type {unknown[]} */ const blocks = [];
      for (let i = 0; i < list.length; i++) {
        const block = itemAt(list, i), id = own(call, block, 'id', 3);
        /** @type {Slot[] | undefined} */ let slots;
        for (let j = changes.length - 1; slots === undefined && j >= 0; j--) {
          if (changes[j].id === id) slots = changes[j].slots;
        }
        put(blocks, i, block);
        if (!slots) continue;
        const { proto, out } = descriptors(call, block, 3);
        /** @type {Slot[]} */ const reverse = [];
        for (let j = 0; j < slots.length; j++) {
          const key = slots[j][0], entry = slots[j][1];
          put(reverse, j, [key, descriptorAt(call, block, key, 3)]);
          if (entry) put(out, key, entry);
          else apply(remove, undefined, [out, key]);
        }
        put(back, back.length, { id, slots: reverse });
        put(blocks, i, apply(create, undefined, [proto, out]));
      }
      if (back.length !== changes.length) throw new OpRefused('block', 'history needs the original bound blocks');
      const next = spread(call, state, 0, true);
      const after = doc ? own(call, own(call, doc, 'state', 0), 'doc', 1) : undefined;
      put(next, 'doc', after ?? own(call, state, 'doc', 0));
      put(next, 'section', changes.length ? sectionWith(call, state, blocks) : own(call, state, 'section', 0));
      const inverse = doc ? own(call, doc, 'inverse', 0) : undefined;
      return { section: /** @type {BindingState} */ (/** @type {unknown} */ (next)), inverse: restore(inverse, back) };
    });
  } };
}
