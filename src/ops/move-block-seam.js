// Seam 1 findings for the section copy move-block builds, in model/place.js validateSection's order and words. It
// reads the copy's layout once, as own data, with every built-in taken here at load, so page code that replaced
// Array.isArray, an Array or String member, Number.isInteger or JSON cannot change what a moved section is found to be.
import { isList, ownData } from '../model/own-data.js';

/** @typedef {import('../model/types.js').Finding} Finding */
/** @typedef {Record<PropertyKey, unknown>} Data */
/** @typedef {(code: string, path: string, message: string) => void} Add */

const GLOBAL = globalThis;
const REFLECT = GLOBAL.Reflect, JSON_ = GLOBAL.JSON, StringCtor = GLOBAL.String;
const apply = REFLECT.apply, ownDescriptor = REFLECT.getOwnPropertyDescriptor, defineOwn = REFLECT.defineProperty;
const stringify = JSON_.stringify, keysOf = GLOBAL.Object.keys, isInteger = GLOBAL.Number.isInteger;
const charCodeAt = StringCtor.prototype.charCodeAt;
const UNREADABLE = { __proto__: null };

/** Defines `value` at `key` as plain data, through a descriptor with no prototype.
 * @param {object} target @param {PropertyKey} key @param {unknown} value */
function put(target, key, value) {
  const entry = /** @type {PropertyDescriptor} */ (
    { __proto__: null, value, writable: true, enumerable: true, configurable: true });
  apply(defineOwn, REFLECT, [target, key, entry]);
}

/** @param {unknown} value */
const isWhole = (value) => apply(isInteger, undefined, [value]) && /** @type {number} */ (value) >= 1;
/** @param {string} text @param {number} at */
const code = (text, at) => apply(charCodeAt, text, [at]);

/** @param {unknown} value @returns {value is Data} */
const isRecord = (value) => value !== null && typeof value === 'object' && !isList(value);

/** Whether `key` is an array index as String writes it: 0, or digits not starting with 0. @param {string} key */
function isIndexKey(key) {
  if (key.length === 0 || (key.length > 1 && code(key, 0) === 48)) return false;
  for (let i = 0; i < key.length; i++) if (code(key, i) < 48 || code(key, i) > 57) return false;
  return true;
}

/** `value` as validateSection reads it: own enumerable data in records with no prototype, a list only with every
 * index its own, a cycle left out; a trap throws. @param {unknown} value @param {unknown[]} seen @returns {unknown} */
function plain(value, seen) {
  if (value === null || typeof value !== 'object') return value;
  for (let i = 0; i < seen.length; i++) if (seen[i] === value) return undefined;
  const data = ownData(value);
  if (!data) throw UNREADABLE;
  put(seen, seen.length, value);
  const keys = apply(keysOf, undefined, [data]);
  for (let i = 0; i < keys.length; i++) put(data, keys[i], plain(data[keys[i]], seen));
  seen.length -= 1;
  if (!isList(value)) return data;
  const n = apply(ownDescriptor, REFLECT, [value, 'length']).value;
  if (typeof n !== 'number') throw UNREADABLE;
  let count = 0;
  for (let i = 0; i < keys.length; i++) if (isIndexKey(keys[i]) && +keys[i] < n) count++;
  if (count !== n) return undefined;
  /** @type {unknown[]} */ const list = [];
  for (let i = 0; i < n; i++) put(list, i, data[`${i}`]);
  return list;
}

/** A value as words in a finding, never a throw. @param {unknown} value */
function shown(value) {
  if (typeof value === 'string') return value;
  try {
    return apply(stringify, JSON_, [value]) ?? apply(StringCtor, undefined, [value]);
  } catch { return 'this value'; }
}

/** Whether text is a token name, as /^token:[a-z][a-z0-9-]*(\.[a-z0-9-]+)+$/ matches. @param {string} text */
function isToken(text) {
  const head = 'token:';
  if (text.length <= head.length) return false;
  for (let i = 0; i < head.length; i++) if (code(text, i) !== code(head, i)) return false;
  let part = 0, size = 0;
  for (let i = head.length; i < text.length; i++) {
    const c = code(text, i), lower = c >= 97 && c <= 122;
    if (c === 46) {
      if (size === 0) return false;
      part++, size = 0;
      continue;
    }
    if ((!lower && !(c >= 48 && c <= 57) && c !== 45) || (part === 0 && size === 0 && !lower)) return false;
    size++;
  }
  return part >= 1 && size > 0;
}

/** @param {unknown} f @param {string} at @param {Add} add @param {Data} ids */
function frame(f, at, add, ids) {
  if (!isRecord(f)) return add('frame', at, 'a frame is an object');
  if (!isWhole(f.cols)) add('cols', `${at}.cols`, 'cols is an integer >= 1');
  if ('ref' in f && typeof f.ref !== 'boolean') add('ref', `${at}.ref`, 'ref is true or false');
  const pin = f.pin;
  if ('pin' in f && !(isRecord(pin) && typeof pin.by === 'string' && typeof pin.reason === 'string'))
    add('pin', `${at}.pin`, 'pin is { by, reason }');
  if (!('places' in f)) return;
  const places = f.places;
  if (!isRecord(places)) return add('places', `${at}.places`, 'places is keyed by block id');
  const keys = apply(keysOf, undefined, [places]);
  for (let i = 0; i < keys.length; i++) {
    const id = keys[i], p = places[id], path = `${at}.places.${id}`;
    if (!(id in ids)) add('place-orphan', path, `${id} is not a child of this section`);
    if (!isRecord(p)) { add('place', path, 'a place is { area, z?, focal? }'); continue; }
    const a = /** @type {number[]} */ (p.area);
    if (!isList(a) || a.length !== 4 || !(isWhole(a[0]) && isWhole(a[1]) && isWhole(a[2]) && isWhole(a[3])))
      add('area', `${path}.area`, 'area is 4 integers >= 1: [rowStart, colStart, rowEnd, colEnd]');
    else {
      if (a[0] >= a[2]) add('area-rows', `${path}.area`, `rowStart ${a[0]} is not before rowEnd ${a[2]}`);
      if (a[1] >= a[3]) add('area-cols', `${path}.area`, `colStart ${a[1]} is not before colEnd ${a[3]}`);
      const cols = /** @type {number} */ (f.cols);
      if (isWhole(cols) && a[3] > cols + 1)
        add('area-width', `${path}.area`, `colEnd ${a[3]} is past the last line ${cols + 1}`);
    }
    if ('z' in p && !apply(isInteger, undefined, [p.z])) add('z', `${path}.z`, 'z is an integer');
    const xy = p.focal, unit = (/** @type {unknown} */ v) => typeof v === 'number' && v >= 0 && v <= 1;
    if ('focal' in p && !(isList(xy) && xy.length === 2 && unit(xy[0]) && unit(xy[1])))
      add('focal', `${path}.focal`, 'focal is [x, y], each in 0..1');
  }
}

/** @param {unknown} r @param {string} at @param {Add} add @param {Data} ids */
function relation(r, at, add, ids) {
  if (!isRecord(r)) return add('relation', at, 'a relation is an object');
  const child = (/** @type {unknown} */ id, /** @type {string} */ path) => {
    if (typeof id !== 'string' || !(id in ids))
      add('relation-block', path, `${shown(id)} is not a child of this section`);
  };
  const blocks = r.blocks, edge = r.edge;
  if (r.rel === 'lead') {
    if (typeof r.block !== 'string') add('lead', at, 'lead names one block');
    else child(r.block, `${at}.block`);
  } else if (r.rel === 'align') {
    if (!isList(blocks) || blocks.length < 2) add('align-blocks', `${at}.blocks`, 'align names 2+ blocks');
    else for (let j = 0; j < blocks.length; j++) child(blocks[j], `${at}.blocks.${j}`);
    if (edge !== 'top' && edge !== 'bottom' && edge !== 'left' && edge !== 'right')
      add('align-edge', `${at}.edge`, 'align has an edge: top, bottom, left or right');
  } else add('rel', `${at}.rel`, `${shown(r.rel)} is not in the v1 vocabulary (lead, align)`);
}

/** validateSection's one finding for a section a trap makes unreadable, at any depth. @returns {Finding[]} */
export const unreadable = () => [{ code: 'section', path: '', message: 'a section is data the validator can read' }];

/** Seam 1 findings for a section copy whose blocks are a list with ids `ids`, in validateSection's order and words.
 * @param {Data} section @param {Data} ids @returns {Finding[]} */
export function seamFindings(section, ids) {
  /** @type {Finding[]} */ const out = [];
  /** @type {Add} */ const add = (code, path, message) => put(out, out.length, { code, path, message });
  try {
    if (section.type !== 'section') add('section-type', 'type', 'type is "section"');
    if ('variant' in section && section.variant !== 'wide' && section.variant !== 'inset')
      add('variant', 'variant', 'section variant is "wide" or "inset"');
    const layout = plain(section.layout, []);
    if (!isRecord(layout)) return add('layout', 'layout', 'layout is an object'), out;
    if (layout.mode !== 'place') add('mode', 'layout.mode', 'mode is "place"');
    const grid = layout.grid, frames = layout.frames, relations = layout.relations;
    if (!isRecord(grid)) add('grid', 'layout.grid', 'grid has row and gap');
    else for (let i = 0; i < 2; i++) {
      const key = i === 0 ? 'row' : 'gap', token = grid[key];
      if (typeof token !== 'string' || !isToken(token))
        add('grid-token', `layout.grid.${key}`, `${key} is a token name such as "token:${key}.m", never a value`);
    }
    if (!isRecord(frames)) add('frames', 'layout.frames', 'frames is an object keyed by frame name');
    else {
      const names = apply(keysOf, undefined, [frames]);
      let refs = 0;
      for (let i = 0; i < names.length; i++) {
        const f = frames[names[i]];
        if (isRecord(f) && f.ref === true) refs++;
      }
      if (refs !== 1) add('ref', 'layout.frames', `exactly one frame has ref: true, found ${refs}`);
      for (let i = 0; i < names.length; i++) {
        const name = names[i], at = `layout.frames.${name}`;
        if (name === 'page' || name === 'mail' || name === 'cell')
          add('frame-reserved', at, `${name} is a reserved frame name, not in use in v1`);
        else if (name !== 'wide' && name !== 'compact')
          add('frame-name', at, `${name} is not a frame name (wide, compact)`);
        frame(frames[name], at, add, ids);
      }
    }
    if (!isList(relations)) add('relations', 'layout.relations', 'relations is a list');
    else for (let k = 0; k < relations.length; k++) relation(relations[k], `layout.relations.${k}`, add, ids);
  } catch {
    return unreadable();
  }
  return out;
}
