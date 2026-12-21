// Site styles: the colour pairs a site declares for each of its skins, every pair checked in light and in dark against
// its floor (text 7:1, large text 4.5:1, controls 3:1, focus rings 3:1). The judge grades the same declaration when a
// page is checked (judge/lib/site-styles.mjs); the editor reads it too, so a failing pair is refused when it is set and
// Publish stays shut for one that arrives stored. A section that declares none is checked as before: opt-in only.
// The declaration is read once, as own data, by site-styles-read.js; everything after reads that copy, with the
// String, Math and Number members it needs taken at load, and builds its lists without Array.prototype.
import {
  MAX_LIST_LENGTH, UNREADABLE, append, has, listy, own, prototypeOf, put, readDeclaration, recordProto, slotOf,
} from './site-styles-read.js';

/** @typedef {import('./types.js').Finding} Finding */
/** @typedef {import('./types.js').SiteStyles} SiteStyles */
/** @typedef {import('./types.js').SiteStyleKind} SiteStyleKind */
/** @typedef {Finding & { min?: number, ratio?: number }} SiteStyleFinding */
/** `data` is the plain copy that was checked, null when the value is not plain JSON data or a list is too long.
 * @typedef {{ ok: boolean, findings: SiteStyleFinding[], pairs: number, passed: number, data: unknown }} SiteStyleAudit
 */

const apply = Reflect.apply, charCodeAt = String.prototype.charCodeAt, describe = Reflect.getOwnPropertyDescriptor;
const ownKeys = Reflect.ownKeys, isFinite = Number.isFinite, max = Math.max, min = Math.min, floor = Math.floor;

/** The lowest contrast each kind of pair may have, as the judge holds it. */
export const SITE_STYLE_FLOORS = Object.freeze({ normal: 7, large: 4.5, ui: 3, ring: 3 });
const WORDS = Object.freeze({ normal: 'Text', large: 'Large text', ui: 'Controls', ring: 'Focus rings' });
const KINDS = Object.freeze({ __proto__: null, normal: true, large: true, ui: true, ring: true });
const SCHEMES = Object.freeze(['light', 'dark']);

const channel = (/** @type {number} */ v) => {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
/** A hex digit's value, or -1. @param {string} text @param {number} at */
function digit(text, at) {
  const code = apply(charCodeAt, text, [at]);
  if (code >= 48 && code <= 57) return code - 48;
  const low = code | 32;
  return low >= 97 && low <= 102 ? low - 87 : -1;
}
/** Relative luminance of #rgb or #rrggbb, or null for anything else. @param {unknown} value */
function luminance(value) {
  if (typeof value !== 'string' || (value.length !== 4 && value.length !== 7)) return null;
  if (apply(charCodeAt, value, [0]) !== 35) return null;
  const wide = value.length === 7, rgb = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    const hi = digit(value, wide ? 1 + 2 * i : 1 + i), lo = wide ? digit(value, 2 + 2 * i) : hi;
    if (hi < 0 || lo < 0) return null;
    rgb[i] = hi * 16 + lo;
  }
  return 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2]);
}

/** The WCAG 2 contrast ratio of two hex colours, or null when either is not one.
 * @param {unknown} fg @param {unknown} bg */
export function contrastRatio(fg, bg) {
  const a = luminance(fg), b = luminance(bg);
  return a === null || b === null ? null : (max(a, b) + 0.05) / (min(a, b) + 0.05);
}

// Rounded down, so a refused pair never reads as reaching its floor.
const shown = (/** @type {number} */ ratio) => floor(ratio * 100) / 100;

/** A record of the copy: an object that is not a list. @param {unknown} value @returns {value is object} */
const isRecord = (value) => value !== null && typeof value === 'object' && !listy(value);

/** The copy's list, or none with a finding. @param {unknown} value @param {string} path
 * @param {(f: SiteStyleFinding) => void} add @returns {unknown[]} */
function list(value, path, add) {
  if (value === null || typeof value !== 'object' || !listy(value)) {
    return add({ code: 'invalid-list', path, message: `${path} is a list` }), [];
  }
  const items = /** @type {unknown[]} */ (value);
  if (items.length === 0) return add({ code: 'empty-list', path, message: `${path} names at least one entry` }), [];
  return items;
}

/** @param {unknown} pairs @param {string} path @param {(f: SiteStyleFinding) => void} add
 * @param {{ pairs: number, passed: number }} counts */
function auditPairs(pairs, path, add, counts) {
  const items = list(pairs, path, add);
  for (let index = 0; index < items.length; index++) {
    const pair = items[index], at = `${path}[${index}]`;
    if (!isRecord(pair)) {
      add({ code: 'invalid-pair', path: at, message: `${at} is a pair: kind, light, dark` });
      continue;
    }
    const kind = own(pair, 'kind'), given = own(pair, 'min');
    if (typeof kind !== 'string' || KINDS[kind] !== true) {
      add({ code: 'invalid-kind', path: `${at}.kind`, message: `${at}.kind is normal, large, ui or ring` });
      continue;
    }
    if (has(pair, 'min') && !apply(isFinite, undefined, [given])) {
      add({ code: 'invalid-minimum', path: `${at}.min`, message: `${at}.min is a number` });
      continue;
    }
    const least = max(SITE_STYLE_FLOORS[/** @type {SiteStyleKind} */ (kind)], typeof given === 'number' ? given : 0);
    const words = WORDS[/** @type {SiteStyleKind} */ (kind)];
    for (let s = 0; s < SCHEMES.length; s++) {
      const scheme = SCHEMES[s], where = `${at}.${scheme}`, colours = own(pair, scheme);
      const ratio = isRecord(colours) ? contrastRatio(own(colours, 'fg'), own(colours, 'bg')) : null;
      counts.pairs += 1;
      if (ratio === null) {
        add({ code: 'ungradable', path: where, min: least,
          message: `${words} in ${scheme} needs fg and bg as hex colours (#rgb or #rrggbb) to be checked` });
      } else if (ratio < least) {
        add({ code: 'contrast', path: where, min: least, ratio: shown(ratio),
          message: `${words} in ${scheme} is ${shown(ratio)}:1 against its background; it needs ${least}:1` });
      } else counts.passed += 1;
    }
  }
}

/** One finding refusing the whole value. @param {string} why @returns {SiteStyleFinding} */
const whole = (why) => ({ code: 'invalid-site-styles', path: 'site',
  message: `site styles are plain JSON data (${why})` });

/**
 * Every way a site-style declaration fails, in declaration order: each skin's pairs, light before dark. Pure, never
 * throws, and never runs an accessor: a value that is not plain JSON data is refused whole.
 * @param {unknown} value
 * @returns {SiteStyleAudit}
 */
export function auditSiteStyles(value) {
  /** @type {SiteStyleFinding[]} */ const findings = [];
  const add = (/** @type {SiteStyleFinding} */ f) => append(findings, f);
  const counts = { pairs: 0, passed: 0 };
  /** @type {unknown} */ let data = null;
  const done = () => ({ ok: findings.length === 0, findings, pairs: counts.pairs, passed: counts.passed, data });
  let read;
  // A trap that throws, or nesting too deep to copy, is unreadable data, and what was thrown is never touched.
  try {
    if (value === null || typeof value !== 'object' || listy(value) || !recordProto(prototypeOf(value))) {
      return add({ code: 'invalid-site-styles', path: 'site', message: 'site styles are { skins }' }), done();
    }
    read = readDeclaration(value, true);
  } catch {
    return add(whole(UNREADABLE)), done();
  }
  if (read.caps.length) {
    for (let i = 0; i < read.caps.length; i++) {
      const at = read.caps[i].path;
      add({ code: 'list-too-long', path: at, message: `${at} holds at most ${MAX_LIST_LENGTH} entries` });
    }
    return done();
  }
  if (read.refusal !== '') return add(whole(read.refusal)), done();
  data = read.data;
  const skins = list(own(data, 'skins'), 'skins', add);
  for (let index = 0; index < skins.length; index++) {
    const skin = skins[index], at = `skins[${index}]`;
    if (!isRecord(skin)) add({ code: 'invalid-skin', path: at, message: `${at} is a skin: { pairs }` });
    else auditPairs(own(skin, 'pairs'), `${at}.pairs`, add, counts);
  }
  return done();
}

/** @param {unknown} section @returns {section is { siteStyles: unknown }} */
export function declaresSiteStyles(section) {
  return slotOf(section).declared;
}

/**
 * The section's site-style findings, their paths under `siteStyles`; none when it declares no site styles. A section
 * or slot that cannot be read as data is one invalid-site-styles finding, so Publish stays shut on it.
 * @param {unknown} section
 * @returns {SiteStyleFinding[]}
 */
export function siteStylesFindings(section) {
  const slot = slotOf(section);
  /** @type {SiteStyleFinding[]} */ const out = [];
  if (!slot.readable) return append(out, { ...whole(UNREADABLE), path: 'siteStyles.site' }), out;
  if (!slot.declared) return out;
  const findings = auditSiteStyles(slot.value).findings;
  for (let i = 0; i < findings.length; i++) {
    const f = findings[i];
    /** @type {SiteStyleFinding} */ const moved = { code: f.code, path: `siteStyles.${f.path}`, message: f.message };
    if (has(f, 'min')) put(moved, 'min', f.min);
    if (has(f, 'ratio')) put(moved, 'ratio', f.ratio);
    append(out, moved);
  }
  return out;
}

/**
 * What a measured snapshot carries for the judge: `{ site_styles }` when the section declares site styles, so the judge
 * grades every declared pair, and nothing when it declares none, so the page is judged as before. A declaration that
 * is not plain JSON data, or cannot be read, goes as null, which the judge refuses.
 * @param {unknown} section
 * @returns {{ site_styles?: unknown }}
 */
export function siteStylesSnapshot(section) {
  const slot = slotOf(section);
  if (slot.readable && !slot.declared) return {};
  const value = slot.value;
  let copy = null;
  try {
    if (slot.readable && value !== null && typeof value === 'object') {
      const read = !listy(value) && recordProto(prototypeOf(value)) ? readDeclaration(value, false) : null;
      if (read !== null && read.refusal === '') copy = read.data;
    } else if (slot.readable && (value === undefined || typeof value === 'string' || typeof value === 'boolean'
      || (typeof value === 'number' && apply(isFinite, undefined, [value])))) copy = value;
  } catch {
    copy = null;
  }
  return { site_styles: copy };
}

/**
 * The measured snapshot with the section's site styles forwarded, a new object; the snapshot passed in is not changed.
 * The snapshot is the caller's own measurement: its own enumerable properties are copied as spread copies them.
 * @template {Record<string, unknown>} T @param {T} snapshot @param {unknown} section
 * @returns {T & { site_styles?: unknown }}
 */
export function withSiteStyles(snapshot, section) {
  const out = /** @type {T & { site_styles?: unknown }} */ (/** @type {unknown} */ ({}));
  const keys = apply(ownKeys, undefined, [snapshot]);
  for (let i = 0; i < keys.length; i++) {
    const slot = apply(describe, undefined, [snapshot, keys[i]]);
    if (slot === undefined || slot.enumerable !== true) continue;
    const get = has(slot, 'value') ? undefined : slot.get, data = get === undefined && has(slot, 'value');
    put(out, keys[i], data ? slot.value : get === undefined ? undefined : apply(get, snapshot, []));
  }
  const extra = siteStylesSnapshot(section);
  if (has(extra, 'site_styles')) put(out, 'site_styles', extra.site_styles);
  return out;
}
