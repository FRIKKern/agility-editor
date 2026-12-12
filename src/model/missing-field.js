// A block bound to a field the document's list lacks. The inspector, Check page, Email and Terminal name that field as
// the author wrote it, in quotes, as Field name does a taken name, and say the document no longer has it.

/** Said after the field's quoted name: "Filled from “intro”, which the document no longer has." */
export const NO_LONGER = 'which the document no longer has';

/** Said after the block's name in Email and Terminal: "“intro” — The document no longer has this field." */
export const GONE = 'The document no longer has this field';

/**
 * Whether `fields`, the document's list, lacks `field`. A host that keeps no list lacks nothing.
 * @param {string} field @param {readonly { name: string }[]} [fields]
 */
export const fieldGone = (field, fields) => Array.isArray(fields) && !fields.some(({ name }) => name === field);

/** "This block is filled from “intro”, which the document no longer has."
 * @param {string} field @param {string} [who] */
export const goneWords = (field, who = 'This block') => `${who} is filled from “${field}”, ${NO_LONGER}.`;

/** A canvas box's words for the missing field: "[“intro”: the document no longer has this field]".
 * @param {string} field */
export const goneText = (field) => `[“${field}”: ${GONE[0].toLowerCase()}${GONE.slice(1)}]`;
