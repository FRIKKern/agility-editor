import { types } from 'node:util';
import { contrastRatio, hexColour } from '../judge.mjs';

const MINIMUMS = { normal: 7, large: 4.5, ui: 3, ring: 3 };
const SCHEMES = /** @type {const} */ (['light', 'dark']);
const MAX_LIST_LENGTH = 10_000;
const ABSENT = Symbol('absent');

/** @typedef {keyof typeof MINIMUMS} Kind */
/** @typedef {(typeof SCHEMES)[number]} Scheme */
/** @typedef {{ fg: string, bg: string }} Colours */
/** @typedef {{ kind: Kind, light: Colours, dark: Colours, min?: number }} Declaration */
/** @typedef {{ skins: readonly { pairs: readonly Declaration[] }[] }} SiteStyles */
/** @typedef {{ path: string, kind: Kind, scheme: Scheme, fg: string | null, bg: string | null,
 *   min: number, ratio: number | null }} Pair */
/** @typedef {{ code: string, path: string, min?: number, ratio?: number }} Failure */

function record(value) {
  if (value === null || typeof value !== 'object' || types.isProxy(value) || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function ownData(value, key, missing = undefined) {
  const property = Object.getOwnPropertyDescriptor(value, key);
  if (!property) return missing;
  return Object.hasOwn(property, 'value') ? property.value : undefined;
}

/** @param {unknown} value @param {string} path @param {Failure[]} failures */
function readList(value, path, failures) {
  if (types.isProxy(value) || !Array.isArray(value)) {
    failures.push({ code: 'invalid-list', path });
    return [];
  }
  // Cap the declared length before inspecting any entries, even if the array has no own indices.
  const length = ownData(value, 'length');
  if (length === 0 || length > MAX_LIST_LENGTH) {
    failures.push({ code: length === 0 ? 'empty-list' : 'list-too-long', path });
    return [];
  }
  const entries = [];
  for (let index = 0; index < length; index++) {
    const entry = ownData(value, index);
    if (entry === undefined) {
      failures.push({ code: 'invalid-list-entry', path: `${path}[${index}]` });
      return [];
    }
    entries.push(entry);
  }
  return entries;
}

function colour(value) {
  // hexColour coerces its argument. Only primitive strings may reach it here.
  const hex = typeof value === 'string' ? hexColour(value) : null;
  return hex === null ? null : `#${hex.toLowerCase()}`;
}

/** @param {unknown} input @param {string} path @param {Failure[]} failures @param {Pair[]} pairs */
function auditPairs(input, path, failures, pairs) {
  for (const [index, declaration] of readList(input, path, failures).entries()) {
    const at = `${path}[${index}]`;
    if (!record(declaration)) {
      failures.push({ code: 'invalid-pair', path: at });
      continue;
    }
    const kind = ownData(declaration, 'kind');
    if (typeof kind !== 'string' || !Object.hasOwn(MINIMUMS, kind)) {
      failures.push({ code: 'invalid-kind', path: `${at}.kind` });
      continue;
    }
    const own = ownData(declaration, 'min', ABSENT);
    if (own !== ABSENT && !Number.isFinite(own)) {
      failures.push({ code: 'invalid-minimum', path: `${at}.min` });
      continue;
    }
    const min = Math.max(MINIMUMS[kind], own === ABSENT ? 0 : own);
    for (const scheme of SCHEMES) {
      const path = `${at}.${scheme}`;
      const colours = ownData(declaration, scheme);
      const gradable = record(colours);
      const fg = gradable ? colour(ownData(colours, 'fg')) : null;
      const bg = gradable ? colour(ownData(colours, 'bg')) : null;
      const ratio = fg === null || bg === null ? null : contrastRatio(fg, bg);
      pairs.push({ path, kind: /** @type {Kind} */ (kind), scheme, fg, bg, min, ratio });
      if (ratio === null) failures.push({ code: 'ungradable', path, min });
      else if (ratio < min) failures.push({ code: 'contrast', path, min, ratio });
    }
  }
}

/** @param {Failure[]} failures @param {Pair[]} pairs */
function result(failures, pairs) {
  return Object.freeze({
    ok: failures.length === 0,
    failures: Object.freeze(failures.map((failure) => Object.freeze(failure))),
    summary: Object.freeze({
      pairs: pairs.length,
      passed: pairs.filter(({ ratio, min }) => ratio !== null && ratio >= min).length,
      failures: failures.length,
    }),
    pairs: Object.freeze(pairs.map((pair) => Object.freeze(pair))),
  });
}

/** Grade one skin's list of Declaration records in light and dark. @param {unknown} declarations */
export function auditSkinPairs(declarations) {
  const failures = [];
  const pairs = [];
  auditPairs(declarations, 'pairs', failures, pairs);
  return result(failures, pairs);
}

/** Grade every skin in SiteStyles in declaration order. @param {unknown} site */
export function validateSiteStyles(site) {
  const failures = [];
  const pairs = [];
  if (!record(site)) failures.push({ code: 'invalid-site-styles', path: 'site' });
  else {
    for (const [index, skin] of readList(ownData(site, 'skins'), 'skins', failures).entries()) {
      const path = `skins[${index}]`;
      if (!record(skin)) failures.push({ code: 'invalid-skin', path });
      else auditPairs(ownData(skin, 'pairs'), `${path}.pairs`, failures, pairs);
    }
  }
  return result(failures, pairs);
}
