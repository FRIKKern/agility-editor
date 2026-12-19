// The arrangement verbs of docs/SEAMS.md seam 2 (v1, signed) as pure functions on a section: place, relate, unrelate
// and pin-frame, plus the section width edit. Each returns a new section and its exact inverse.
// An op the seam 1 validator (src/model/place.js) would find a new fault in is refused with an OpRefused error.
// The section and the op are read once per call as own data by one reader with built-ins taken at load
// (place-read.js); the verbs (place-verbs.js) run on those copies, and what comes back is a fresh structured clone.

import { validateSection } from '../model/place.js';
import { OpRefused, dup, has, isRecord, own, placeReader, put, shown } from './place-read.js';
import { VERBS } from './place-verbs.js';

export { OpRefused };

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../model/types.js').Finding} Finding */
/** @typedef {import('../model/types.js').Place} Place */

/**
 * The arrangement ops. Fields beyond the seam's are the ones an inverse needs to restore a section exactly:
 * - place: `derived` holds the derived boxes, written as places first when the frame is derived (seam 2 rule 1);
 *   `z` and `focal` left out keep their old values, and `null` takes them out.
 *   `area: null` takes the place out (an inverse only).
 * - relate: `at` is where the relation goes in the list (default: the end).
 * - pin-frame: `pin: null` unpins and takes the places out (rule 2); `places`, when given, are written as the
 *   frame's places (`null`: none). Pinning a derived frame needs `places`, the derived boxes, so nothing jumps.
 *   `implied: true` takes out a compact frame an edit stored (implied-frame.js; an inverse only).
 * @typedef {{ op: 'place', section?: string, frame: string, id: string, area: number[] | null, z?: number | null,
 *   focal?: [number, number] | null, derived?: Record<string, Place> }} PlaceOp
 * @typedef {{ op: 'relate', section?: string, relation: unknown, at?: number }} RelateOp
 * @typedef {{ op: 'unrelate', section?: string, index: number }} UnrelateOp
 * @typedef {{ op: 'pin-frame', section?: string, frame: string, pin: { by: string, reason: string } | null,
 *   places?: Record<string, Place> | null, implied?: true }} PinFrameOp
 * @typedef {{ op: 'set-section-variant', section?: string, variant: Section['variant'] | null }} SectionVariantOp
 * @typedef {{ op: 'set-site-styles', section?: string, siteStyles: Section['siteStyles'] | null }} SiteStylesOp
 * @typedef {{ op: 'restore-site-styles', section?: string, siteStyles: unknown }} RestoreSiteStylesOp
 * @typedef {PlaceOp | RelateOp | UnrelateOp | PinFrameOp | SectionVariantOp | SiteStylesOp | RestoreSiteStylesOp
 *   } ArrangeOp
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
  const reader = placeReader(), accessor = reader.accessor;
  const fields = reader.fields(op, 'op', 'the op');
  if (fields === null) throw new OpRefused('op', 'an op is an object');
  const o = /** @type {Record<string, unknown>} */ (create(null)), names = apply(ownKeys, undefined, [fields]);
  for (let i = 0; i < names.length; i++) {
    const at = /** @type {string} */ (names[i]), value = own(fields, at), styles = at === 'siteStyles';
    if (value === accessor && !styles) throw new OpRefused('op', `an op reads its ${at} as data`);
    put(o, at, value === accessor ? value : reader.copy(value, styles ? 'site-styles' : 'op', `the op's ${at}`));
  }
  const s = reader.copy(section, 'section', 'the section'), target = own(o, 'section');
  const id = isRecord(s) ? own(s, 'id') : undefined;
  if (target !== undefined && target !== id)
    throw new OpRefused('section', `the op is for section ${shown(target)}, not ${shown(id)}`);
  if (!isRecord(s) || !isRecord(own(s, 'layout')))
    throw new OpRefused('layout', 'the section has no layout to arrange');
  // The verb is read once and must be a string: a key that only turns into a verb's name is refused.
  const name = own(o, 'op');
  if (!isArrangeVerb(name)) throw new OpRefused('op', `${typeof name === 'string' ? name : 'that'} is not a verb`);
  const next = /** @type {Record<string, unknown>} */ (dup(s));
  const body = VERBS[name](next, o, accessor);
  const before = construct(SavedSet, []), found = validateSection(s);
  for (let i = 0; i < found.length; i++) apply(setAdd, before, [key(found[i])]);
  const all = validateSection(next), faults = [];
  for (let i = 0; i < all.length; i++) if (!apply(setHas, before, [key(all[i])])) put(faults, faults.length, all[i]);
  if (faults.length) throw new OpRefused('invalid', `${name} would break seam 1: ${faults[0].message}`, faults);
  if (target !== undefined) put(body, 'section', target);
  return { section: /** @type {Section} */ (clone(next)), inverse: /** @type {ArrangeOp} */ (clone(body)) };
}

/** Whether `name` is an arrangement verb applyOp takes. @param {unknown} name @returns {name is string} */
export const isArrangeVerb = (name) => typeof name === 'string' && has(VERBS, name);
