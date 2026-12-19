// The arrangement verbs place.js runs, on copies its reader made (place-read.js): records of our own with no
// prototype and lists with their holes. Every read is of an own key, every write is defined, and lists are moved by
// indexed loops, so no Array, Object or Number member a page could replace, and no prototype setter, decides a step.
import { isPinned, isPlaceId, isSectionVariant, putPlace } from '../model/place.js';
import { auditSiteStyles, declaresSiteStyles, siteStylesFindings } from '../model/site-styles.js';
import { storeImplied, takeOutImplied } from './implied-frame.js';
import { OpRefused, dup, has, isList, isRecord, own, put, setLength, shown } from './place-read.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {Record<string, unknown>} Data a record a reader copied */

const apply = Reflect.apply, isInteger = Number.isInteger, ownKeys = Reflect.ownKeys, create = Object.create;
const remove = Reflect.deleteProperty;

/** @param {Data} record @param {string} key */
const drop = (record, key) => apply(remove, undefined, [record, key]);
/** An op's `siteStyles`, read once as an own data property: an accessor is refused, never run.
 * @param {Data} op @param {unknown} accessor */
function siteStylesOf(op, accessor) {
  const value = own(op, 'siteStyles');
  if (!has(op, 'siteStyles') || value === accessor)
    throw new OpRefused('site-styles', `${shown(own(op, 'op'))} takes siteStyles as data`);
  return value;
}

/** What puts the section's site styles back: a refused declaration needs restore-site-styles, since set-site-styles
 * would refuse it. @param {Data} section */
function siteStylesInverse(section) {
  const stored = declaresSiteStyles(section) ? own(section, 'siteStyles') : null;
  return { op: siteStylesFindings(section).length ? 'restore-site-styles' : 'set-site-styles', siteStyles: stored };
}

/** The own frame an op names, or a refusal. @param {Data} section @param {unknown} name @returns {Data} */
function storedFrame(section, name) {
  const frames = own(own(section, 'layout'), 'frames');
  const f = isRecord(frames) && typeof name === 'string' ? own(frames, name) : undefined;
  if (!isRecord(f)) throw new OpRefused('frame', `${shown(name)} is not a frame of this section`);
  return f;
}

/** The frame an op names; stores first a compact frame the section implies.
 * @param {Data} section @param {unknown} name */
function frameOf(section, name) {
  return { implied: storeImplied(/** @type {Section} */ (section), name), f: storedFrame(section, name) };
}

/** The section's relation list, as copied. @param {Data} section @returns {unknown[]} */
function relationsOf(section) {
  const list = own(own(section, 'layout'), 'relations');
  if (!isList(list)) throw new OpRefused('relations', 'the section has no relation list');
  return list;
}

/** Writes one place, keeping fields the op leaves out, in their order: area, z, then the rest.
 * @param {Data} places @param {string} id @param {Data} op */
function write(places, id, op) {
  const prior = own(places, id), old = isRecord(prior) ? prior : create(null);
  const z = has(op, 'z') && own(op, 'z') !== undefined ? own(op, 'z') : own(old, 'z');
  const place = create(null), focal = own(op, 'focal');
  put(place, 'area', own(op, 'area'));
  if (z !== undefined && z !== null) put(place, 'z', z);
  const keys = apply(ownKeys, undefined, [old]);
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (key === 'area' || key === 'z' || (key === 'focal' && focal === null)) continue;
    put(place, key, key === 'focal' && focal !== undefined ? focal : own(old, key));
  }
  if (focal !== undefined && focal !== null && !has(old, 'focal')) put(place, 'focal', focal);
  putPlace(places, id, place);
}

/** @param {unknown} at @param {number} length */
const isSlot = (at, length) => apply(isInteger, undefined, [at]) && /** @type {number} */ (at) >= 0
  && /** @type {number} */ (at) <= length;

/** Moves own items of `list` from `from` to `from + by`, holes as holes. @param {unknown[]} list @param {number} i
 * @param {number} by */
function shift(list, i, by) {
  if (has(list, i)) put(list, i + by, own(list, i));
  else apply(remove, undefined, [list, i + by]);
}

/** @typedef {(section: Data, op: Data, accessor: unknown) => object} Verb */
/** @type {Record<string, Verb>} */
export const VERBS = {
  __proto__: null,
  /** Null restores omission, distinguishing the default from an explicit wide section. */
  'set-section-variant'(section, op) {
    if (has(section, 'variant') && !isSectionVariant(own(section, 'variant')))
      throw new OpRefused('variant', 'cannot undo a change to an invalid section variant');
    const inverse = { op: own(op, 'op'), variant: own(section, 'variant') ?? null };
    if (own(op, 'variant') === null) drop(section, 'variant');
    else put(section, 'variant', own(op, 'variant'));
    return inverse;
  },

  /** Site styles refuse failing pairs, whole, with their findings; null takes the declaration out. The copy that was
   * checked is the one stored, and Undo of a refused declaration's repair is restore-site-styles. */
  'set-site-styles'(section, op, accessor) {
    const value = siteStylesOf(op, accessor), inverse = siteStylesInverse(section);
    if (value === null) {
      drop(section, 'siteStyles');
      return inverse;
    }
    const { findings, data } = auditSiteStyles(value);
    if (findings.length) {
      /** @type {import('../model/types.js').Finding[]} */ const faults = [];
      for (let i = 0; i < findings.length; i++)
        put(faults, i, { ...findings[i], path: `siteStyles.${findings[i].path}` });
      throw new OpRefused('site-styles', faults[0].message, faults);
    }
    put(section, 'siteStyles', data);
    return inverse;
  },

  /** The Undo of repairing or taking out a refused declaration: puts that declaration back exactly, over a passing
   * one or none. Only history makes it (core-ops.js and a session user op cannot send it). */
  'restore-site-styles'(section, op, accessor) {
    const value = siteStylesOf(op, accessor);
    if (siteStylesFindings(section).length || auditSiteStyles(value).ok)
      throw new OpRefused('site-styles', 'restore-site-styles puts back a refused declaration over a passing one');
    const stored = declaresSiteStyles(section) ? own(section, 'siteStyles') : null;
    const inverse = { op: 'set-site-styles', siteStyles: stored };
    put(section, 'siteStyles', value);
    return inverse;
  },

  place(section, op) {
    const name = own(op, 'frame'), { f, implied } = frameOf(section, name), id = own(op, 'id');
    if (!isPlaceId(section, id)) throw new OpRefused('id', 'place names one block id');
    const pin = own(f, 'pin') ?? null;
    if (!isPinned(f)) {
      const shownName = shown(name);
      if (!isRecord(own(op, 'derived')))
        throw new OpRefused('derived', `${shownName} is derived: place needs its boxes`);
      if (own(op, 'area') === null) throw new OpRefused('area', `${shownName} is derived: it has no place to take out`);
      const inverse = { op: 'pin-frame', frame: name, pin, places: null, ...(implied && { implied: true }) };
      put(f, 'places', own(op, 'derived'));
      write(/** @type {Data} */ (own(f, 'places')), id, op);
      return inverse;
    }
    const places = /** @type {Data} */ (own(f, 'places')), old = own(places, id);
    if (own(op, 'area') === null) {
      if (!isRecord(old)) throw new OpRefused('area', `${id} has no place in ${shown(name)} to take out`);
      const inverse = { op: 'pin-frame', frame: name, pin, places: dup(places) };
      drop(places, id);
      return inverse;
    }
    const inverse = !isRecord(old) ? { op: 'place', frame: name, id, area: null }
      : { op: 'place', frame: name, id, area: own(old, 'area'), z: has(old, 'z') ? own(old, 'z') : null,
        ...(own(op, 'focal') !== undefined && { focal: has(old, 'focal') ? own(old, 'focal') : null }) };
    write(places, id, op);
    return inverse;
  },

  relate(section, op) {
    const list = relationsOf(section), length = /** @type {number} */ (own(list, 'length'));
    const at = own(op, 'at') ?? length;
    if (!isSlot(at, length))
      throw new OpRefused('index', `${shown(at)} is not a place in the relation list (0..${length})`);
    const index = /** @type {number} */ (at);
    for (let i = length - 1; i >= index; i--) shift(list, i, 1);
    put(list, index, own(op, 'relation'));
    setLength(list, length + 1);
    return { op: 'unrelate', index };
  },

  unrelate(section, op) {
    const list = relationsOf(section), length = /** @type {number} */ (own(list, 'length')), index = own(op, 'index');
    if (!isSlot(index, length - 1))
      throw new OpRefused('index', `${shown(index)} is not a relation of this section (0..${length - 1})`);
    const at = /** @type {number} */ (index), relation = own(list, at);
    for (let i = at + 1; i < length; i++) shift(list, i, -1);
    setLength(list, length - 1);
    return { op: 'relate', relation, at };
  },

  'pin-frame'(section, op) {
    const name = own(op, 'frame'), pin = own(op, 'pin');
    if (own(op, 'implied') !== undefined) {
      const inverse = storedFrame(section, name) && takeOutImplied(/** @type {Section} */ (section),
        /** @type {{ frame: string }} */ (op));
      if (!inverse) throw new OpRefused('implied', `${shown(name)} is not an implied frame`);
      return inverse;
    }
    const { f, implied } = frameOf(section, name);
    if (pin !== null && !isRecord(pin)) throw new OpRefused('pin', 'pin-frame takes { by, reason } or null');
    const stored = own(f, 'places');
    const inverse = { op: 'pin-frame', frame: name, pin: own(f, 'pin') ?? null, places: stored ?? null,
      ...(implied && { implied: true }) };
    let places = own(op, 'places');
    if (places === undefined) places = pin === null ? null : dup(stored);
    if (places === undefined) throw new OpRefused('derived', `${shown(name)} is derived: pinning it needs its boxes`);
    drop(f, 'pin');
    drop(f, 'places');
    if (pin !== null) put(f, 'pin', pin);
    if (places !== null) put(f, 'places', places);
    return inverse;
  },
};
