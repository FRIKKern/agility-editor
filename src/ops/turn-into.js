// Seam 2 rule 3: an acknowledged conversion and its exact, single-op inverse.

import { planTurnInto, TurnIntoPlanError } from '../model/contracts.js';
import { getTypeContract } from '../model/type-contracts.js';
import { OpRefused } from './place.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {{ id: string, section?: string, ifRev?: string }} OpTarget */
/** @typedef {OpTarget & { op: 'turn-into', type: string, map: Record<string, string>, drops: string[] }} TurnIntoOp */
/** @typedef {OpTarget & { op: 'replace-block', block: Block }} ReplaceBlockOp */

// The op, the section and the block may be proxies or carry accessors, and Object.prototype or Array.prototype may be
// polluted. Each is read once, by its own data properties, and only an OpRefused ever leaves applyTurnInto.

/** Refusals this module made, told apart from what a trap threw by identity. */
const ours = new WeakSet();

/** @param {string} code @param {string} message @returns {never} */
function refuse(code, message) {
  const error = new OpRefused(code, message);
  ours.add(error);
  throw error;
}

/** `value`'s own enumerable data property `key`; no accessor runs and no prototype is reached. A trap's throw is
 * refused as `code`. @param {unknown} value @param {PropertyKey} key @param {string} code */
function own(value, key, code) {
  try {
    if (value === null || typeof value !== 'object') return undefined;
    const slot = Object.getOwnPropertyDescriptor(value, key);
    return slot?.enumerable && Object.hasOwn(slot, 'value') ? slot.value : undefined;
  } catch {
    return refuse(code, `the ${code} cannot be read`);
  }
}

/** A copy of JSON data in its own key order, whose records have no prototype, so no later read reaches
 * Object.prototype. An accessor, a hole, a cycle or what a trap makes unreadable is refused as `code`.
 * @param {unknown} value @param {string} code @param {Set<unknown>} [seen] @returns {any} */
function data(value, code, seen = new Set()) {
  const invalid = () => refuse(code, `the ${code} must be JSON data`);
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value !== 'object') return Number.isFinite(value) ? value : invalid();
  try {
    const list = Array.isArray(value), proto = Object.getPrototypeOf(value);
    if (seen.has(value) || proto !== (list ? Array.prototype : Object.prototype) && (list || proto !== null)) invalid();
    const keys = Reflect.ownKeys(value), length = list && Object.getOwnPropertyDescriptor(value, 'length')?.value;
    // Every index is read, so a hole cannot hide behind an extra key. The length is a safe integer before any
    // arithmetic (a proxy's may be an object that coerces differently each time), and the count bounds it.
    if (list && (!Number.isSafeInteger(length) || keys.length !== length + 1)) invalid();
    seen.add(value);
    const copy = list ? [] : Object.create(null);
    for (const key of list ? Array.from({ length }, (_, index) => String(index)) : keys) {
      const slot = Object.getOwnPropertyDescriptor(value, key);
      if (typeof key !== 'string' || !slot?.enumerable || !Object.hasOwn(slot, 'value')) invalid();
      const item = data(slot.value, code, seen);
      Object.defineProperty(copy, key, { value: item, enumerable: true, writable: true, configurable: true });
    }
    seen.delete(value);
    return copy;
  } catch (error) {
    if (ours.has(error)) throw error;
    return invalid();
  }
}

/** The section's own enumerable data properties, read once, in a copy the result is built from; an accessor is
 * refused, never run. @param {unknown} section @returns {Record<string, any>} */
function record(section) {
  const copy = {};
  try {
    if (section === null || typeof section !== 'object') return copy;
    for (const key of Reflect.ownKeys(section)) {
      const slot = Object.getOwnPropertyDescriptor(section, key);
      if (!slot?.enumerable) continue;
      if (!Object.hasOwn(slot, 'value')) throw 0;
      Object.defineProperty(copy, key, { value: slot.value, enumerable: true, writable: true, configurable: true });
    }
    return copy;
  } catch {
    return refuse('section', 'the section must be data');
  }
}

/** The section's block list as own items by index: a hole or an accessor is no block, and Array.prototype never
 * supplies one. @param {unknown} blocks */
function children(blocks) {
  try {
    if (!Array.isArray(blocks)) return refuse('block', 'the section has no block list');
    const length = Object.getOwnPropertyDescriptor(blocks, 'length')?.value;
    if (!Number.isSafeInteger(length) || length < 0 || length > 2 ** 32 - 1) throw 0;
    /** @type {any[]} */ const list = new Array(length);
    for (const key of Reflect.ownKeys(blocks)) {
      const index = typeof key === 'string' && /^(0|[1-9]\d*)$/.test(key) && Number(key) < length;
      const slot = index && Object.getOwnPropertyDescriptor(blocks, key);
      if (slot && Object.hasOwn(slot, 'value')) {
        Object.defineProperty(list, key, { value: slot.value, enumerable: true, writable: true, configurable: true });
      }
    }
    return list;
  } catch (error) {
    if (ours.has(error)) throw error;
    return refuse('section', 'the section cannot be read');
  }
}

/** @param {any} block @param {Record<string, any>} op @returns {Block} */
function converted(block, op) {
  const type = op.type, map = op.map;
  let plan;
  try {
    plan = planTurnInto(block, type, map === undefined ? undefined : data(map, 'map'));
  } catch (error) {
    if (error instanceof TurnIntoPlanError) refuse(error.code, error.message);
    throw error;
  }
  const { fields, drops } = plan;
  const stated = data(op.drops, 'drops');
  if (!Array.isArray(stated) || stated.length !== drops.length || drops.some((path, index) => path !== stated[index])) {
    throw new OpRefused('drops', 'turn-into needs the exact sorted loss ledger');
  }
  return { id: block.id, type, ...fields };
}

/** @param {Record<string, any>} op @returns {Block} */
function restored(op) {
  // Copied once first, so the id checked is the id restored.
  const copy = op.block === undefined ? undefined : data(op.block, 'op');
  if (!copy || own(copy, 'id', 'op') !== op.id) refuse('id', 'the inverse must restore the same block id');
  if (!getTypeContract(copy.type)) refuse('type', 'the inverse block type has no conversion contract');
  return structuredClone(copy);
}

/**
 * Apply one conversion or its replace-block inverse. The inverse snapshots the whole prior block so legacy or
 * dropped fields return in one history step. The caller checks and stamps the revision fence when submitting ops.
 * @param {Section} section @param {TurnIntoOp | ReplaceBlockOp} op
 * @returns {{ section: Section, inverse: ReplaceBlockOp }}
 */
export function applyTurnInto(section, op) {
  /** @type {Record<string, any>} */ const fields = Object.create(null);
  for (const key of ['op', 'id', 'section', 'ifRev', 'type', 'map', 'drops', 'block']) fields[key] = own(op, key, 'op');
  if (fields.op !== 'turn-into' && fields.op !== 'replace-block') {
    refuse('op', 'expected turn-into or its replace-block inverse');
  }
  const { id, section: target, ifRev } = fields;
  const shell = record(section);
  if (target !== undefined && target !== own(shell, 'id', 'section')) {
    refuse('section', 'the op names a different section');
  }
  if (typeof id !== 'string' || !id) refuse('id', 'turn-into names one block id');
  const next = children(own(shell, 'blocks', 'section'));
  const matches = Object.keys(next).filter((index) => own(next[index], 'id', 'block') === id);
  // The match is copied, then checked again on the copy, so a block whose id changes between reads is refused.
  const block = matches.length === 1 ? data(next[matches[0]], 'block') : undefined;
  if (own(block, 'id', 'block') !== id) refuse('block', 'the block id must name exactly one child of this section');
  const [index] = matches;
  next[index] = fields.op === 'turn-into' ? converted(block, fields) : restored(fields);
  return {
    section: /** @type {Section} */ (Object.assign(shell, { blocks: next })),
    inverse: {
      op: 'replace-block', id, block: structuredClone(block),
      ...(target !== undefined && { section: target }),
      ...(ifRev !== undefined && { ifRev }),
    },
  };
}
