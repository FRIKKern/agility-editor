// A block bound to a field the document's list lacks. The inspector, Check page, Email and Terminal name that field as
// the author wrote it, in quotes, as Field name does a taken name, and say the document no longer has it.
// The list is read as data, through one reader per call (missing-field-read.js): each entry and its `name` count
// only as own enumerable data properties, described once, so a hole is never filled from Array.prototype, an
// inherited or getter `name` names nothing, and a replaced Array or String method changes no answer. A list a proxy
// trap makes unreadable, or one past the reader's budget, lacks nothing, and nothing here throws on it.

import { withReader } from './missing-field-read.js';

/** Said after the field's quoted name: "Filled from “intro”, which the document no longer has." */
export const NO_LONGER = 'which the document no longer has';

/** Said after the block's name in Email and Terminal: "“intro” — The document no longer has this field." */
export const GONE = 'The document no longer has this field';

/** GONE in the middle of a sentence, made once at load so a replaced String method cannot change it. */
const GONE_LOWER = `${GONE[0].toLowerCase()}${GONE.slice(1)}`;

/**
 * Whether `fields`, the document's list, lacks `field`. A host that keeps no list lacks nothing, and so does a list
 * that cannot be read. Never throws.
 * @param {unknown} field @param {unknown} [fields] @returns {boolean}
 */
export function fieldGone(field, fields) {
  if (typeof field !== 'string') return false;
  try {
    return withReader((read) => {
      const got = read.has(fields, field, 0);
      return got.ok && got.value === false;
    }, false);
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
