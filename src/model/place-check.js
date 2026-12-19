// Seam 1's place rules (docs/SEAMS.md), checked on a copy place-read.js made: records with no prototype and lists of
// our own, so nothing here reads a caller's object. Page code may replace an Array, Object, JSON, RegExp or String
// member, so each one used is taken at load and called through the saved Reflect.apply, and loops are indexed.
import { CALLABLE, put } from './place-read.js';

/** @typedef {import('./types.js').Finding} Finding */
/** @typedef {(code: string, path: string, message: string) => void} Add */

const apply = Reflect.apply, keysOf = Object.keys, create = Object.create, isArray = Array.isArray;
const isInteger = Number.isInteger, stringify = JSON.stringify, SavedString = String;
// exec, not test: test looks up `this.exec` live, so a page that replaced RegExp.prototype.exec would steer it.
const regexExec = RegExp.prototype.exec;

/** @param {string[]} names */
function words(names) {
  /** @type {Record<string, true>} */ const set = create(null);
  for (let i = 0; i < names.length; i++) put(set, names[i], true);
  return set;
}
const FRAMES = words(['wide', 'compact']), RESERVED = words(['page', 'mail', 'cell']);
const EDGES = words(['top', 'bottom', 'left', 'right']), VARIANTS = words(['wide', 'inset']);
const TOKEN = /^token:[a-z][a-z0-9-]*(\.[a-z0-9-]+)+$/;

/** @param {unknown} v */
const isList = (v) => apply(isArray, undefined, [v]);
/** @param {unknown} v */
const isObject = (v) => v !== null && typeof v === 'object' && !isList(v);
/** @param {unknown} v */
const isWhole = (v) => apply(isInteger, undefined, [v]) && /** @type {number} */ (v) >= 1;
/** @param {Record<string, true>} set @param {unknown} v */
const holds = (set, v) => typeof v === 'string' && set[v] === true;
/** @typedef {Record<string, unknown>} Rec */
/** @param {Rec} v @returns {string[]} */
const keys = (v) => apply(keysOf, undefined, [v]);
/** A record's own value at `key`, or undefined for no record. @param {unknown} v @param {string} key */
const field = (v, key) => isObject(v) ? /** @type {Rec} */ (v)[key] : undefined;

/** A value as words in a finding, never a throw: a string as itself, a callable as words, anything else as JSON.
 * @param {unknown} value */
function shown(value) {
  if (typeof value === 'string') return value;
  if (value === CALLABLE) return 'a function';
  try {
    return apply(stringify, undefined, [value]) ?? apply(SavedString, undefined, [value]);
  } catch {
    return 'this value';
  }
}

/** @typedef {{ type: unknown, variant: unknown, hasVariant: boolean, blocks: boolean, ids: Record<string, true>,
 * layout: unknown }} Read */

/** Every way a read section breaks seam 1, in a stable order. @param {Read} s @returns {Finding[]} */
export function check(s) {
  /** @type {Finding[]} */ const out = [];
  /** @type {Add} */ const add = (code, path, message) => put(out, out.length, { code, path, message });
  if (s.type !== 'section') add('section-type', 'type', 'type is "section"');
  if (s.hasVariant && !holds(VARIANTS, s.variant)) add('variant', 'variant', 'section variant is "wide" or "inset"');
  if (!s.blocks) add('blocks', 'blocks', 'blocks is a list');
  const layout = /** @type {Rec} */ (s.layout);
  if (!isObject(layout)) return add('layout', 'layout', 'layout is an object'), out;
  if (layout.mode !== 'place') add('mode', 'layout.mode', 'mode is "place"');
  grid(layout.grid, add);
  frames(layout.frames, s.ids, add);
  relations(layout.relations, s.ids, add);
  return out;
}

/** @param {unknown} g @param {Add} add */
function grid(g, add) {
  if (!isObject(g)) return add('grid', 'layout.grid', 'grid has row and gap');
  const names = ['row', 'gap'];
  for (let i = 0; i < names.length; i++) {
    const key = names[i], v = field(g, key);
    if (typeof v !== 'string' || apply(regexExec, TOKEN, [v]) === null)
      add('grid-token', `layout.grid.${key}`, `${key} is a token name such as "token:${key}.m", never a value`);
  }
}

/** @param {unknown} value @param {Record<string, true>} ids @param {Add} add */
function frames(value, ids, add) {
  if (!isObject(value)) return add('frames', 'layout.frames', 'frames is an object keyed by frame name');
  const all = /** @type {Rec} */ (value), names = keys(all);
  let refs = 0;
  for (let i = 0; i < names.length; i++) if (field(all[names[i]], 'ref') === true) refs++;
  if (refs !== 1) add('ref', 'layout.frames', `exactly one frame has ref: true, found ${refs}`);
  for (let i = 0; i < names.length; i++) {
    const name = names[i], at = `layout.frames.${name}`, f = all[name];
    if (holds(RESERVED, name)) add('frame-reserved', at, `${name} is a reserved frame name, not in use in v1`);
    else if (!holds(FRAMES, name)) add('frame-name', at, `${name} is not a frame name (wide, compact)`);
    if (!isObject(f)) { add('frame', at, 'a frame is an object'); continue; }
    const frame = /** @type {Rec} */ (f), pin = frame.pin;
    if (!isWhole(frame.cols)) add('cols', `${at}.cols`, 'cols is an integer >= 1');
    if ('ref' in frame && typeof frame.ref !== 'boolean') add('ref', `${at}.ref`, 'ref is true or false');
    if ('pin' in frame && !(isObject(pin) && typeof field(pin, 'by') === 'string'
      && typeof field(pin, 'reason') === 'string'))
      add('pin', `${at}.pin`, 'pin is { by, reason }');
    if ('places' in frame && !isObject(frame.places)) {
      add('places', `${at}.places`, 'places is keyed by block id');
      continue;
    }
    const places = /** @type {Rec} */ (frame.places ?? create(null)), named = keys(places);
    for (let j = 0; j < named.length; j++)
      place(places[named[j]], named[j], frame.cols, ids, `${at}.places.${named[j]}`, add);
  }
}

/** @param {unknown} value @param {string} id @param {unknown} cols @param {Record<string, true>} ids @param {string} at
 * @param {Add} add */
function place(value, id, cols, ids, at, add) {
  if (ids[id] !== true) add('place-orphan', at, `${id} is not a child of this section`);
  if (!isObject(value)) return add('place', at, 'a place is { area, z?, focal? }');
  const p = /** @type {Rec} */ (value), a = /** @type {number[]} */ (p.area);
  let whole = isList(a) && a.length === 4;
  for (let i = 0; whole && i < 4; i++) whole = isWhole(a[i]);
  if (!whole) add('area', `${at}.area`, 'area is 4 integers >= 1: [rowStart, colStart, rowEnd, colEnd]');
  else {
    const r0 = a[0], c0 = a[1], r1 = a[2], c1 = a[3];
    if (r0 >= r1) add('area-rows', `${at}.area`, `rowStart ${r0} is not before rowEnd ${r1}`);
    if (c0 >= c1) add('area-cols', `${at}.area`, `colStart ${c0} is not before colEnd ${c1}`);
    if (isWhole(cols) && c1 > /** @type {number} */ (cols) + 1)
      add('area-width', `${at}.area`, `colEnd ${c1} is past the last line ${/** @type {number} */ (cols) + 1}`);
  }
  if ('z' in p && !apply(isInteger, undefined, [p.z])) add('z', `${at}.z`, 'z is an integer');
  if ('focal' in p) {
    const f = /** @type {number[]} */ (p.focal);
    let ok = isList(f) && f.length === 2;
    for (let i = 0; ok && i < 2; i++) ok = typeof f[i] === 'number' && f[i] >= 0 && f[i] <= 1;
    if (!ok) add('focal', `${at}.focal`, 'focal is [x, y], each in 0..1');
  }
}

/** @param {unknown} value @param {Record<string, true>} ids @param {Add} add */
function relations(value, ids, add) {
  if (!isList(value)) return add('relations', 'layout.relations', 'relations is a list');
  const list = /** @type {unknown[]} */ (value);
  for (let k = 0; k < list.length; k++) {
    const at = `layout.relations.${k}`;
    if (!isObject(list[k])) { add('relation', at, 'a relation is an object'); continue; }
    const r = /** @type {Rec} */ (list[k]);
    /** @param {unknown} id @param {string} path */
    const child = (id, path) => {
      if (typeof id !== 'string' || ids[id] !== true)
        add('relation-block', path, `${shown(id)} is not a child of this section`);
    };
    if (r.rel === 'lead') {
      if (typeof r.block !== 'string') add('lead', at, 'lead names one block');
      else child(r.block, `${at}.block`);
    } else if (r.rel === 'align') {
      const blocks = /** @type {unknown[]} */ (r.blocks);
      if (!isList(blocks) || blocks.length < 2) add('align-blocks', `${at}.blocks`, 'align names 2+ blocks');
      else for (let j = 0; j < blocks.length; j++) child(blocks[j], `${at}.blocks.${j}`);
      if (!holds(EDGES, r.edge)) add('align-edge', `${at}.edge`, 'align has an edge: top, bottom, left or right');
    } else add('rel', `${at}.rel`, `${shown(r.rel)} is not in the v1 vocabulary (lead, align)`);
  }
}
