// Asks Barkpark for a site with SITE_QUERY (docs/SITE.md): the site type of src/model/site.js read from one stored
// `site` document, as a starter does at build or request time. Pure but for the one fetch it is handed: it never
// throws, and every way the ask fails comes back as a status with findings.
import { readSite } from '../model/site.js';
import { askBarkpark, configFindings, queryUrl, siteConfig } from './page-fetch.js';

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

/** A Barkpark document id: letters, digits, `.`, `_` and `-`, at most 128, as `drafts.<id>` is under `raw`. */
const SITE_ID = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;
const CONFIG_KEYS = /** @type {const} */ (['apiUrl', 'dataset', 'apiVersion', 'perspective', 'token']);
const ENV_KEYS = ['AGILITY_API_URL', 'AGILITY_DATASET', 'AGILITY_API_VERSION', 'AGILITY_PERSPECTIVE',
  'AGILITY_READ_TOKEN'];
const finding = (/** @type {string} */ code, /** @type {string} */ path, /** @type {string} */ message) =>
  ({ code, path, message });

/** Barkpark's query URL for one site: SITE_QUERY with `$id` as a JSON string.
 * @param {SiteConfig} config @param {string} id */
export const siteQueryUrl = (config, id) => queryUrl(config, SITE_QUERY, { id });

/** `value`'s own data property `key`, or undefined: no getter or trap runs.
 * @param {unknown} value @param {string} key */
function ownValue(value, key) {
  if (value === null || typeof value !== 'object') return undefined;
  try {
    const entry = Object.getOwnPropertyDescriptor(value, key);
    return entry && Object.hasOwn(entry, 'value') ? entry.value : undefined;
  } catch { return undefined; }
}

/** `value`'s own data property `key` when it is a string, else ''. @param {unknown} value @param {string} key */
const ownText = (value, key) => {
  const text = ownValue(value, key);
  return typeof text === 'string' ? text : '';
};

/** The settings as plain strings: a key that is missing, inherited, a getter or not a string reads as unset.
 * @param {unknown} config @returns {SiteConfig} */
function readConfig(config) {
  const [apiUrl, dataset, apiVersion, perspective, token] = CONFIG_KEYS.map((key) => ownText(config, key));
  return { apiUrl, dataset, apiVersion, perspective, ...(token ? { token } : {}) };
}

/** The settings `options` gives: its `config`, else `siteConfig` over the own string values of its `env`.
 * @param {unknown} options @returns {SiteConfig} */
function optionsConfig(options) {
  const config = ownValue(options, 'config');
  if (config !== undefined) return readConfig(config);
  const env = ownValue(options, 'env');
  return readConfig(siteConfig(Object.fromEntries(ENV_KEYS.map((name) => [name, ownText(env, name) || undefined]))));
}

/**
 * One site from Barkpark, checked by the site type before a host routes it: 200 with `site`, a copy `readSite` made
 * (never the answer itself), 404 when no site document has that id in the perspective, 422 with the site type's
 * findings when the document breaks it, 500 when the settings or id cannot make a query, 502 when Barkpark cannot be
 * reached or does not answer `{ result }`. Never throws. `config` defaults to `siteConfig(env)`.
 * @param {string} siteId
 * @param {{ config?: SiteConfig, env?: Record<string, string | undefined>, fetch?: Fetch }} [options]
 * @returns {Promise<FetchedSite>}
 */
export async function fetchSite(siteId, options = {}) {
  const config = optionsConfig(options);
  const id = typeof siteId === 'string' ? siteId : '';
  const wrong = configFindings(config, 'site').concat(SITE_ID.test(id) ? []
    : [finding('config', 'id', 'a site id is a Barkpark document id: letters, digits, ., _ and -, at most 128')]);
  if (wrong.length) return { status: 500, findings: wrong };
  const fetch = /** @type {Fetch} */ (ownValue(options, 'fetch') ?? globalThis.fetch);
  const got = await askBarkpark(config, siteQueryUrl(config, id), fetch);
  if (got.status !== 200) return got;
  if (got.result === null)
    return { status: 404, findings: [finding('site-missing', '', 'no site has that id in this perspective')] };
  const { site, findings } = readSite(got.result);
  return site ? { status: 200, site, findings: [] } : { status: 422, findings };
}
