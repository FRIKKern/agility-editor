// Asks Barkpark for one page with PAGE_QUERY (docs/PAGE-SHAPE.md), as a site does at build or request time. Pure but
// for the one fetch it is handed: it never throws, and every way the ask fails comes back as a finding. It runs beside
// page code that may replace a built-in or plant a prototype member, so each built-in it calls is taken at load, and
// settings, env, params and options are read as own data, once per key (page-fetch-read.js): no getter of theirs runs.
import { PAGE_QUERY } from './page-shape.js';
import {
  apply, commaList, construct, exec, formEncode, newMemo, noTrailingSlash, ownEntry, ownItems, ownParams, ownText,
  paramsSearch, put, trim,
} from './page-fetch-read.js';

/** @typedef {import('../model/types.js').Finding} Finding */
/**
 * Where a site reads its pages. `apiUrl` is Barkpark's base URL (https, or http on this machine only), `dataset`
 * the dataset, `apiVersion` the dated API version, `perspective` Barkpark's perspective (a site reads `published`),
 * `token` an optional read token sent as a bearer header.
 * @typedef {{ apiUrl: string, dataset: string, apiVersion: string, perspective: string, token?: string }} SiteConfig
 */
/** @typedef {{ status: 200, page: unknown, findings: Finding[] }
 *   | { status: 500 | 502, findings: Finding[] }} Fetched */

/** The API version the page shape is documented against. */
export const API_VERSION = '2025-02-19';
export const PERSPECTIVES = Object.freeze(['published', 'drafts', 'previewDrafts', 'raw']);

const DATASET = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const VERSION = /^\d{4}-\d{2}-\d{2}$/;
// No prototype, so a host named like an Object.prototype member is never local.
const LOCAL = { __proto__: null, localhost: true, '127.0.0.1': true, '[::1]': true };
const SavedURL = URL, canParse = URL.canParse, SavedNumber = Number;
const describe = Reflect.getOwnPropertyDescriptor, GLOBAL = globalThis;
/** URL.prototype's getter for `key`, taken once. @param {string} key @returns {Function} */
const urlGetter = (key) => describe(URL.prototype, key).get;
const PROTOCOL = urlGetter('protocol'), HOSTNAME = urlGetter('hostname'), USERNAME = urlGetter('username');
const PASSWORD = urlGetter('password'), SEARCH = urlGetter('search'), HASH = urlGetter('hash');
const part = (/** @type {URL} */ url, /** @type {Function} */ get) => apply(get, url, []);
const finding = (/** @type {string} */ code, /** @type {string} */ path, /** @type {string} */ message) =>
  ({ code, path, message });
const PERSPECTIVE_LIST = 'published, drafts, previewDrafts, raw';

/** `value`'s own data property `key`, or undefined. It reads the property descriptor once, so no getter runs. A
 * proxy's traps do run; one that throws is caught and reads as none. @param {unknown} value @param {string} key
 * @param {import('./page-fetch-read.js').Memo} [memo] */
export function ownValue(value, key, memo = newMemo()) {
  const entry = ownEntry(value, key, memo);
  return entry === null ? undefined : entry.value;
}

/** The first `count` items of `value`'s own data property `key` when that is an array, each its own data item read
 * once, else undefined: a hole, a getter, an index only Array.prototype holds or a revoked proxy reads as none. */
export { ownItems };

/** The settings as plain strings: a key that is missing, inherited, a getter or not a string reads as unset.
 * @param {unknown} config @param {import('./page-fetch-read.js').Memo} [memo] @returns {SiteConfig} */
export function readConfig(config, memo = newMemo()) {
  const apiUrl = ownText(config, 'apiUrl', memo), dataset = ownText(config, 'dataset', memo);
  const apiVersion = ownText(config, 'apiVersion', memo), perspective = ownText(config, 'perspective', memo);
  const token = ownText(config, 'token', memo);
  return token ? { apiUrl, dataset, apiVersion, perspective, token } : { apiUrl, dataset, apiVersion, perspective };
}

/** `siteConfig` over the own string values of `env` only, read as `readConfig` reads settings.
 * @param {unknown} env @returns {SiteConfig} */
export const envConfig = (env) => siteConfig(/** @type {Record<string, string | undefined>} */ (env));

/** `env`'s own string value at `key`, trimmed, or ''. @param {unknown} env @param {string} key
 * @param {import('./page-fetch-read.js').Memo} memo */
const envText = (env, key, memo) => trim(ownText(env, key, memo));

/**
 * The site's Barkpark settings from its environment (AGILITY_API_URL, AGILITY_DATASET, AGILITY_API_VERSION,
 * AGILITY_PERSPECTIVE, AGILITY_READ_TOKEN), with the documented version and `published` when they are unset. Each
 * is `env`'s own string value, read once: a key that is missing, inherited, a getter or not a string reads as unset.
 * @param {Record<string, string | undefined>} env @returns {SiteConfig}
 */
export function siteConfig(env) {
  const memo = newMemo(), apiUrl = envText(env, 'AGILITY_API_URL', memo);
  const dataset = envText(env, 'AGILITY_DATASET', memo);
  const apiVersion = envText(env, 'AGILITY_API_VERSION', memo) || API_VERSION;
  const perspective = envText(env, 'AGILITY_PERSPECTIVE', memo) || 'published';
  const token = envText(env, 'AGILITY_READ_TOKEN', memo);
  return token ? { apiUrl, dataset, apiVersion, perspective, token } : { apiUrl, dataset, apiVersion, perspective };
}

/** The page ids a static build draws, from AGILITY_PAGE_IDS (`env`'s own string value): comma separated, blanks and
 * repeats dropped. @param {Record<string, string | undefined>} env @returns {string[]} */
export const pageIds = (env) => commaList(ownText(env, 'AGILITY_PAGE_IDS'));

/** Whether `perspective` is one of PERSPECTIVES, by an indexed loop. @param {string} perspective */
function knownPerspective(perspective) {
  for (let i = 0; i < PERSPECTIVES.length; i++) if (PERSPECTIVES[i] === perspective) return true;
  return false;
}

/** Whether `text` is an https URL with no user, query or fragment, or http on this machine. @param {string} text */
function goodApiUrl(text) {
  if (!apply(canParse, SavedURL, [text])) return false;
  const url = construct(SavedURL, [text]), protocol = part(url, PROTOCOL);
  return (protocol === 'https:' || (protocol === 'http:' && LOCAL[part(url, HOSTNAME)] === true))
    && !part(url, USERNAME) && !part(url, PASSWORD) && !part(url, SEARCH) && !part(url, HASH);
}

/** Why `config` and `id` cannot make a query URL, in a stable order; empty when they can. The settings are read as
 * `readConfig` reads them. @param {SiteConfig} config @param {unknown} id @returns {Finding[]} */
export function configFindings(config, id) {
  const { apiUrl, dataset, apiVersion, perspective } = readConfig(config);
  /** @type {Finding[]} */
  const out = [];
  const add = (/** @type {string} */ path, /** @type {string} */ message) =>
    put(out, out.length, finding('config', path, message));
  if (!goodApiUrl(apiUrl)) add('apiUrl', 'AGILITY_API_URL is an https URL with no query, or http on this machine');
  if (apply(exec, DATASET, [dataset]) === null) add('dataset', 'AGILITY_DATASET is lowercase letters, digits, _ and -');
  if (apply(exec, VERSION, [apiVersion]) === null) add('apiVersion', 'AGILITY_API_VERSION is a date');
  if (!knownPerspective(perspective)) add('perspective', `AGILITY_PERSPECTIVE is one of ${PERSPECTIVE_LIST}`);
  if (typeof id !== 'string' || !trim(id)) add('id', 'a page id is a nonempty string');
  return out;
}

/** Barkpark's query URL for `query`: GET …/v<apiVersion>/data/query/<dataset>, each param as `$<name>` holding JSON,
 * then the perspective. The settings are read as `readConfig` reads them, and `params` as `ownParams` reads them.
 * @param {SiteConfig} config @param {string} query @param {Record<string, unknown>} params */
export function queryUrl(config, query, params) {
  // One memo for both, so settings and params that are the same proxy are read once.
  const memo = newMemo(), { apiUrl, dataset, apiVersion, perspective } = readConfig(config, memo);
  const search = `query=${formEncode(typeof query === 'string' ? query : '')}${paramsSearch(ownParams(params, memo))}`;
  return `${noTrailingSlash(apiUrl)}/v${apiVersion}/data/query/${dataset}?${search}&perspective=${
    formEncode(perspective)}`;
}

/** Barkpark's query URL for one page: PAGE_QUERY with `$id` as a JSON string.
 * @param {SiteConfig} config @param {string} id */
export const pageQueryUrl = (config, id) => queryUrl(config, PAGE_QUERY, { __proto__: null, id });

/** @typedef {(url: string, init: { headers: Record<string, string> }) => Promise<{ ok: boolean, status: number,
 *   json(): Promise<unknown> }>} Fetch */

const failed = (/** @type {string} */ path, /** @type {string} */ message) =>
  ({ status: /** @type {const} */ (502), findings: [finding('fetch', path, message)] });

/** A response's status as a number for its message: a value that is no number, string or boolean (a record with no
 * prototype included) is never coerced, and reads as none. @param {unknown} status */
const statusCode = (status) =>
  typeof status === 'number' || typeof status === 'string' || typeof status === 'boolean' ? SavedNumber(status) : NaN;

/**
 * The `result` Barkpark answers at `url`, a query URL made from `config` (plain strings, as `readConfig` makes them):
 * status 200 with `result` (null included), or 502 when Barkpark cannot be reached or does not answer `{ result }` as
 * data. Never throws or rejects: a response whose `ok`, `status` or `json` throws is a 502, and `result` is read by
 * its descriptor, so a getter there never runs. The token is `config`'s own string, and the headers are built as
 * literals, so no Object.prototype setter sees it.
 * @param {SiteConfig} config @param {string} url @param {Fetch} fetch
 * @returns {Promise<{ status: 200, result: unknown, findings: Finding[] } | { status: 502, findings: Finding[] }>}
 */
export async function askBarkpark(config, url, fetch) {
  const token = ownText(config, 'token');
  /** @type {Record<string, string>} */
  const headers = token ? { accept: 'application/json', authorization: `Bearer ${token}` }
    : { accept: 'application/json' };
  let response, body;
  try { response = await fetch(url, { headers }); } catch { return failed('', 'Barkpark could not be reached'); }
  try {
    if (!response?.ok) return failed('', `Barkpark answered ${statusCode(response?.status) || 'nothing'}`);
  } catch { return failed('', 'Barkpark answered something that is not a response'); }
  try { body = await response.json(); } catch { return failed('', 'Barkpark did not answer JSON'); }
  const entry = ownEntry(body, 'result');
  if (!entry) return failed('result', 'Barkpark answered without a result');
  return { status: 200, result: entry.value, findings: [] };
}

/**
 * One page answer from Barkpark: status 200 with `page` (null when no page has that id), 500 when the settings
 * cannot make a query, 502 when Barkpark cannot be reached or does not answer `{ result }`. Never throws or rejects:
 * the settings and options are read as data (`readConfig`), so no getter of theirs runs.
 * @param {SiteConfig} config @param {string} id @param {{ fetch?: Fetch }} [options]
 * @returns {Promise<Fetched>}
 */
export async function fetchPage(config, id, options = {}) {
  // One memo, so settings and options that are the same proxy are read once. The default fetch is the global one at
  // call time, as hosts (Next, tests) put theirs there after this module loads.
  const memo = newMemo(), settings = readConfig(config, memo);
  const wrong = configFindings(settings, id);
  if (wrong.length) return { status: 500, findings: wrong };
  const fetch = /** @type {Fetch} */ (ownValue(options, 'fetch', memo) ?? ownValue(GLOBAL, 'fetch'));
  const got = await askBarkpark(settings, pageQueryUrl(settings, id), fetch);
  return got.status === 200 ? { status: 200, page: got.result, findings: [] } : got;
}
