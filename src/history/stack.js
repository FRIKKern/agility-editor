// Keep the arrangement default here so text-only consumers use the same transactions without the place verbs.
import { applyOp } from '../ops/place.js';
import { createTransactions } from './transactions.js';

export { HistoryError, PERSON, optionsOf, selectionOf } from './transactions.js';
export const STANDALONE_HISTORY = Symbol('standalone history');
export const ADDED_TEXT = Symbol('a text opened by the palette');

/** @typedef {import('./transactions.js').Apply} Apply */
/** @typedef {import('./transactions.js').Entry} Entry */
/** @typedef {import('./transactions.js').Step} Step */
/** @typedef {import('./transactions.js').Side} Side */
/** @typedef {import('./transactions.js').Selection} Selection */

/** @param {{ apply?: Apply, limit?: number }} [options] */
export function createStack(options) {
  return createTransactions(options, applyOp);
}
