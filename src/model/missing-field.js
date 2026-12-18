// A block bound to a field the document's list lacks. The inspector, Check page, Email and Terminal name that field as
// the author wrote it, in quotes, as Field name does a taken name, and say the document no longer has it.
// The list is read as data: each entry and its `name` count only as own enumerable data properties, read once, so a
// hole is never filled from Array.prototype, an inherited or getter `name` names nothing, and a replaced Array or
// String method changes no answer. A list a proxy trap makes unreadable lacks nothing, and nothing here throws on it.

const isArray = Array.isArray, describe = Object.getOwnPropertyDescriptor, hasOwn = Object.hasOwn;
const isSafeInteger = Number.isSafeInteger;

/** Said after the field's quoted name: "Filled from “intro”, which the document no longer has." */
export const NO_LONGER = 'which the document no longer has';

/** Said after the block's name in Email and Terminal: "“intro” — The document no longer has this field." */
export const GONE = 'The document no longer has this field';

/** GONE in the middle of a sentence, made once at load so a replaced String method cannot change it. */
const GONE_LOWER = `${GONE[0].toLowerCase()}${GONE.slice(1)}`;

/** An own data property's value, read once. `listed` asks for an enumerable one; an array's own `length` is not
 * enumerable. A key that is absent, or an accessor, holds none. A trap that throws is left to fieldGone.
 * @param {object} record @param {string} key @param {boolean} listed */
function own(record, key, listed) {
  const found = describe(record, key);
  return found === undefined || !hasOwn(found, 'value') || (listed && found.enumerable !== true) ? undefined
    : found.value;
}

/** Whether the array `fields` holds an entry, an object that is not an array, whose own `name` is `field`; true too
 * when its length cannot be read, so an unreadable list lacks nothing. @param {object} fields @param {string} field */
function listed(fields, field) {
  const length = own(fields, 'length', false);
  if (typeof length !== 'number' || !isSafeInteger(length) || length < 0 || length > 4294967295) return true;
  for (let i = 0; i < length; i += 1) {
    const entry = own(fields, `${i}`, true);
    if (entry !== null && typeof entry === 'object' && !isArray(entry) && own(entry, 'name', true) === field) {
      return true;
    }
  }
  return false;
}

/**
 * Whether `fields`, the document's list, lacks `field`. A host that keeps no list lacks nothing, and so does a list
 * that cannot be read. Never throws.
 * @param {unknown} field @param {unknown} [fields] @returns {boolean}
 */
export function fieldGone(field, fields) {
  if (typeof field !== 'string') return false;
  try {
    if (!isArray(fields)) return false;
    return !listed(/** @type {object} */ (fields), field);
  } catch {
    return false;
  }
}

/** A name for the sentence: the string as it is, anything else as nothing. @param {unknown} value
 * @param {string} fallback */
const text = (value, fallback) => (typeof value === 'string' ? value : fallback);

/** "This block is filled from “intro”, which the document no longer has."
 * @param {unknown} field @param {unknown} [who] */
export const goneWords = (field, who) =>
  `${text(who, 'This block')} is filled from “${text(field, '')}”, ${NO_LONGER}.`;

/** A canvas box's words for the missing field: "[“intro”: the document no longer has this field]".
 * @param {unknown} field */
export const goneText = (field) => `[“${text(field, '')}”: ${GONE_LOWER}]`;
