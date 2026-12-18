// Asks Barkpark for one page with PAGE_QUERY (docs/PAGE-SHAPE.md), as a site does at build or request time. Pure but
// for the one fetch it is handed: it never throws, and every way the ask fails comes back as a finding.
import { PAGE_QUERY } from './page-shape.js';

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
const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]']);
const finding = (/** @type {string} */ code, /** @type {string} */ path, /** @type {string} */ message) =>
  ({ code, path, message });
const CONFIG_KEYS = /** @type {const} */ (['apiUrl', 'dataset', 'apiVersion', 'perspective', 'token']);
const ENV_KEYS = ['AGILITY_API_URL', 'AGILITY_DATASET', 'AGILITY_API_VERSION', 'AGILITY_PERSPECTIVE',
  'AGILITY_READ_TOKEN'];

/**
 * `value`'s own data property `key` as `{ value }`, or null when it has none. It reads the property descriptor, so
 * no getter runs. A proxy's traps do run; one that throws is caught and reads as none.
 * @param {unknown} value @param {string} key
 */
function ownEntry(value, key) {
  if (value === null || typeof value !== 'object') return null;
  try {
    const entry = Object.getOwnPropertyDescriptor(value, key);
    return entry && Object.hasOwn(entry, 'value') ? { value: entry.value } : null;
  } catch { return null; }
}

/** `value`'s own data property `key`, or undefined, read as `ownEntry` reads it.
 * @param {unknown} value @param {string} key */
export const ownValue = (value, key) => ownEntry(value, key)?.value;

/** The first `count` items of `value`'s own data property `key` when that is an array, each its own data item read
 * once, else undefined: a hole, a getter, an index only Array.prototype holds or a revoked proxy reads as none.
 * @param {unknown} value @param {string} key @param {number} count @returns {unknown[]} */
export function ownItems(value, key, count) {
  const list = ownValue(value, key);
  let array = false;
  try { array = Array.isArray(list); } catch { /* a revoked proxy is no list */ }
  return Array.from({ length: count }, (_, at) => array ? ownValue(list, String(at)) : undefined);
}

/** `value`'s own data property `key` when it is a string, else ''. @param {unknown} value @param {string} key */
const ownText = (value, key) => {
  const text = ownValue(value, key);
  return typeof text === 'string' ? text : '';
};

/** The settings as plain strings: a key that is missing, inherited, a getter or not a string reads as unset.
 * @param {unknown} config @returns {SiteConfig} */
export function readConfig(config) {
  const [apiUrl, dataset, apiVersion, perspective, token] = CONFIG_KEYS.map((key) => ownText(config, key));
  return { apiUrl, dataset, apiVersion, perspective, ...(token ? { token } : {}) };
}

/** `siteConfig` over the own string values of `env` only, read as `readConfig` reads settings.
 * @param {unknown} env @returns {SiteConfig} */
export const envConfig = (env) =>
  siteConfig(Object.fromEntries(ENV_KEYS.map((name) => [name, ownText(env, name) || undefined])));

/**
 * The site's Barkpark settings from its environment (AGILITY_API_URL, AGILITY_DATASET, AGILITY_API_VERSION,
 * AGILITY_PERSPECTIVE, AGILITY_READ_TOKEN), with the documented version and `published` when they are unset.
 * @param {Record<string, string | undefined>} env @returns {SiteConfig}
 */
export function siteConfig(env) {
  const token = env.AGILITY_READ_TOKEN?.trim();
  return { apiUrl: env.AGILITY_API_URL?.trim() ?? '', dataset: env.AGILITY_DATASET?.trim() ?? '',
    apiVersion: env.AGILITY_API_VERSION?.trim() || API_VERSION, perspective: env.AGILITY_PERSPECTIVE?.trim()
      || 'published', ...(token ? { token } : {}) };
}

/** The page ids a static build draws, from AGILITY_PAGE_IDS: comma separated, blanks and repeats dropped.
 * @param {Record<string, string | undefined>} env @returns {string[]} */
export const pageIds = (env) => [...new Set((env.AGILITY_PAGE_IDS ?? '').split(',').map((id) => id.trim())
  .filter(Boolean))];

/** Why `config` and `id` cannot make a query URL, in a stable order; empty when they can.
 * @param {SiteConfig} config @param {unknown} id @returns {Finding[]} */
export function configFindings(config, id) {
  /** @type {Finding[]} */
  const out = [];
  const url = URL.canParse(config.apiUrl) ? new URL(config.apiUrl) : null;
  if (!url || !(url.protocol === 'https:' || (url.protocol === 'http:' && LOCAL.has(url.hostname)))
    || url.username || url.password || url.search || url.hash)
    out.push(finding('config', 'apiUrl', 'AGILITY_API_URL is an https URL with no query, or http on this machine'));
  if (!DATASET.test(config.dataset))
    out.push(finding('config', 'dataset', 'AGILITY_DATASET is lowercase letters, digits, _ and -'));
  if (!VERSION.test(config.apiVersion)) out.push(finding('config', 'apiVersion', 'AGILITY_API_VERSION is a date'));
  if (!PERSPECTIVES.includes(config.perspective))
    out.push(finding('config', 'perspective', `AGILITY_PERSPECTIVE is one of ${PERSPECTIVES.join(', ')}`));
  if (typeof id !== 'string' || !id.trim()) out.push(finding('config', 'id', 'a page id is a nonempty string'));
  return out;
}

/** Barkpark's query URL for `query`: GET …/v<apiVersion>/data/query/<dataset>, each param as `$<name>` holding JSON,
 * then the perspective. @param {SiteConfig} config @param {string} query @param {Record<string, unknown>} params */
export function queryUrl(config, query, params) {
  const base = config.apiUrl.replace(/\/+$/, '');
  const search = new URLSearchParams({ query });
  for (const [name, value] of Object.entries(params)) search.set(`$${name}`, JSON.stringify(value));
  search.set('perspective', config.perspective);
  return `${base}/v${config.apiVersion}/data/query/${config.dataset}?${search}`;
}

/** Barkpark's query URL for one page: PAGE_QUERY with `$id` as a JSON string.
 * @param {SiteConfig} config @param {string} id */
export const pageQueryUrl = (config, id) => queryUrl(config, PAGE_QUERY, { id });

/** @typedef {(url: string, init: { headers: Record<string, string> }) => Promise<{ ok: boolean, status: number,
 *   json(): Promise<unknown> }>} Fetch */

const failed = (/** @type {string} */ path, /** @type {string} */ message) =>
  ({ status: /** @type {const} */ (502), findings: [finding('fetch', path, message)] });

/**
 * The `result` Barkpark answers at `url`, a query URL made from `config` (plain strings, as `readConfig` makes them):
 * status 200 with `result` (null included), or 502 when Barkpark cannot be reached or does not answer `{ result }` as
 * data. Never throws or rejects: a response whose `ok`, `status` or `json` throws is a 502, and `result` is read by
 * its descriptor, so a getter there never runs.
 * @param {SiteConfig} config @param {string} url @param {Fetch} fetch
 * @returns {Promise<{ status: 200, result: unknown, findings: Finding[] } | { status: 502, findings: Finding[] }>}
 */
export async function askBarkpark(config, url, fetch) {
  /** @type {Record<string, string>} */
  const headers = { accept: 'application/json' };
  if (config.token) headers.authorization = `Bearer ${config.token}`;
  let response, body;
  try { response = await fetch(url, { headers }); } catch { return failed('', 'Barkpark could not be reached'); }
  try {
    if (!response?.ok) return failed('', `Barkpark answered ${Number(response?.status) || 'nothing'}`);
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
  const settings = readConfig(config);
  const wrong = configFindings(settings, id);
  if (wrong.length) return { status: 500, findings: wrong };
  const fetch = /** @type {Fetch} */ (ownValue(options, 'fetch') ?? globalThis.fetch);
  const got = await askBarkpark(settings, pageQueryUrl(settings, id), fetch);
  return got.status === 200 ? { status: 200, page: got.result, findings: [] } : got;
}
