// insert-after: the seam 2 verb that puts one block right after another, shaped as Barkpark's golden
// (goldens/ops/insert-after.json: { op, afterId, block }). It acts on one section's own blocks, the list the element
// edits, so block order stays the reading order (seam 1 rule 8). Pure, and its inverse is plain data: a remove-block.
// It takes no field beyond the golden's that would change the result: Patch ignores keys it does not know, so a key
// the element acted on would make host and element disagree. `places` is refused for that reason.

import { validateSection } from '../model/place.js';
import { OpRefused } from './place.js';

/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {{ op: 'remove-block', section?: string, id: string }} RemoveBlockOp */
/** @typedef {{ op: 'insert-after', section?: string, afterId: string, block: Block }} InsertAfterOp */

/** @param {unknown} v @returns {v is Record<string, any>} */
export const isRecord = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isId = (/** @type {unknown} */ v) => typeof v === 'string' && v !== '';
const key = (/** @type {{ code: string, path: string }} */ f) => `${f.code} ${f.path}`;
/** `op`'s own `key`, never one only Object.prototype holds.
 * @template {object} R
 * @template {string} K
 * @param {R} op @param {K} key
 * @returns {(K extends keyof R ? R[K] : unknown) | undefined} */
export function opField(op, key) {
  if (!Object.hasOwn(/** @type {object} */ (op), key)) return undefined;
  return /** @type {K extends keyof R ? R[K] : unknown} */ (/** @type {Record<string, unknown>} */ (op)[key]);
}

/**
 * Checks an op names `verb` and this section, and that the section has a block list.
 * @param {unknown} section @param {unknown} op @param {string} verb
 * @returns {asserts op is Record<string, any>}
 */
export function checkTarget(section, op, verb) {
  if (!isRecord(op) || opField(op, 'op') !== verb) throw new OpRefused('op', `expected a ${verb} op`);
  if (!isRecord(section) || !Array.isArray(section.blocks))
    throw new OpRefused('section', 'expected a section with a list of blocks');
  const target = opField(op, 'section');
  if (target !== undefined && target !== section.id)
    throw new OpRefused('section', `the op is for section ${target}, not ${section.id}`);
}

/** The section after `next`, or a refusal when it holds a seam 1 fault that `section` did not. */
export function refuseNewFaults(/** @type {any} */ section, /** @type {any} */ next, /** @type {string} */ verb) {
  const before = new Set(validateSection(section).map(key));
  const faults = validateSection(next).filter((f) => !before.has(key(f)));
  if (faults.length) throw new OpRefused('invalid', `${verb} would break seam 1: ${faults[0].message}`, faults);
  return next;
}

/** @param {Section} section @param {unknown} op @returns {{ section: Section, inverse: RemoveBlockOp }} */
export function applyInsertAfter(section, op) {
  checkTarget(section, op, 'insert-after');
  const [block, afterId, target] = ['block', 'afterId', 'section'].map((name) => opField(op, name));
  if (!isRecord(block) || !isId(block.id) || !isId(block.type))
    throw new OpRefused('block', 'insert-after adds one block that has an id and a type');
  if (opField(op, 'places') !== undefined) throw new OpRefused('places', 'Barkpark\'s insert-after takes no places');
  const index = section.blocks.findIndex((b) => b?.id === afterId);
  if (!isId(afterId) || index < 0) throw new OpRefused('block', `${afterId} is not a block of this section`);
  if (section.blocks.some((b) => b?.id === block.id))
    throw new OpRefused('id', `${block.id} is already a block of this section`);
  const next = structuredClone(section);
  next.blocks.splice(index + 1, 0, /** @type {Block} */ (structuredClone(block)));
  return {
    section: refuseNewFaults(section, next, 'insert-after'),
    inverse: { op: 'remove-block', ...(target !== undefined && { section: target }), id: block.id },
  };
}
