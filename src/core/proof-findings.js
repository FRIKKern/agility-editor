// Which blocks each judge law fails on, read from the same measured snapshot the judge grades (judge/judge.mjs).
// The judge only counts; this names the blocks. Each rule is the judge's own, so a named finding and the count never
// disagree. Laws with no block to name (the page scrolls sideways with no box past the edge, an incomplete
// measurement) come back without a block id.
// The snapshot is read as own data, each object described once per call, with built-ins taken at load: no getter,
// setter or prototype member runs or supplies a value, a list is 0 to 65535 long, and a hostile proxy is no data.

/** @typedef {{ x: number, y: number, w: number, h: number }} Rect */
/**
 * @typedef {{ law: string, blockId?: string, widths: number[], other?: string, level?: number, previous?: number,
 *   ratio?: number, min?: number, reason?: 'text-mismatch' | 'timeout' | 'unknown',
 *   kind?: 'squeezed' | 'clipped' | 'sideways' | 'unmeasured', drawn?: number, span?: number }} ProofFinding
 */
/** @typedef {{ list: boolean, length: number, keys: string[], data: Record<string, any> }} Own */
/** @typedef {(value: unknown) => Own | null} Reader */

const apply = Reflect.apply, ownKeys = Reflect.ownKeys, describe = Object.getOwnPropertyDescriptor;
const define = Object.defineProperty, hasOwn = Object.hasOwn, isArray = Array.isArray, isInteger = Number.isInteger;
const isFinite = Number.isFinite, toNumber = Number, toText = String, parse = Number.parseInt;
const mathMax = Math.max, mathMin = Math.min, round = Math.round, SavedMap = Map;
const mapGet = Map.prototype.get, mapSet = Map.prototype.set, exec = RegExp.prototype.exec, sort = Array.prototype.sort;
const WORDS = /[\p{L}\p{N}]/u;
const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
/** @type {Record<string, any>} */ const NO_DATA = Object.freeze({ __proto__: null });

/** Defines `value` at `key`: no setter runs. @param {object} to @param {string | number} key @param {unknown} value */
const put = (to, key, value) => define(to, key, /** @type {PropertyDescriptor} */
  ({ __proto__: null, value, writable: true, enumerable: true, configurable: true }));

/** Own enumerable data, each key described once, or null for a trap's throw or a bad list length.
 * @param {object} value @returns {Own | null} */
function describeAll(value) {
  /** @type {Record<string, any>} */ const data = { __proto__: null };
  /** @type {string[]} */ const keys = [];
  let list = false, length = 0;
  try {
    list = isArray(value);
    const names = ownKeys(value);
    for (let i = 0; i < names.length; i += 1) {
      const key = names[i], field = typeof key === 'string' ? describe(value, key) : undefined;
      if (typeof key !== 'string' || field === undefined || !hasOwn(field, 'value')) continue;
      if (list && key === 'length') length = field.value;
      else if (field.enumerable === true) put(data, key, field.value), put(keys, keys.length, key);
    }
  } catch {
    return null;
  }
  return !list || (isInteger(length) && length >= 0 && length <= 65535) ? { list, length, keys, data } : null;
}

/** A reader for one call: each object is described once. @returns {Reader} */
function reader() {
  const seen = new SavedMap();
  return (value) => {
    if (value === null || typeof value !== 'object') return null;
    let found = apply(mapGet, seen, [value]);
    if (found === undefined) apply(mapSet, seen, [value, found = describeAll(value)]);
    return found;
  };
}

/** @param {Reader} read @param {unknown} value */
const rec = (read, value) => read(value)?.data ?? NO_DATA;

/** A list's places, a hole as undefined. @param {Reader} read @param {unknown} value @returns {any[]} */
function items(read, value) {
  const own = read(value), out = [];
  for (let i = 0; own?.list && i < own.length; i += 1) put(out, i, own.data['' + i]);
  return out;
}

/** A list's records. @param {Reader} read @param {unknown} value @returns {Record<string, any>[]} */
function records(read, value) {
  const places = items(read, value), out = [];
  for (let i = 0; i < places.length; i += 1) if (read(places[i])) put(out, out.length, rec(read, places[i]));
  return out;
}

/** @param {unknown} value */
const isObject = (value) => value !== null && (typeof value === 'object' || typeof value === 'function');
/** `String(value ?? '')` running no page code. @param {unknown} value */
const str = (value) => typeof value === 'string' ? value : value == null ? '' : isObject(value) ? '[object Object]'
  : toText(value);
/** A value as an operator reads it, or NaN. @param {unknown} value @returns {any} */
const num = (value) => isObject(value) || typeof value === 'symbol' || typeof value === 'bigint' ? NaN : value;
/** @param {Record<string, any>} d @returns {Rect} */
const area = (d) => ({ x: num(d.x), y: num(d.y), w: num(d.w), h: num(d.h) });
/** As includes compares. @param {unknown} a @param {unknown} b */
const same = (a, b) => a === b || (a !== a && b !== b);
/** @param {unknown} value */
const hasWords = (value) => apply(exec, WORDS, [str(value)]) !== null;

const inside = (p, r) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
const contains = (r, b) => b.x >= r.x && b.y >= r.y && b.x + b.w <= r.x + r.w && b.y + b.h <= r.y + r.h;
const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

const channel = (v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
/** @param {unknown} value */
export function luminance(value) {
  const m = apply(exec, HEX, [str(value)]);
  if (m === null) return null;
  /** @type {string} */ const h = m[1];
  const n = parse(h.length === 3 ? h[0] + h[0] + h[1] + h[1] + h[2] + h[2] : h, 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

/** @param {Record<string, any>[]} list */
function altless(list) {
  const ids = [];
  for (let i = 0; i < list.length; i += 1) {
    const { kind, decorative, alt, id } = list[i];
    if (kind === 'image' && decorative !== true && !hasWords(alt)) put(ids, ids.length, id);
  }
  return ids;
}

/** The images the judge's missing-alt law fails on. @param {unknown} measured */
export const missingAltBlockIds = (measured) => altless(records(reader(), measured));

/**
 * The named findings of a measured snapshot, one per law and block, with the widths each was seen at.
 * @param {unknown} snapshot
 * @returns {ProofFinding[]}
 */
export function proofFindings(snapshot) {
  const read = reader(), shot = rec(read, snapshot), found = new SavedMap();
  /** @type {ProofFinding[]} */ const order = [];
  /** @param {string} law @param {any} blockId @param {number} [width] @param {object} [extra] */
  const add = (law, blockId, width, extra = {}) => {
    let byId = apply(mapGet, found, [law]);
    if (byId === undefined) apply(mapSet, found, [law, byId = new SavedMap()]);
    const key = blockId == null ? '' : isObject(blockId) ? blockId : toText(blockId);
    /** @type {ProofFinding} */ let finding = apply(mapGet, byId, [key]);
    if (finding === undefined) {
      finding = { law, ...(blockId !== undefined && { blockId }), widths: [], ...extra };
      apply(mapSet, byId, [key, finding]);
      put(order, order.length, finding);
    }
    const widths = finding.widths;
    for (let i = 0; i < widths.length; i += 1) if (same(widths[i], width)) return;
    if (width !== undefined) put(widths, widths.length, width);
  };
  const places = items(read, shot.blocks), ids = [], list = records(read, shot.blocks), blocks = new SavedMap();
  for (let i = 0; i < places.length; i += 1) put(ids, i, rec(read, places[i]).id);
  for (let i = 0; i < list.length; i += 1) apply(mapSet, blocks, [list[i].id, list[i]]);
  /** @param {unknown} id @returns {Record<string, any>} */
  const blockOf = (id) => apply(mapGet, blocks, [id]) ?? NO_DATA;
  /** @param {unknown} a @param {unknown} b */
  const pinsTo = (a, b) => {
    const pins = items(read, blockOf(a).pinned_with);
    for (let i = 0; i < pins.length; i += 1) if (same(pins[i], b)) return true;
    return false;
  };

  const frames = read(shot.frames);
  let wide = false;
  for (let f = 0; frames && f < frames.keys.length; f += 1) {
    const sizes = read(frames.data[frames.keys[f]]);
    if (!sizes) continue;
    for (let k = 0; k < sizes.keys.length; k += 1) {
      const key = sizes.keys[k], value = sizes.data[key], own = value ? read(value) : null;
      // A 320 measurement counts once it reads; a hostile or revoked one is none.
      if (key === '320' && value && (own || typeof value !== 'object')) wide = true;
      if (!own) continue;
      const m = own.data, width = toNumber(key), boxes = records(read, m.boxes), areas = [];
      for (let i = 0; i < boxes.length; i += 1) put(areas, i, area(boxes[i]));
      if (isFinite(m.scroll_w) && m.scroll_w > width) {
        let past = false;
        for (let i = 0; i < boxes.length; i += 1) {
          if (areas[i].x + areas[i].w > width) past = true, add('horizontal-scroll', boxes[i].block, width);
        }
        if (!past) add('horizontal-scroll', undefined, width);
      }
      for (let i = 0; i < boxes.length; i += 1) {
        const box = boxes[i], at = areas[i], block = blockOf(box.block), name = block.section;
        if (num(box.content_w) > at.w || num(box.content_h) > at.h) add('clipped-text', box.block, width);
        const section = typeof name === 'symbol' ? undefined
          : rec(read, m.sections)[isObject(name) ? '[object Object]' : toText(name)];
        if (!section || !contains(area(rec(read, section)), at)) add('box-outside-section', box.block, width);
        if (block.focal && box.crop && !inside(area(rec(read, block.focal)), area(rec(read, box.crop)))) {
          add('focal-outside-crop', box.block, width);
        }
        for (let j = i + 1; j < boxes.length; j += 1) {
          const other = boxes[j].block;
          if (!pinsTo(box.block, other) && !pinsTo(other, box.block) && overlaps(at, areas[j])) {
            add('overlap', box.block, width, { other });
          }
        }
      }
    }
  }
  if (!wide) add('horizontal-scroll', undefined);

  let previous = 0;
  for (let i = 0; i < list.length; i += 1) {
    const { kind, level, text, id } = list[i];
    if (kind !== 'heading' || !isInteger(level) || level < 1 || level > 6) continue;
    if (level > previous + 1) add('skipped-heading-level', id, undefined, { level, previous });
    if (!hasWords(text)) add('empty-heading', id);
    previous = level;
  }
  const altlessIds = altless(list);
  for (let i = 0; i < altlessIds.length; i += 1) add('missing-alt', altlessIds[i]);

  const reading = items(read, shot.reading_order);
  let at = -1;
  for (let i = 0; i < ids.length && at < 0; i += 1) if ((i < reading.length ? reading[i] : void 0) !== ids[i]) at = i;
  if (at >= 0 || reading.length !== ids.length) add('reading-order', at >= 0 ? ids[at] : undefined);

  const colors = records(read, shot.colors);
  for (let i = 0; i < colors.length; i += 1) {
    const { fg, bg, where, large, min: own } = colors[i];
    const a = luminance(fg), b = luminance(bg);
    if (a === null || b === null) continue;
    const ratio = (mathMax(a, b) + 0.05) / (mathMin(a, b) + 0.05), min = mathMax(num(own ?? 0), large ? 4.5 : 7);
    if (ratio < min) add('contrast', where ? str(where) : void 0, undefined, { ratio: round(ratio * 100) / 100, min });
  }
  /** @type {ProofFinding[]} */ const out = [];
  for (let i = 0; i < order.length; i += 1) {
    put(out, i, { ...order[i], widths: apply(sort, order[i].widths, [(x, y) => x - y]) });
  }
  return out;
}
