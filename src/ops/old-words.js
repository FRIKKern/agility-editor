// The other keys an old page keeps a block's words in (../model/word-keys.js). Only a block that has one can change it:
// a new block keeps its words in the keys patch-block.js names, and an edit writes those too.
import { isDataRecord } from '../model/intent.js';
import { paragraphRuns } from '../model/paragraph-runs.js';

const nonblank = (/** @type {unknown} */ value) => typeof value === 'string' && value.trim().length > 0;
const string = (/** @type {unknown} */ value) => typeof value === 'string';
/** Plain words where there was a list: one of one text, or of none. @param {any} value */
const plainList = (value) => Array.isArray(value) && (!value.length || (value.length === 1 && isDataRecord(value[0])
  && Object.keys(value[0]).join() === 'type,value' && value[0].type === 'text' && nonblank(value[0].value)));

/** The field each block's words belong to, which a binding fills, and the other keys they can be in.
 * @type {Record<string, [string, ...string[]]>} */
const OLD = {
  heading: ['heading', 'text', 'content', 'title', 'name'],
  paragraph: ['text', 'content', 'title', 'name'],
  callout: ['text', 'content', 'label', 'name'],
  quote: ['text', 'content', 'label', 'title', 'name'],
};
/** A paragraph with marks (`portableParagraph`) is written over one, never over plain words. */
const isFormatted = (/** @type {any} */ value) => !!value?.blocks
  && !!paragraphRuns(value)?.some(({ text }) => text.trim());
const isOld = (/** @type {string} */ kind, /** @type {string} */ field) =>
  Object.hasOwn(OLD, kind) && OLD[kind].indexOf(field) > 0;

/** The field to ask a binding about when `field` is changed. @param {string} kind @param {string} field */
export const boundWith = (kind, field) =>
  isOld(kind, field) || (kind === 'callout' && field === 'slots') ? OLD[kind][0] : field;

/** What may be written in `field` over `was`, what it holds; undefined when it isn't such a key. Only a list in
 * `content` is written over, and a paragraph's title may be taken away. A heading's or a paragraph's `name` is changed
 * only along with the words that take its place: Undo of those counts on it (../element/words-back.js).
 * @param {string} kind @param {string} field @param {unknown} was @param {readonly string[]} all the fields changed
 * @returns {((value: unknown) => boolean) | undefined} */
export function oldField(kind, field, was, all) {
  if (kind === 'paragraph' && /^(text|content)$/.test(field) && isFormatted(was)) return isFormatted;
  if (was == null || !isOld(kind, field)) return undefined;
  if (field === 'name' && /^(heading|paragraph)$/.test(kind) && !all.includes(OLD[kind][0])) return undefined;
  if (field === 'content') return Array.isArray(was) ? plainList : undefined;
  return kind === 'paragraph' && field === 'title' ? string : nonblank;
}
