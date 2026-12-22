// The arrangement verbs of docs/SEAMS.md seam 2 (v1, signed) as pure functions on a section: place, relate, unrelate
// and pin-frame, plus the section width edit. Each returns a new section and its exact inverse.
// An op the seam 1 validator (src/model/place.js) would find a new fault in is refused with an OpRefused error.
// The section and the op are read once per call as own data by one reader with built-ins taken at load
// (place-read.js); the verbs (here, frame-ops.js and place-verbs.js) run on those copies, and what comes back is a
// fresh structured clone.

import { isPinned, isPlaceId, validateSection } from '../model/place.js';
import { drop, frameOf, pinInverse, setCompactOrder, undoImplied, withPinOrder, writePlace } from './frame-ops.js';
import { OpRefused, dup, has, isRecord, own, placeReader, put, shown } from './place-read.js';
import { VERBS as SECTION_VERBS } from './place-verbs.js';

export { OpRefused };

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../model/types.js').Finding} Finding */
/** @typedef {import('../model/types.js').Place} Place */
/** @typedef {Record<string, unknown>} Data a record a reader copied */

/**
 * The arrangement ops. Fields beyond the seam's are the ones an inverse needs to restore a section exactly:
 * - place: `derived` holds the derived boxes, written as places first when the frame is derived (seam 2 rule 1);
 *   `z` and `focal` left out keep their old values, and `null` takes them out.
 *   `area: null` takes the place out (an inverse only).
 * - relate: `at` is where the relation goes in the list (default: the end).
 * - pin-frame: `pin: null` unpins and takes the places out (rule 2); `places`, when given, are written as the
 *   frame's places (`null`: none). Pinning a derived frame needs `places`, the derived boxes, so nothing jumps.
 *   `implied: true` takes out a compact frame an edit stored (implied-frame.js; an inverse only).
 *   An explicit compactOrder restores the previous choice, even when the frame becomes derived.
 * @typedef {{ op: 'set-compact-order', section?: string, order: 'article' | 'separate' | null }} CompactOrderOp
 * @typedef {{ op: 'place', section?: string, frame: string, id: string, area: number[] | null, z?: number | null,
 *   focal?: [number, number] | null, derived?: Record<string, Place> }} PlaceOp
 * @typedef {{ op: 'relate', section?: string, relation: unknown, at?: number }} RelateOp
 * @typedef {{ op: 'unrelate', section?: string, index: number }} UnrelateOp
 * @typedef {{ op: 'pin-frame', section?: string, frame: string, pin: { by: string, reason: string } | null,
 *   places?: Record<string, Place> | null, implied?: true, compactOrder?: CompactOrderOp['order'] }} PinFrameOp
 * @typedef {{ op: 'set-section-variant', section?: string, variant: Section['variant'] | null }} SectionVariantOp
 * @typedef {{ op: 'set-site-styles', section?: string, siteStyles: Section['siteStyles'] | null }} SiteStylesOp
 * @typedef {{ op: 'restore-site-styles', section?: string, siteStyles: unknown }} RestoreSiteStylesOp
 * @typedef {PlaceOp | RelateOp | UnrelateOp | PinFrameOp | SectionVariantOp | SiteStylesOp | RestoreSiteStylesOp
 *   | CompactOrderOp} ArrangeOp
 */

const SavedSet = Set, setAdd = SavedSet.prototype.add, setHas = SavedSet.prototype.has;
const apply = Reflect.apply, construct = Reflect.construct, ownKeys = Reflect.ownKeys, create = Object.create;
const clone = structuredClone;

/** @param {import('../model/types.js').Finding} f */
const key = (f) => `${f.code} ${f.path}`;

/**
 * Applies one arrangement op to a section. Pure: the section passed in is never changed, and neither is the op.
 * @param {Section} section
 * @param {ArrangeOp} op
 * @returns {{ section: Section, inverse: ArrangeOp }}
 */
export function applyOp(section, op) {
  const { section: next, inverses } = applyOps(section, [op]);
  return { section: next, inverse: inverses[0] };
}

/**
 * Applies the ops one after the other to one copy, checked once when all are made: a drag asks for this on every
 * frame. Each inverse is for the page as it was before its own op.
 * @param {Section} section @param {ArrangeOp[]} ops @returns {{ section: Section, inverses: ArrangeOp[] }}
 */
export function applyOps(section, ops) {
  const reader = placeReader(), accessor = reader.accessor;
  /** @type {Record<string, unknown>[]} */ const read = [];
  for (let k = 0; k < ops.length; k++) {
    const fields = reader.fields(ops[k], 'op', 'the op');
    if (fields === null) throw new OpRefused('op', 'an op is an object');
    const o = /** @type {Record<string, unknown>} */ (create(null)), names = apply(ownKeys, undefined, [fields]);
    for (let i = 0; i < names.length; i++) {
      const at = /** @type {string} */ (names[i]), value = own(fields, at), styles = at === 'siteStyles';
      if (value === accessor && !styles) throw new OpRefused('op', `an op reads its ${at} as data`);
      put(o, at, value === accessor ? value : reader.copy(value, styles ? 'site-styles' : 'op', `the op's ${at}`));
    }
    put(read, k, o);
  }
  const s = reader.copy(section, 'section', 'the section'), id = isRecord(s) ? own(s, 'id') : undefined;
  const next = /** @type {Record<string, unknown>} */ (dup(s)), inverses = /** @type {ArrangeOp[]} */ ([]);
  let name;
  for (let k = 0; k < read.length; k++) {
    const o = read[k], target = own(o, 'section');
    if (target !== undefined && target !== id)
      throw new OpRefused('section', `the op is for section ${shown(target)}, not ${shown(id)}`);
    if (!isRecord(s) || !isRecord(own(s, 'layout')))
      throw new OpRefused('layout', 'the section has no layout to arrange');
    // The verb is read once and must be a string: a key that only turns into a verb's name is refused.
    name = own(o, 'op');
    if (!isArrangeVerb(name)) throw new OpRefused('op', `${typeof name === 'string' ? name : 'that'} is not a verb`);
    const body = VERBS[name](next, o, accessor);
    if (target !== undefined) put(body, 'section', target);
    put(inverses, k, clone(body));
  }
  const all = validateSection(/** @type {any} */ (next)), faults = [];
  // Only a page with faults is held against the one it was: most have none, and a drag asks on every frame.
  const before = construct(SavedSet, []), found = all.length ? validateSection(/** @type {any} */ (s)) : [];
  for (let i = 0; i < found.length; i++) apply(setAdd, before, [key(found[i])]);
  for (let i = 0; i < all.length; i++) if (!apply(setHas, before, [key(all[i])])) put(faults, faults.length, all[i]);
  if (faults.length) throw new OpRefused('invalid', `${name} would break seam 1: ${faults[0].message}`, faults);
  return { section: /** @type {Section} */ (clone(next)), inverses };
}

/** The verbs. The frame verbs are here; the op and the frame they get are null-prototype copies, so a plain read
 * of one is an own read. @type {Record<string, (section: Data, op: Data, accessor: unknown) => object>} */
const VERBS = {
  __proto__: null,
  ...SECTION_VERBS,
  'set-compact-order': setCompactOrder,

  place(section, op) {
    const name = own(op, 'frame'), { f, implied } = frameOf(section, name), id = own(op, 'id');
    if (!isPlaceId(section, id)) throw new OpRefused('id', 'place names one block id');
    if (!isPinned(f)) {
      if (!isRecord(own(op, 'derived')))
        throw new OpRefused('derived', `${shown(name)} is derived: place needs its boxes`);
      if (own(op, 'area') === null)
        throw new OpRefused('area', `${shown(name)} is derived: it has no place to take out`);
      const inverse = { ...pinInverse(section, name, f), ...(implied && { implied: true }) };
      put(f, 'places', own(op, 'derived'));
      writePlace(/** @type {Data} */ (own(f, 'places')), id, op);
      return inverse;
    }
    const places = /** @type {Data} */ (own(f, 'places')), old = own(places, /** @type {string} */ (id));
    if (own(op, 'area') === null) {
      if (!isRecord(old)) throw new OpRefused('area', `${shown(id)} has no place in ${shown(name)} to take out`);
      const inverse = { op: 'pin-frame', frame: name, pin: own(f, 'pin') ?? null, places: dup(places) };
      drop(places, /** @type {string} */ (id));
      return inverse;
    }
    const inverse = !isRecord(old) ? { op: 'place', frame: name, id, area: null }
      : { op: 'place', frame: name, id, area: own(old, 'area'), z: has(old, 'z') ? own(old, 'z') : null,
        ...(own(op, 'focal') !== undefined && { focal: has(old, 'focal') ? own(old, 'focal') : null }) };
    writePlace(places, id, op);
    return inverse;
  },

  'pin-frame'(section, op) {
    if (own(op, 'implied') !== undefined) return undoImplied(section, op);
    const name = own(op, 'frame'), { f, implied } = frameOf(section, name);
    if (op.pin !== null && !isRecord(op.pin)) throw new OpRefused('pin', 'pin-frame takes { by, reason } or null');
    const inverse = { ...pinInverse(section, name, f), ...(implied && { implied: true }) };
    let places = own(op, 'places');
    if (places === undefined) places = op.pin === null ? null : f.places;
    if (places === undefined) throw new OpRefused('derived', `${shown(name)} is derived: pinning it needs its boxes`);
    drop(f, 'pin');
    drop(f, 'places');
    if (op.pin !== null) put(f, 'pin', op.pin);
    if (places !== null) put(f, 'places', places);
    return withPinOrder(section, op, inverse);
  },
};

/** Whether `name` is an arrangement verb applyOp takes. @param {unknown} name @returns {name is string} */
export const isArrangeVerb = (name) => typeof name === 'string' && has(VERBS, name);
