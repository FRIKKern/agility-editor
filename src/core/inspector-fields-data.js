// The own-data helpers the field inspector's files share: defining a slot, and reading one off an object this module,
// a delegate or a thrown error built, never through a getter or a prototype. Every built-in is taken at load.
const apply = Reflect.apply, construct = Reflect.construct, define = Reflect.defineProperty;
const describe = Reflect.getOwnPropertyDescriptor, hasOwn = Object.hasOwn, TypeErrorCtor = TypeError;

/** Defines `value` at `key` as own data, so no planted setter runs. @param {object} target @param {PropertyKey} key
 * @param {unknown} value */
export function put(target, key, value) {
  apply(define, undefined, [target, key,
    { __proto__: null, value, writable: true, enumerable: true, configurable: true }]);
}

/** Appends `value` to a list this module built. @param {unknown[]} list @param {unknown} value */
export const append = (list, value) => put(list, list.length, value);

/** Whether `record` has `key` as an own data slot. For objects this module or a delegate built.
 * @param {unknown} record @param {PropertyKey} key */
export function hasData(record, key) {
  if (record === null || typeof record !== 'object') return false;
  try {
    const slot = apply(describe, undefined, [record, key]);
    return slot !== undefined && apply(hasOwn, undefined, [slot, 'value']);
  } catch {
    return false;
  }
}

/** `record`'s own data value at `key`, never a prototype's or a getter's. For objects this module, a delegate or a
 * thrown error built. @param {unknown} record @param {PropertyKey} key @returns {unknown} */
export const ownValue = (record, key) => hasData(record, key)
  ? /** @type {PropertyDescriptor} */ (apply(describe, undefined, [record, key])).value : undefined;

/** What a value that cannot be copied as own data throws, with the code main gave it. */
export function invalidContent() {
  const error = construct(TypeErrorCtor, []);
  put(error, 'code', 'binding-value');
  return error;
}

