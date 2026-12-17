// A section's `place` layout, validated as docs/SEAMS.md seam 1 (v1, signed) states it. Pure: findings, never throws.
// Areas are [rowStart, colStart, rowEnd, colEnd] on grid lines, 1-based, ends exclusive; cols + 1 is the last line.

import { isList, ownData, ownItems, ownRecord } from './own-data.js';

/** @typedef {import('./types.js').Finding} Finding */

const FRAMES = new Set(['wide', 'compact']);
const RESERVED = new Set(['page', 'mail', 'cell']);
const EDGES = new Set(['top', 'bottom', 'left', 'right']);
const TOKEN = /^token:[a-z][a-z0-9-]*(\.[a-z0-9-]+)+$/;

const isObject = (v) => v !== null && typeof v === 'object' && !isList(v);
const isWhole = (v) => Number.isInteger(v) && v >= 1;

/** A value as words in a finding, for any value: a string as itself, anything else as its JSON, never a throw (an
 * object with `toString: null` cannot be put in a template string). @param {unknown} value */
function shown(value) {
  if (typeof value === 'string') return value;
  try { return JSON.stringify(value) ?? String(value); } catch { return 'this value'; }
}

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
 * @param {any} section @param {unknown} id @returns {id is string} */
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
 * @param {any} section @param {string} name
 */
export function isImpliedFrame(section, name) {
  const frames = framesOf(section);
  return name === 'compact' && !Object.hasOwn(frames, name) && Object.hasOwn(frames, 'wide')
    && ownRecord(frames.wide).ref === true;
}

/**
 * The frame `name` as the editor draws and edits it: the stored frame, or the implied compact frame (a new object,
 * never stored), or undefined.
 * @param {any} section @param {string} name @returns {import('./types.js').Frame | undefined}
 */
export function frameAt(section, name) {
  const frames = framesOf(section);
  if (Object.hasOwn(frames, name)) return frames[name];
  return isImpliedFrame(section, name) ? { cols: COMPACT_COLS } : undefined;
}

/**
 * The frame names a section draws: the stored ones, then the implied compact frame.
 * @param {any} section @returns {string[]}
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
 * value, since it is what tells a stored section from a `Section`.
 * @param {any} section
 * @returns {Finding[]}
 */
export function validateSection(section) {
  try {
    return seamFindings(section);
  } catch {
    // A proxy trap that throws, at any depth. What it threw is never touched: instanceof on a revoked proxy, or a read
    // of a forged error, would throw past this reader.
    return [{ code: 'section', path: '', message: 'a section is data the validator can read' }];
  }
}

const INDEX = /^(0|[1-9]\d*)$/;

/** `ownData`, or a throw for validateSection to name when a trap makes `value` unreadable. @param {unknown} value */
function readable(value) {
  const data = ownData(value);
  if (!data) throw new TypeError('unreadable');
  return data;
}

/** `value` as the validator reads it, as `binding.js` reads blocks: own data alone, in records with no prototype, so
 * nothing is inherited and no accessor runs. A list is one only with every index its own: one with a hole, which
 * every() and forEach() pass over, is none. A cycle is left out.
 * @param {unknown} value @param {Set<unknown>} seen @returns {any} */
function plain(value, seen = new Set()) {
  if (value === null || typeof value !== 'object') return value;
  if (seen.has(value)) return undefined;
  const data = readable(value);
  seen.add(value);
  for (const key of Object.keys(data)) data[key] = plain(data[key], seen);
  seen.delete(value);
  if (!isList(value)) return data;
  const n = Object.getOwnPropertyDescriptor(value, 'length').value;
  const items = Object.keys(data).filter((key) => INDEX.test(key) && Number(key) < n);
  return items.length === n ? Array.from({ length: n }, (_, i) => data[i]) : undefined;
}

/** @param {any} value @returns {Finding[]} */
function seamFindings(value) {
  /** @type {Finding[]} */
  const out = [];
  const add = (code, path, message) => out.push({ code, path, message });
  if (!isObject(value)) return add('section', '', 'a section is an object'), out;
  const section = readable(value);
  if (section.type !== 'section') add('section-type', 'type', 'type is "section"');
  if ('variant' in section && !isSectionVariant(section.variant))
    add('variant', 'variant', 'section variant is "wide" or "inset"');
  if (!Array.isArray(section.blocks)) add('blocks', 'blocks', 'blocks is a list');
  // Any value: a block list that is not one is a finding, a block that is not a record is passed over; never a throw.
  // Ids are own data, as validateBindings reads them: a hole or an inherited id names no block.
  const list = Array.isArray(section.blocks) ? readable(section.blocks) : {};
  const ids = new Set(Object.keys(list).filter((key) => INDEX.test(key)).map((key) => readable(list[key]).id));
  const layout = plain(section.layout);
  if (!isObject(layout)) return add('layout', 'layout', 'layout is an object'), out;
  if (layout.mode !== 'place') add('mode', 'layout.mode', 'mode is "place"');
  grid(layout.grid, add);
  frames(layout.frames, ids, add);
  relations(layout.relations, ids, add);
  return out;
}

function grid(g, add) {
  if (!isObject(g)) return add('grid', 'layout.grid', 'grid has row and gap');
  for (const key of ['row', 'gap'])
    if (typeof g[key] !== 'string' || !TOKEN.test(g[key]))
      add('grid-token', `layout.grid.${key}`, `${key} is a token name such as "token:${key}.m", never a value`);
}

function frames(all, ids, add) {
  if (!isObject(all)) return add('frames', 'layout.frames', 'frames is an object keyed by frame name');
  const names = Object.keys(all);
  const refs = names.filter((n) => all[n]?.ref === true);
  if (refs.length !== 1) add('ref', 'layout.frames', `exactly one frame has ref: true, found ${refs.length}`);
  for (const name of names) {
    const at = `layout.frames.${name}`, f = all[name];
    if (RESERVED.has(name)) add('frame-reserved', at, `${name} is a reserved frame name, not in use in v1`);
    else if (!FRAMES.has(name)) add('frame-name', at, `${name} is not a frame name (wide, compact)`);
    if (!isObject(f)) { add('frame', at, 'a frame is an object'); continue; }
    if (!isWhole(f.cols)) add('cols', `${at}.cols`, 'cols is an integer >= 1');
    if ('ref' in f && typeof f.ref !== 'boolean') add('ref', `${at}.ref`, 'ref is true or false');
    if ('pin' in f && !(isObject(f.pin) && typeof f.pin.by === 'string' && typeof f.pin.reason === 'string'))
      add('pin', `${at}.pin`, 'pin is { by, reason }');
    if ('places' in f && !isObject(f.places)) {
      add('places', `${at}.places`, 'places is keyed by block id');
      continue;
    }
    for (const [id, p] of Object.entries(f.places ?? {})) place(p, id, f.cols, ids, `${at}.places.${id}`, add);
  }
}

function place(p, id, cols, ids, at, add) {
  if (!ids.has(id)) add('place-orphan', at, `${id} is not a child of this section`);
  if (!isObject(p)) return add('place', at, 'a place is { area, z?, focal? }');
  const a = p.area;
  if (!Array.isArray(a) || a.length !== 4 || !a.every(isWhole))
    add('area', `${at}.area`, 'area is 4 integers >= 1: [rowStart, colStart, rowEnd, colEnd]');
  else {
    const [r0, c0, r1, c1] = a;
    if (r0 >= r1) add('area-rows', `${at}.area`, `rowStart ${r0} is not before rowEnd ${r1}`);
    if (c0 >= c1) add('area-cols', `${at}.area`, `colStart ${c0} is not before colEnd ${c1}`);
    if (isWhole(cols) && c1 > cols + 1)
      add('area-width', `${at}.area`, `colEnd ${c1} is past the last line ${cols + 1}`);
  }
  if ('z' in p && !Number.isInteger(p.z)) add('z', `${at}.z`, 'z is an integer');
  if ('focal' in p) {
    const f = p.focal;
    if (!Array.isArray(f) || f.length !== 2 || !f.every((v) => typeof v === 'number' && v >= 0 && v <= 1))
      add('focal', `${at}.focal`, 'focal is [x, y], each in 0..1');
  }
}

function relations(list, ids, add) {
  if (!Array.isArray(list)) return add('relations', 'layout.relations', 'relations is a list');
  list.forEach((r, k) => {
    const at = `layout.relations.${k}`;
    if (!isObject(r)) return add('relation', at, 'a relation is an object');
    const child = (id, path) => {
      if (typeof id !== 'string' || !ids.has(id))
        add('relation-block', path, `${shown(id)} is not a child of this section`);
    };
    if (r.rel === 'lead') {
      if (typeof r.block !== 'string') add('lead', at, 'lead names one block');
      else child(r.block, `${at}.block`);
    } else if (r.rel === 'align') {
      if (!Array.isArray(r.blocks) || r.blocks.length < 2) add('align-blocks', `${at}.blocks`, 'align names 2+ blocks');
      else r.blocks.forEach((id, j) => child(id, `${at}.blocks.${j}`));
      if (!EDGES.has(r.edge)) add('align-edge', `${at}.edge`, 'align has an edge: top, bottom, left or right');
    } else add('rel', `${at}.rel`, `${shown(r.rel)} is not in the v1 vocabulary (lead, align)`);
  });
}
