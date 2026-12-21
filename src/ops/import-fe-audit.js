// The pinned-grid audit of import-fe.js, on data that is already our own: a section the import built, or a copy the
// call's reader made. Fields are read only when they are own, lists are walked by index and findings are defined, so
// no Array, Set, Object or Number member a page could replace, and no prototype getter or setter, decides a finding.
import { validateSection } from '../model/place.js';
import { append, apply, isList, isRecord, own, owns, put, record, trimmed } from './import-fe-own.js';

/** @typedef {import('../model/types.js').Finding} Finding */

const isSafeInteger = Number.isSafeInteger, hasOwn = Object.hasOwn, OBJECT = Object.prototype;
/** The two pinned grids, by name, with no prototype. */
export const COLS = /** @type {{ wide: number, compact: number }} */ ({ __proto__: null, wide: 24, compact: 8 });
const FRAMES = /** @type {const} */ (['wide', 'compact']);

/** A safe id: trimmed, and no name Object.prototype holds. @param {unknown} id @returns {id is string} */
export function idFits(id) {
  if (typeof id !== 'string') return false;
  const bare = trimmed(id);
  return bare.length > 0 && bare === id && id !== 'prototype' && !apply(hasOwn, undefined, [OBJECT, id]);
}
/** @param {unknown} value */
export const gridLine = (value) => apply(isSafeInteger, undefined, [value]) && /** @type {number} */ (value) >= 1;
/** @param {number[]} a @param {number[]} b */
export const overlaps = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
/** The own field `key` of `value` when it is a record, else undefined. @param {unknown} value @param {string} key */
const field = (value, key) => isRecord(value) ? own(value, key) : undefined;

/** Both pinned grids of `section`, with seam validity, focal bounds and overlap.
 * @param {unknown} section @param {boolean} [allowEmpty] @returns {Finding[]} */
export function audit(section, allowEmpty = false) {
  const found = field(section, 'blocks'), blocks = isList(found) ? found : [];
  let safe = isList(found) && (allowEmpty || blocks.length > 0);
  for (let i = 0; safe && i < blocks.length; i++) if (!idFits(field(blocks[i], 'id'))) safe = false;
  if (!safe) return [{ code: 'blocks', path: 'blocks', message: 'expected a nonempty list of blocks with safe ids' }];
  const findings = validateSection(/** @type {import('../model/types.js').Section} */ (section));
  // A clean seam pass also establishes dense areas and focal points on the plain data snapshot.
  if (findings.length) return findings;
  /** @type {string[]} */ const ids = [];
  const seen = record();
  for (let i = 0; i < blocks.length; i++) {
    const id = /** @type {string} */ (field(blocks[i], 'id'));
    if (owns(seen, id)) continue;
    put(seen, id, true);
    append(ids, id);
  }
  if (ids.length !== blocks.length)
    append(findings, { code: 'block-id', path: 'blocks', message: 'block ids are unique' });
  const frames = field(field(section, 'layout'), 'frames');
  for (let f = 0; f < FRAMES.length; f++) {
    const name = FRAMES[f], cols = COLS[name], frame = field(frames, name), path = `layout.frames.${name}`;
    if (field(frame, 'cols') !== cols)
      append(findings, { code: 'cols', path: `${path}.cols`, message: `expected ${cols} columns` });
    const places = field(frame, 'places') ?? record();
    /** @type {[string, number[]][]} */ const occupied = [];
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i], at = `${path}.places.${id}`;
      if (!isRecord(places) || !owns(places, id)) {
        append(findings, { code: 'place-missing', path: at, message: 'expected a pinned place for each block' });
        continue;
      }
      const raw = field(places[id], 'area'), area = isList(raw) ? raw : [];
      let lines = isList(raw);
      for (let j = 0; lines && j < area.length; j++) if (!gridLine(area[j])) lines = false;
      if (!lines) append(findings, { code: 'area', path: `${at}.area`, message: 'expected safe grid lines' });
      const box = /** @type {number[]} */ (area);
      for (let j = 0; j < occupied.length; j++) {
        if (!overlaps(box, occupied[j][1])) continue;
        append(findings, { code: 'overlap', path: `${at}.area`, message: `overlaps ${occupied[j][0]}` });
        break;
      }
      append(occupied, [id, box]);
    }
  }
  return findings;
}
