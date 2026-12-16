// Site styles: the colour pairs a site declares for each of its skins, every pair checked in light and in dark against
// its floor (text 7:1, large text 4.5:1, controls 3:1, focus rings 3:1). The judge grades the same declaration when a
// page is checked (judge/lib/site-styles.mjs); the editor reads it too, so a failing pair is refused when it is set and
// Publish stays shut for one that arrives stored. A section that declares none is checked as before: opt-in only.
import { copyData, isDataRecord } from './intent.js';

/** @typedef {import('./types.js').Finding} Finding */
/** @typedef {import('./types.js').SiteStyles} SiteStyles */
/** @typedef {import('./types.js').SiteStyleKind} SiteStyleKind */
/** @typedef {Finding & { min?: number, ratio?: number }} SiteStyleFinding */
/** `data` is the plain copy that was checked, null when the value is not plain JSON data or a list is too long.
 * @typedef {{ ok: boolean, findings: SiteStyleFinding[], pairs: number, passed: number, data: unknown }} SiteStyleAudit
 */

/** The lowest contrast each kind of pair may have, as the judge holds it. */
export const SITE_STYLE_FLOORS = Object.freeze({ normal: 7, large: 4.5, ui: 3, ring: 3 });
const WORDS = Object.freeze({ normal: 'Text', large: 'Large text', ui: 'Controls', ring: 'Focus rings' });
const SCHEMES = /** @type {const} */ (['light', 'dark']);
// The judge's cap on one list, checked before any entry is read.
const MAX_LIST_LENGTH = 10_000;

const channel = (/** @type {number} */ v) => {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
/** Relative luminance of #rgb or #rrggbb, or null for anything else. @param {unknown} value */
function luminance(value) {
  const m = typeof value === 'string' ? /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value) : null;
  if (!m) return null;
  const n = parseInt(m[1].length === 3 ? m[1].replace(/./g, (c) => c + c) : m[1], 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

/** The WCAG 2 contrast ratio of two hex colours, or null when either is not one.
 * @param {unknown} fg @param {unknown} bg */
export function contrastRatio(fg, bg) {
  const [a, b] = [luminance(fg), luminance(bg)];
  return a === null || b === null ? null : (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

// Rounded down, so a refused pair never reads as reaching its floor.
const shown = (/** @type {number} */ ratio) => Math.floor(ratio * 100) / 100;

/** @param {unknown} value @param {string} path @param {(f: SiteStyleFinding) => void} add @returns {unknown[]} */
function list(value, path, add) {
  if (!Array.isArray(value)) return add({ code: 'invalid-list', path, message: `${path} is a list` }), [];
  if (value.length === 0) return add({ code: 'empty-list', path, message: `${path} names at least one entry` }), [];
  if (value.length > MAX_LIST_LENGTH) {
    return add({ code: 'list-too-long', path, message: `${path} holds at most ${MAX_LIST_LENGTH} entries` }), [];
  }
  return value;
}

/** The value of an own data property, never running an accessor. @param {object} value @param {PropertyKey} key */
const dataOf = (value, key) => {
  const slot = Object.getOwnPropertyDescriptor(value, key);
  return slot && Object.hasOwn(slot, 'value') ? slot.value : undefined;
};

/** Refuses a skins or pairs list past the cap before anything is copied, so a huge declaration costs nothing to
 * refuse. Only own data properties are read. @param {object} value @param {(f: SiteStyleFinding) => void} add */
function overCap(value, add) {
  const skins = dataOf(value, 'skins');
  if (!Array.isArray(skins)) return false;
  if (skins.length > MAX_LIST_LENGTH) return list(skins, 'skins', add), true;
  let over = false;
  for (let index = 0; index < skins.length; index++) {
    const skin = dataOf(skins, index);
    const pairs = isDataRecord(skin) ? dataOf(skin, 'pairs') : undefined;
    if (!Array.isArray(pairs) || pairs.length <= MAX_LIST_LENGTH) continue;
    list(pairs, `skins[${index}].pairs`, add);
    over = true;
  }
  return over;
}

/** @param {unknown} pairs @param {string} path @param {(f: SiteStyleFinding) => void} add @param {number[]} counts */
function auditPairs(pairs, path, add, counts) {
  list(pairs, path, add).forEach((pair, index) => {
    const at = `${path}[${index}]`;
    if (!isDataRecord(pair)) {
      return add({ code: 'invalid-pair', path: at, message: `${at} is a pair: kind, light, dark` });
    }
    const { kind, min: own } = /** @type {Record<string, unknown>} */ (pair);
    if (typeof kind !== 'string' || !Object.hasOwn(SITE_STYLE_FLOORS, kind)) {
      return add({ code: 'invalid-kind', path: `${at}.kind`, message: `${at}.kind is normal, large, ui or ring` });
    }
    if (Object.hasOwn(pair, 'min') && !Number.isFinite(own)) {
      return add({ code: 'invalid-minimum', path: `${at}.min`, message: `${at}.min is a number` });
    }
    const floor = Math.max(SITE_STYLE_FLOORS[/** @type {SiteStyleKind} */ (kind)], typeof own === 'number' ? own : 0);
    const words = WORDS[/** @type {SiteStyleKind} */ (kind)];
    for (const scheme of SCHEMES) {
      const where = `${at}.${scheme}`;
      const colours = /** @type {Record<string, unknown>} */ (pair)[scheme];
      const ratio = isDataRecord(colours) ? contrastRatio(colours.fg, colours.bg) : null;
      counts[0] += 1;
      if (ratio === null) {
        add({ code: 'ungradable', path: where, min: floor,
          message: `${words} in ${scheme} needs fg and bg as hex colours (#rgb or #rrggbb) to be checked` });
      } else if (ratio < floor) {
        add({ code: 'contrast', path: where, min: floor, ratio: shown(ratio),
          message: `${words} in ${scheme} is ${shown(ratio)}:1 against its background; it needs ${floor}:1` });
      } else counts[1] += 1;
    }
  });
}

/**
 * Every way a site-style declaration fails, in declaration order: each skin's pairs, light before dark. Pure, never
 * throws, and never runs an accessor: a value that is not plain JSON data is refused whole.
 * @param {unknown} value
 * @returns {SiteStyleAudit}
 */
export function auditSiteStyles(value) {
  /** @type {SiteStyleFinding[]} */ const findings = [];
  const add = (/** @type {SiteStyleFinding} */ f) => { findings.push(f); };
  const counts = [0, 0];
  /** @type {unknown} */ let data = null;
  const done = () => ({ ok: findings.length === 0, findings, pairs: counts[0], passed: counts[1], data });
  /** @type {WeakMap<object, string>} */ const raised = new WeakMap();
  // The root and cap checks read the value too, so a proxy trap that throws there is caught like one in the copy.
  try {
    if (!isDataRecord(value)) {
      return add({ code: 'invalid-site-styles', path: 'site', message: 'site styles are { skins }' }), done();
    }
    if (overCap(value, add)) return done();
    data = copyData(value, 'site', (path, message) => {
      const error = new TypeError(`${path}: ${message}`);
      throw (raised.set(error, error.message), error);
    });
  } catch (error) {
    // Only this copy's own refusals are read. Anything else (a proxy trap's throw, nesting too deep to copy) is
    // unreadable data, and is never touched: instanceof on a revoked proxy, or a read of its message, would throw.
    const why = raised.get(/** @type {object} */ (error)) ?? 'cannot be read as JSON data';
    findings.length = 0; // a cap finding made before the throw: the value is refused whole
    add({ code: 'invalid-site-styles', path: 'site', message: `site styles are plain JSON data (${why})` });
    return done();
  }
  list(/** @type {Record<string, unknown>} */ (data).skins, 'skins', add).forEach((skin, index) => {
    const at = `skins[${index}]`;
    if (!isDataRecord(skin)) return add({ code: 'invalid-skin', path: at, message: `${at} is a skin: { pairs }` });
    auditPairs(/** @type {Record<string, unknown>} */ (skin).pairs, `${at}.pairs`, add, counts);
  });
  return done();
}

/** @param {unknown} section @returns {section is { siteStyles: unknown }} */
export function declaresSiteStyles(section) {
  return isDataRecord(section) && Object.hasOwn(section, 'siteStyles');
}

/**
 * The section's site-style findings, their paths under `siteStyles`; none when it declares no site styles.
 * @param {unknown} section
 * @returns {SiteStyleFinding[]}
 */
export function siteStylesFindings(section) {
  if (!declaresSiteStyles(section)) return [];
  return auditSiteStyles(section.siteStyles).findings.map((f) => ({ ...f, path: `siteStyles.${f.path}` }));
}

/**
 * What a measured snapshot carries for the judge: `{ site_styles }` when the section declares site styles, so the judge
 * grades every declared pair, and nothing when it declares none, so the page is judged as before.
 * @param {unknown} section
 * @returns {{ site_styles?: unknown }}
 */
export function siteStylesSnapshot(section) {
  return declaresSiteStyles(section) ? { site_styles: structuredClone(section.siteStyles) } : {};
}

/**
 * The measured snapshot with the section's site styles forwarded, a new object; the snapshot passed in is not changed.
 * @template {Record<string, unknown>} T @param {T} snapshot @param {unknown} section
 * @returns {T & { site_styles?: unknown }}
 */
export function withSiteStyles(snapshot, section) {
  return { ...snapshot, ...siteStylesSnapshot(section) };
}
