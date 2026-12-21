// The section verbs place.js runs (the frame verbs place, pin-frame and set-compact-order are there and in
// frame-ops.js), on copies its reader made (place-read.js): records of our own with no prototype and lists with their
// holes. Every read is of an own key, every write is defined, and lists are moved by indexed loops, so no Array,
// Object or Number member a page could replace, and no prototype setter, decides a step.
import { isSectionVariant } from '../model/place.js';
import { auditSiteStyles, declaresSiteStyles, siteStylesFindings } from '../model/site-styles.js';
import { drop } from './frame-ops.js';
import { OpRefused, has, isList, own, put, setLength, shown } from './place-read.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {Record<string, unknown>} Data a record a reader copied */

const apply = Reflect.apply, isInteger = Number.isInteger, remove = Reflect.deleteProperty;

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

/** The section's relation list, as copied. @param {Data} section @returns {unknown[]} */
function relationsOf(section) {
  const list = own(own(section, 'layout'), 'relations');
  if (!isList(list)) throw new OpRefused('relations', 'the section has no relation list');
  return list;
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
};
