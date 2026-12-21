// The own-data helpers the field inspector's files share: defining a slot, and reading one off an object this module,
// a delegate or a thrown error built, never through a getter or a prototype. Every built-in is taken at load.
const apply = Reflect.apply, construct = Reflect.construct, define = Reflect.defineProperty;
const describe = Reflect.getOwnPropertyDescriptor, hasOwn = Object.hasOwn, TypeErrorCtor = TypeError;
const freeze = Object.freeze;

/** Defines `value` at `key` as own data, so no planted setter runs. @param {object} target @param {PropertyKey} key
 * @param {unknown} value */
export function put(target, key, value) {
  apply(define, undefined, [target, key,
    { __proto__: null, value, writable: true, enumerable: true, configurable: true }]);
}

/** Appends `value` to a list this module built. @param {unknown[]} list @param {unknown} value */
export const append = (list, value) => put(list, list.length, value);

/** What ownSlot gives for a key that is no own data slot. */
export const MISSING = freeze({ __proto__: null });

/** `record`'s own data value at `key`, from one descriptor read, or MISSING: never a prototype's or a getter's. For
 * objects this module, a delegate or a thrown error built. @param {unknown} record @param {PropertyKey} key */
export function ownSlot(record, key) {
  if (record === null || typeof record !== 'object') return MISSING;
  try {
    const slot = apply(describe, undefined, [record, key]);
    return slot !== undefined && apply(hasOwn, undefined, [slot, 'value']) ? slot.value : MISSING;
  } catch {
    return MISSING;
  }
}

/** Whether `record` has `key` as an own data slot. @param {unknown} record @param {PropertyKey} key */
export const hasData = (record, key) => ownSlot(record, key) !== MISSING;

/** `record`'s own data value at `key`, or undefined. @param {unknown} record @param {PropertyKey} key */
export function ownValue(record, key) {
  const value = ownSlot(record, key);
  return value === MISSING ? undefined : value;
}

/** What a value that cannot be copied as own data throws, with the code main gave it. */
export function invalidContent() {
  const error = construct(TypeErrorCtor, []);
  put(error, 'code', 'binding-value');
  return error;
}

