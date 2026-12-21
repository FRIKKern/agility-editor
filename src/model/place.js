// A section's `place` layout, validated as docs/SEAMS.md seam 1 (v1, signed) states it. Pure: findings, never throws.
// Areas are [rowStart, colStart, rowEnd, colEnd] on grid lines, 1-based, ends exclusive; cols + 1 is the last line.

import { isList, ownItems, ownRecord } from './own-data.js';
import { check } from './place-check.js';
import { put, reader } from './place-read.js';

/** @typedef {import('./types.js').Finding} Finding */


const create = Object.create, hasOwn = Object.hasOwn;
const isObject = (v) => v !== null && typeof v === 'object' && !isList(v);

/** @param {unknown} value @returns {value is NonNullable<import('./types.js').Section['variant']>} */
export function isSectionVariant(value) {
  return value === 'wide' || value === 'inset';
}

/**
 * A frame with `places` is pinned and always wins; one without is derived (seam 1 rule 3).
 * @param {{ places?: unknown }} frame
 */
export function isPinned(frame) {
  return isObject(ownRecord(frame).places);
}

const PROTOTYPE_NAMES = new Set(['__proto__', 'constructor', 'prototype']);

/** Whether `id` may key a place in `section`: a prototype name only as one of its blocks' ids, the one position where
 * such a key is data (src/model/migrate-section.js); any other string, so seam 1 names a stranger an orphan.
 * @param {unknown} section @param {unknown} id @returns {id is string} */
export const isPlaceId = (section, id) => typeof id === 'string'
  && (!PROTOTYPE_NAMES.has(id) || ownItems(ownRecord(section).blocks).some(([, b]) => ownRecord(b).id === id));

/** Puts `place` as block `id`'s own place. Defined, never assigned, since a block id may be any string, `__proto__`
 * included. @param {Record<string, unknown>} places @param {string} id @param {unknown} place */
export function putPlace(places, id, place) {
  Object.defineProperty(places, id, { value: place, enumerable: true, configurable: true, writable: true });
}

/** The columns of a new compact frame: the M0 default (seam 1 rule 3, src/geometry/compact-policy.js). */
export const COMPACT_COLS = 8;

/** A section's own frames, read as own data (src/model/own-data.js): nothing inherited, no accessor, no throw.
 * @param {unknown} section */
const framesOf = (section) => ownRecord(ownRecord(ownRecord(section).layout).frames);

/**
 * Whether `name` is the compact frame a section has without storing it. A section whose wide frame is the reference
 * and that stores no compact frame still has one: derived, `{ cols: 8 }`, so a phone draws the M0 suggestion, never
 * the wide boxes. The first edit that pins it stores it (src/ops/place.js), and its Undo takes it out again.
 * @param {unknown} section @param {string} name
 */
export function isImpliedFrame(section, name) {
  const frames = framesOf(section);
  return name === 'compact' && !Object.hasOwn(frames, name) && Object.hasOwn(frames, 'wide')
    && ownRecord(frames.wide).ref === true;
}

/**
 * The frame `name` as the editor draws and edits it: the stored frame, or the implied compact frame (a new object,
 * never stored), or undefined.
 * @param {unknown} section @param {string} name @returns {import('./types.js').Frame | undefined}
 */
export function frameAt(section, name) {
  const frames = framesOf(section);
  if (Object.hasOwn(frames, name)) return frames[name];
  return isImpliedFrame(section, name) ? { cols: COMPACT_COLS } : undefined;
}

/**
 * The frame names a section draws: the stored ones, then the implied compact frame.
 * @param {unknown} section @returns {string[]}
 */
export function frameNames(section) {
  const names = Object.keys(framesOf(section));
  return isImpliedFrame(section, 'compact') ? [...names, 'compact'] : names;
}

/**
 * The reading order: block order, on every surface (seam 1 rule 8). Own data alone: an inherited block list, a hole
 * or an inherited id is none, and a proxy's trap never throws past it (src/model/own-data.js).
 * @param {unknown} section
 * @returns {string[]}
 */
export function readingOrder(section) {
  return ownItems(ownRecord(section).blocks).map(([, b]) => ownRecord(b).id);
}

/**
 * Every way the section's place layout breaks seam 1, in a stable order. An empty list means it holds. It takes any
 * value, since it is what tells a stored section from a `Section`. It reads the section once, as own data, into a
 * copy (src/model/place-read.js), and checks only that copy (src/model/place-check.js).
 * @param {unknown} section
 * @returns {Finding[]}
 */
export function validateSection(section) {
  const r = reader();
  try {
    const read = readSection(r, section);
    return read ? check(read) : [{ code: 'section', path: '', message: 'a section is an object' }];
  } catch (error) {
    // This call's own budget stop, or a trap that throws at any depth. What a trap threw is never touched: instanceof
    // on a revoked proxy, or a read of a forged error, would throw past this reader.
    const message = r.stopped(error) ? r.why() : 'a section is data the validator can read';
    return [{ code: 'section', path: '', message }];
  }
}

/** The parts of `value` seam 1 checks, read once as own data: its type and variant, whether its blocks are a dense
 * list, its blocks' string ids, and a copy of its layout; null when it is no record.
 * @param {ReturnType<typeof reader>} r @param {unknown} value */
function readSection(r, value) {
  if (!r.visit(value, 0)) return null;
  const top = r.shape(value, 0);
  if (top.list) return null;
  const raw = top.fields, has = (/** @type {string} */ key) => hasOwn(raw, key);
  /** @type {Record<string, true>} */ const ids = create(null);
  let blocks = false;
  if (has('blocks') && r.visit(raw.blocks, 1)) {
    const list = r.shape(raw.blocks, 1);
    blocks = list.list && list.dense;
    for (let i = 0; blocks && i < list.items.length; i++) {
      const block = list.items[i];
      if (!r.visit(block, 2)) continue;
      const own = r.shape(block, 2);
      if (own.list || !hasOwn(own.fields, 'id')) continue;
      const id = own.fields.id;
      r.visit(id, 3);
      if (typeof id === 'string') put(ids, id, true);
    }
  }
  return { __proto__: null, type: r.copy(raw.type, 1), variant: r.copy(raw.variant, 1), hasVariant: has('variant'),
    blocks, ids, layout: r.copy(raw.layout, 1) };
}
