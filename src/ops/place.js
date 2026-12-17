// The arrangement verbs of docs/SEAMS.md seam 2 (v1, signed) as pure functions on a section: place, relate, unrelate
// and pin-frame, plus the section width edit. Each returns a new section and its exact inverse.
// An op the seam 1 validator (src/model/place.js) would find a new fault in is refused with an OpRefused error.

import { isPinned, isPlaceId, isSectionVariant, putPlace, validateSection } from '../model/place.js';
import { auditSiteStyles, declaresSiteStyles, siteStylesFindings } from '../model/site-styles.js';
import { storeImplied, takeOutImplied } from './implied-frame.js';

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
 * @typedef {{ op: 'relate', section?: string, relation: any, at?: number }} RelateOp
 * @typedef {{ op: 'unrelate', section?: string, index: number }} UnrelateOp
 * @typedef {{ op: 'pin-frame', section?: string, frame: string, pin: { by: string, reason: string } | null,
 *   places?: Record<string, Place> | null, implied?: true }} PinFrameOp
 * @typedef {{ op: 'set-section-variant', section?: string, variant: Section['variant'] | null }} SectionVariantOp
 * @typedef {{ op: 'set-site-styles', section?: string, siteStyles: Section['siteStyles'] | null }} SiteStylesOp
 * @typedef {{ op: 'restore-site-styles', section?: string, siteStyles: unknown }} RestoreSiteStylesOp
 * @typedef {PlaceOp | RelateOp | UnrelateOp | PinFrameOp | SectionVariantOp | SiteStylesOp | RestoreSiteStylesOp
 *   } ArrangeOp
 */

/** An op that is refused: `code` says why, `findings` holds the seam 1 faults it would have made. */
export class OpRefused extends Error {
  /**
   * @param {string} code
   * @param {string} message
   * @param {Finding[]} [findings]
   */
  constructor(code, message, findings = []) {
    super(message);
    this.name = 'OpRefused';
    this.code = code;
    this.findings = findings;
  }
}

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const key = (f) => `${f.code} ${f.path}`;

/**
 * Applies one arrangement op to a section. Pure: the section passed in is never changed.
 * @param {Section} section
 * @param {ArrangeOp} op
 * @returns {{ section: Section, inverse: ArrangeOp }}
 */
export function applyOp(section, op) {
  if (!isObject(op)) throw new OpRefused('op', 'an op is an object');
  if (op.section !== undefined && op.section !== section?.id)
    throw new OpRefused('section', `the op is for section ${op.section}, not ${section?.id}`);
  const next = structuredClone(section);
  if (!isObject(next?.layout)) throw new OpRefused('layout', 'the section has no layout to arrange');
  // The verb is read once and must be a string: a key that only turns into a verb's name is refused.
  const name = op.op;
  if (!isArrangeVerb(name)) throw new OpRefused('op', `${typeof name === 'string' ? name : 'that'} is not a verb`);
  const body = VERBS[name](next, op);
  const before = new Set(validateSection(section).map(key));
  const faults = validateSection(next).filter((f) => !before.has(key(f)));
  if (faults.length) throw new OpRefused('invalid', `${name} would break seam 1: ${faults[0].message}`, faults);
  const inverse = /** @type {ArrangeOp} */ (op.section === undefined ? body : { ...body, section: op.section });
  return { section: next, inverse };
}

/** An op's `siteStyles`, read once from an own data property: an accessor is refused, never run. */
function siteStylesOf(op) {
  const slot = Object.getOwnPropertyDescriptor(op, 'siteStyles');
  if (!slot || !Object.hasOwn(slot, 'value')) throw new OpRefused('site-styles', `${op.op} takes siteStyles as data`);
  return slot.value;
}

/** What puts the section's site styles back: a refused declaration needs restore-site-styles, since set-site-styles
 * would refuse it. @param {Section} section */
function siteStylesInverse(section) {
  const stored = declaresSiteStyles(section) ? section.siteStyles : null;
  return { op: siteStylesFindings(section).length ? 'restore-site-styles' : 'set-site-styles', siteStyles: stored };
}

/** The own frame an op names (`__proto__` names none), or a refusal. @param {Section} section @param {unknown} name */
function storedFrame({ layout: { frames } }, name) {
  const f = isObject(frames) && typeof name === 'string' && Object.hasOwn(frames, name) ? frames[name] : undefined;
  if (!isObject(f)) throw new OpRefused('frame', `${name} is not a frame of this section`);
  return f;
}

/** The frame an op names; stores first a compact frame the section implies. @param {Section} section */
function frameOf(section, /** @type {unknown} */ name) {
  return { implied: storeImplied(section, name), f: storedFrame(section, name) };
}

/** Whether `name` is an arrangement verb applyOp takes. @param {unknown} name */
export const isArrangeVerb = (name) => typeof name === 'string' && Object.hasOwn(VERBS, name);

/** @type {Record<string, (section: Section, op: any) => object>} */
const VERBS = {
  /** Null restores omission, distinguishing the default from an explicit wide section. @param {SectionVariantOp} op */
  'set-section-variant'(section, op) {
    if ('variant' in section && !isSectionVariant(section.variant))
      throw new OpRefused('variant', 'cannot undo a change to an invalid section variant');
    const inverse = { op: op.op, variant: section.variant ?? null };
    if (op.variant === null) delete section.variant;
    else section.variant = op.variant;
    return inverse;
  },

  /** Site styles refuse failing pairs: a declaration with a pair under its floor, or one that cannot be checked, is
   * refused whole with its findings, and null takes the declaration out. `siteStyles` is read once, as an own data
   * property, and the copy that was checked is the one stored. A stored declaration that is refused can be repaired
   * or taken out; Undo puts it back exactly with restore-site-styles. @param {SiteStylesOp} op */
  'set-site-styles'(section, op) {
    const value = siteStylesOf(op), inverse = siteStylesInverse(section);
    if (value === null) {
      delete section.siteStyles;
      return inverse;
    }
    const { findings, data } = auditSiteStyles(value);
    if (findings.length) {
      const faults = findings.map((f) => ({ ...f, path: `siteStyles.${f.path}` }));
      throw new OpRefused('site-styles', faults[0].message, faults);
    }
    section.siteStyles = /** @type {Section['siteStyles']} */ (data);
    return inverse;
  },

  /** The Undo of repairing or taking out a refused declaration: puts that declaration back exactly, over a passing
   * one or none. Only history makes it; a host (core-ops.js) or a session user op cannot send it, so the only refused
   * declaration it can store is one the section already had. @param {RestoreSiteStylesOp} op */
  'restore-site-styles'(section, op) {
    const value = siteStylesOf(op);
    if (siteStylesFindings(section).length || auditSiteStyles(value).ok)
      throw new OpRefused('site-styles', 'restore-site-styles puts back a refused declaration over a passing one');
    const inverse = { op: 'set-site-styles', siteStyles: declaresSiteStyles(section) ? section.siteStyles : null };
    section.siteStyles = /** @type {Section['siteStyles']} */ (structuredClone(value));
    return inverse;
  },

  /** @param {Section} section @param {PlaceOp} op */
  place(section, op) {
    const { f, implied } = frameOf(section, op.frame);
    const id = op.id;
    if (!isPlaceId(section, id)) throw new OpRefused('id', 'place names one block id');
    if (!isPinned(f)) {
      if (!isObject(op.derived)) throw new OpRefused('derived', `${op.frame} is derived: place needs its boxes`);
      if (op.area === null) throw new OpRefused('area', `${op.frame} is derived: it has no place to take out`);
      const inverse = { op: 'pin-frame', frame: op.frame, pin: f.pin ?? null, places: null,
        ...(implied && { implied: true }) };
      f.places = structuredClone(op.derived);
      write(f.places, id, op);
      return inverse;
    }
    const old = Object.hasOwn(f.places, id) ? f.places[id] : undefined;
    if (op.area === null) {
      if (!isObject(old)) throw new OpRefused('area', `${id} has no place in ${op.frame} to take out`);
      const inverse = { op: 'pin-frame', frame: op.frame, pin: f.pin ?? null, places: structuredClone(f.places) };
      delete f.places[id];
      return inverse;
    }
    const inverse = !isObject(old) ? { op: 'place', frame: op.frame, id, area: null }
      : { op: 'place', frame: op.frame, id, area: old.area, z: 'z' in old ? old.z : null,
        ...(op.focal !== undefined && { focal: 'focal' in old ? old.focal : null }) };
    write(f.places, id, op);
    return inverse;
  },

  /** @param {Section} section @param {RelateOp} op */
  relate({ layout }, op) {
    const list = relationsOf(layout);
    const at = op.at ?? list.length;
    if (!Number.isInteger(at) || at < 0 || at > list.length)
      throw new OpRefused('index', `${at} is not a place in the relation list (0..${list.length})`);
    list.splice(at, 0, structuredClone(op.relation));
    return { op: 'unrelate', index: at };
  },

  /** @param {Section} section @param {UnrelateOp} op */
  unrelate({ layout }, op) {
    const list = relationsOf(layout);
    if (!Number.isInteger(op.index) || op.index < 0 || op.index >= list.length)
      throw new OpRefused('index', `${op.index} is not a relation of this section (0..${list.length - 1})`);
    const [relation] = list.splice(op.index, 1);
    return { op: 'relate', relation, at: op.index };
  },

  /** @param {Section} section @param {PinFrameOp} op */
  'pin-frame'(section, op) {
    if (op.implied !== undefined) {
      const inverse = storedFrame(section, op.frame) && takeOutImplied(section, op);
      if (!inverse) throw new OpRefused('implied', `${op.frame} is not an implied frame`);
      return inverse;
    }
    const { f, implied } = frameOf(section, op.frame);
    if (op.pin !== null && !isObject(op.pin)) throw new OpRefused('pin', 'pin-frame takes { by, reason } or null');
    const inverse = { op: 'pin-frame', frame: op.frame, pin: f.pin ?? null, places: f.places ?? null,
      ...(implied && { implied: true }) };
    let places = op.places;
    if (places === undefined) places = op.pin === null ? null : f.places;
    if (places === undefined) throw new OpRefused('derived', `${op.frame} is derived: pinning it needs its boxes`);
    delete f.pin;
    delete f.places;
    if (op.pin !== null) f.pin = structuredClone(op.pin);
    if (places !== null) f.places = structuredClone(places);
    return inverse;
  },
};

/** Writes one place, keeping fields the op leaves out. */
function write(places, id, op) {
  const old = isObject(places[id]) ? places[id] : {};
  const { area: _a, z: oldZ, ...rest } = old;
  const z = op.z === undefined ? oldZ : op.z;
  if (op.focal === null) delete rest.focal;
  else if (op.focal !== undefined) rest.focal = structuredClone(op.focal);
  putPlace(places, id, { area: structuredClone(op.area), ...(z !== undefined && z !== null && { z }), ...rest });
}

function relationsOf(layout) {
  if (!Array.isArray(layout.relations)) throw new OpRefused('relations', 'the section has no relation list');
  return layout.relations;
}
