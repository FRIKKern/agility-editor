// Asks Barkpark for a site with SITE_QUERY (docs/SITE.md): the site type of src/model/site.js read from one stored
// `site` document, as a starter does at build or request time. Pure but for the one fetch it is handed: it never
// throws, and every way the ask fails comes back as a status with findings. It runs beside page code that may have
// replaced a built-in or planted a prototype member, so every built-in it calls is taken at load and called through
// the saved Reflect.apply or Reflect.construct, and the options, settings and helper answers are read as own data.
import { readSite } from '../model/site.js';
import { API_VERSION, askBarkpark, configFindings, queryUrl } from './page-fetch.js';

/** @typedef {import('../model/types.js').Finding} Finding */
/** @typedef {import('../model/site.js').Site} Site */
/** @typedef {import('./page-fetch.js').SiteConfig} SiteConfig */
/** @typedef {import('./page-fetch.js').Fetch} Fetch */
/** @typedef {{ status: 200, site: Site, findings: Finding[] } | { status: 404 | 422 | 500 | 502, findings: Finding[] }}
 *   FetchedSite */

/**
 * One site by `$id`, in the site type's own keys. A key the document does not hold is left out, never `null`: GROQ
 * answers `null` for a missing attribute, and the site type reads an optional key as absent or set. Pages and
 * redirects keep only the site type's keys, so a stored `_key` or `_type` never reaches a host. Sections, the header
 * and the footer come back as stored. Under `published` (Barkpark's default) a draft site never matches.
 */
export const SITE_QUERY = `*[_type == "site" && _id == $id][0]{
  "type": "site",
  "id": _id,
  baseUrl,
  "pages": coalesce(pages[]{
    id, path, title,
    defined(draft) => { draft }, defined(noindex) => { noindex }, defined(lastmod) => { lastmod },
    defined(sections) => { sections }, defined(globals) => { globals }
  }, []),
  defined(globalSections) => { "globalSections": globalSections{
    defined(header) => { header }, defined(footer) => { footer }
  } },
  defined(redirects) => { "redirects": redirects[]{ from, to, status } }
}`;

const apply = Reflect.apply, construct = Reflect.construct, defineProperty = Reflect.defineProperty;
const describe = Reflect.getOwnPropertyDescriptor, ownKeys = Reflect.ownKeys, hasOwn = Object.hasOwn;
const isArray = Array.isArray, isSafeInteger = Number.isSafeInteger, SavedTypeError = TypeError;
const exec = RegExp.prototype.exec, trim = String.prototype.trim;
// The global object, taken once: a page may later make the `globalThis` binding a getter that throws.
const GLOBAL = globalThis;

/** A Barkpark document id: letters, digits, `.`, `_` and `-`, at most 128, as `drafts.<id>` is under `raw`. */
const SITE_ID = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;
const KEYS = ['apiUrl', 'dataset', 'apiVersion', 'perspective', 'token'];
const ENV_KEYS = ['AGILITY_API_URL', 'AGILITY_DATASET', 'AGILITY_API_VERSION', 'AGILITY_PERSPECTIVE',
  'AGILITY_READ_TOKEN'];
const DEFAULTS = ['', '', API_VERSION, 'published', ''];
const finding = (/** @type {string} */ code, /** @type {string} */ path, /** @type {string} */ message) =>
  ({ code, path, message });

/** `value`'s own data property `key`, or undefined: no getter runs, no prototype is reached, and what a trap throws
 * reads as none. @param {unknown} value @param {string} key */
function own(value, key) {
  if (value === null || typeof value !== 'object') return undefined;
  try {
    const entry = apply(describe, undefined, [value, key]);
    return entry !== undefined && apply(hasOwn, undefined, [entry, 'value']) ? entry.value : undefined;
  } catch { return undefined; }
}

/** Defines `value` at `index` as plain data, so no Array.prototype setter runs. @param {unknown[]} list
 * @param {number} index @param {unknown} value */
function put(list, index, value) {
  apply(defineProperty, undefined, [list, index, { __proto__: null, value, enumerable: true, writable: true,
    configurable: true }]);
}

/** A copy of a dense list of own data items, or null for anything else: a length that is no safe integer from 0
 * to 2^32 - 1, a hole, an accessor, a key past the length, or a trap that throws. @param {unknown} value */
export function ownList(value) {
  try {
    if (!apply(isArray, undefined, [value])) return null;
    const length = own(value, 'length');
    if (!apply(isSafeInteger, undefined, [length]) || length < 0 || length > 0xffffffff) return null;
    // Each key is `length` or a canonical index below it, and ownKeys repeats none: the count leaves no hole.
    const keys = apply(ownKeys, undefined, [value]);
    if (keys.length !== length + 1) return null;
    for (let k = 0; k < keys.length; k++) {
      const key = keys[k], index = typeof key === 'string' ? +key : NaN;
      if (key === 'length') continue;
      if (!apply(isSafeInteger, undefined, [index]) || index < 0 || index >= length || `${index}` !== key) return null;
    }
    /** @type {unknown[]} */ const out = [];
    for (let i = 0; i < length; i++) {
      const entry = apply(describe, undefined, [value, `${i}`]);
      if (entry === undefined || !apply(hasOwn, undefined, [entry, 'value'])) return null;
      put(out, i, entry.value);
    }
    return out;
  } catch { return null; }
}

/** The settings in `source`, in a record with no prototype, so a key it lacks (an unset `token`) never reads one
 * Object.prototype was given. From settings each key is its own string value or ''; from an env each is trimmed,
 * the version and perspective defaulting as `siteConfig` defaults them. `whole` says the four keys a URL needs were
 * own strings. @param {unknown} source @param {boolean} fromEnv @returns {{ config: SiteConfig, whole: boolean }} */
function settings(source, fromEnv) {
  const config = /** @type {SiteConfig} */ (/** @type {unknown} */ ({ __proto__: null }));
  let whole = true;
  for (let i = 0; i < 5; i++) {
    const value = own(source, (fromEnv ? ENV_KEYS : KEYS)[i]);
    if (typeof value !== 'string' && i < 4) whole = false;
    let text = typeof value !== 'string' ? '' : fromEnv ? apply(trim, value, []) : value;
    if (fromEnv && !text) text = DEFAULTS[i];
    if (i < 4 || text) config[KEYS[i]] = text;
  }
  return { config, whole };
}

/** The query URL for a checked config and a string id. @param {SiteConfig} config @param {string} id */
const urlFor = (config, id) => queryUrl(config, SITE_QUERY, { __proto__: null, id });

/** Barkpark's query URL for one site: SITE_QUERY with `$id` as a JSON string. The settings are read as own data;
 * settings whose apiUrl, dataset, apiVersion and perspective are not own strings, or an id that is not a string,
 * throw a fresh TypeError, never what a getter or trap would. @param {SiteConfig} config @param {string} id */
export function siteQueryUrl(config, id) {
  const read = settings(config, false);
  if (!read.whole || typeof id !== 'string') {
    throw construct(SavedTypeError, ['siteQueryUrl takes settings of own strings and a string site id']);
  }
  return urlFor(read.config, id);
}

/** The settings `options` gives: its `config`, else `siteConfig` over the own string values of its `env`, read
 * as data either way. @param {unknown} options @returns {SiteConfig} */
function optionsConfig(options) {
  const config = own(options, 'config');
  return config !== undefined ? settings(config, false).config : settings(own(options, 'env'), true).config;
}

/** `configFindings` copied, or one finding when it throws or answers no list. @param {SiteConfig} config */
function checkConfig(config) {
  let found;
  try { found = ownList(configFindings(config, 'site')); } catch { found = null; }
  return found ?? [finding('config', '', 'the settings could not be checked')];
}

/**
 * One site from Barkpark, checked by the site type before a host routes it: 200 with `site`, a copy `readSite` made
 * (never the answer itself), 404 when no site document has that id in the perspective, 422 with the site type's
 * findings when the document breaks it, 500 when the settings or id cannot make a query, 502 when Barkpark cannot be
 * reached or does not answer `{ result }`. Never throws or rejects. `config` defaults to `siteConfig(env)`. Options,
 * settings, env and the answer are read through property descriptors, so none of their getters runs; a proxy's traps
 * do run, and one that throws is caught and refused (500 for options and settings, 502 or 422 for the answer).
 * @param {string} siteId
 * @param {{ config?: SiteConfig, env?: Record<string, string | undefined>, fetch?: Fetch }} [options]
 * @returns {Promise<FetchedSite>}
 */
export async function fetchSite(siteId, options = {}) {
  const config = optionsConfig(options);
  const id = typeof siteId === 'string' ? siteId : '';
  const wrong = checkConfig(config);
  if (apply(exec, SITE_ID, [id]) === null) {
    put(wrong, wrong.length,
      finding('config', 'id', 'a site id is a Barkpark document id: letters, digits, ., _ and -, at most 128'));
  }
  if (wrong.length) return { status: 500, findings: /** @type {Finding[]} */ (wrong) };
  const fetch = /** @type {Fetch} */ (own(options, 'fetch') ?? own(GLOBAL, 'fetch'));
  let got;
  try { got = await askBarkpark(config, urlFor(config, id), fetch); } catch { got = undefined; }
  if (own(got, 'status') !== 200) {
    const findings = ownList(own(got, 'findings')) ?? [finding('fetch', '', 'Barkpark could not be asked')];
    return { status: 502, findings: /** @type {Finding[]} */ (findings) };
  }
  const result = own(got, 'result');
  if (result === null)
    return { status: 404, findings: [finding('site-missing', '', 'no site has that id in this perspective')] };
  let read;
  try { read = readSite(result); } catch { read = undefined; }
  const site = own(read, 'site');
  if (site !== null && typeof site === 'object') return { status: 200, site, findings: [] };
  const findings = ownList(own(read, 'findings')) ?? [finding('site-data', '', 'a site is JSON data')];
  return { status: 422, findings: /** @type {Finding[]} */ (findings) };
}
