// Where a page is read from and saved to in Barkpark, and the one place a save is built.
//
// A page with a draft is saved to `drafts.<id>` on the dated route. A page that is only published has no such row, and
// Barkpark answers 404 for it. Its first save is a patch on the published id on `/v1`: Barkpark starts a draft from
// the published page and changes only that. The same patch on the dated route changes the published page itself, so
// draftWrite never puts a published id on any other route than `/v1`, whatever it is asked.
import { API_VERSION, configFindings, pageQueryUrl } from '../core/page-fetch.js';
import { sameData } from '../ops/collection-fields.js';

/** @typedef {import('../core/save-findings.js').SentPage} SentPage */
/** @typedef {{ id: string, draftId: string, readUrl: string, writeUrl: string, tryUrl: string, firstUrl: string
 * }} Routes */

const NO_REV = 'This page has no version from Barkpark, so it can’t be saved safely. Nothing was sent. '
  + 'Copy your words, then reload the page.';
/** What each setting should be. A message never says what it was. */
const SETTINGS = {
  origin: '`origin` is Barkpark’s address, such as https://barkpark.example. Only this machine can do without https.',
  dataset: '`dataset` is the dataset’s name in lowercase letters, digits, _ and -.',
  id: '`id` is the page id without `drafts.`.',
};
const FIRST_ROUTE = /^\/w\/[^/]+\/p\/[^/]+\/v1\/data\/mutate\/[^/]+$/;
const SETTABLE = /^(?:sections(?:\[\d+\])?|fields|values)$/;

/** Every request the editor makes for one page. A host that passes them on can refuse all others: a GET of `readUrl`,
 * and a POST to `writeUrl`, `tryUrl` and `firstUrl`.
 * @param {{ origin: string, workspace: string, project: string, dataset: string, id: string }} settings
 * @returns {Routes} */
export function draftRoutes({ origin, workspace, project, dataset, id }) {
  const path = part => {
    if (!part || part === '.' || part === '..') throw new Error('Choose a workspace and project.');
    return encodeURIComponent(part);
  };
  let address;
  try { address = new URL(origin).origin; } catch ({ code }) {
    throw Object.assign(new TypeError(`Invalid URL. ${SETTINGS.origin}`), code && { code });
  }
  const apiUrl = `${address}/w/${path(workspace)}/p/${path(project)}`;
  const config = { apiUrl, dataset, apiVersion: API_VERSION, perspective: 'drafts' };
  const wrong = configFindings(config, id).map(({ path: at }) => at === 'apiUrl' ? 'origin' : at);
  if (!wrong.includes('id') && id.startsWith('drafts.')) wrong.push('id');
  if (wrong.length) throw new Error(['Invalid draft settings.', ...wrong.map(name => SETTINGS[name] ?? '')].join(' '));
  const mutate = version => `${apiUrl}/v${version}/data/mutate/${dataset}`;
  const firstUrl = mutate('1');
  return { id, draftId: `drafts.${id}`, readUrl: pageQueryUrl(config, id), writeUrl: mutate(API_VERSION),
    tryUrl: `${firstUrl}?dryRun=true`, firstUrl };
}

/** The body of a save to `url`: one patch, always with the version it starts from.
 * @param {Routes} routes @param {string} url @param {unknown} rev @param {Record<string, unknown>} set */
export function draftWrite(routes, url, rev, set) {
  if (typeof rev !== 'string' || !rev) throw new Error(NO_REV);
  const plain = set !== null && typeof set === 'object' && !Array.isArray(set);
  if (!plain || !Object.keys(set).every(key => SETTABLE.test(key)))
    throw new Error('A save holds only the page’s content.');
  if (url === routes.writeUrl) {
    if (routes.draftId !== `drafts.${routes.id}`) throw new Error('A save on this route names a draft.');
    return JSON.stringify({ mutations: [{ patch: { id: routes.draftId, ifRevisionID: rev, set } }] });
  }
  const first = url === routes.tryUrl || url === routes.firstUrl;
  if (!first || !FIRST_ROUTE.test(new URL(url).pathname)) throw new Error('A published page is saved only on /v1.');
  const mutations = [{ patch: { id: routes.id, type: 'page', ifRevisionID: rev, set } }];
  // The rehearsal says so in the body as well: a host that drops the address's query must not make it a real save.
  return JSON.stringify(url === routes.tryUrl ? { mutations, dryRun: true } : { mutations });
}

/** `content` as JSON carries it. @param {SentPage} content @returns {SentPage} */
export const asSent = ({ sections, fields, values }) => JSON.parse(JSON.stringify({ sections, fields, values }));

/** Only what differs from the page as it was opened. A section that wasn't edited is never sent, so whatever it holds,
 * seen here or not, stays as Barkpark has it. @param {SentPage} opened @param {SentPage} now */
export function changesIn(opened, now) {
  /** @type {Record<string, unknown>} */ const set = {};
  if (opened.sections.length !== now.sections.length) set.sections = now.sections;
  else {
    now.sections.forEach((section, i) => {
      if (!sameData(opened.sections[i], section)) set[`sections[${i}]`] = section;
    });
  }
  if (!sameData(opened.fields, now.fields)) set.fields = now.fields;
  if (!sameData(opened.values, now.values)) set.values = now.values;
  return set;
}

/** Whether `read` is `sent`, stored and read back. The only difference it overlooks is a `_type` that a read added to a
 * section or a block sent without one. @param {SentPage} sent @param {SentPage} read */
export function sameStored(sent, read) {
  return same(sent.sections, read.sections, 'blocks') && same(sent.fields, read.fields)
    && same(sent.values, read.values);
}
/** @param {any} sent @param {any} read @param {'' | 'blocks' | 'inside'} [where] in a list of sections or blocks,
 *   elsewhere inside one, or outside the sections @returns {boolean} */
function same(sent, read, where = '') {
  if (Array.isArray(sent)) {
    return Array.isArray(read) && sent.length === read.length && sent.every((item, i) => same(item, read[i], where));
  }
  if (sent === null || typeof sent !== 'object') return sent === read;
  if (read === null || typeof read !== 'object' || Array.isArray(read)) return false;
  const added = where === 'blocks' && !Object.hasOwn(sent, '_type') && typeof read._type === 'string' ? 1 : 0;
  const keys = Object.keys(sent);
  return keys.length + added === Object.keys(read).length && keys.every(key => Object.hasOwn(read, key)
    && same(sent[key], read[key], where && (key === 'blocks' ? 'blocks' : 'inside')));
}
