// The three requests that publishing takes, and the one place they are built. Asking for a review stores nothing. The
// publish itself always carries the review the author looked at and the version of the draft it was made from, so
// Barkpark refuses it when either has changed.
import { API_VERSION, queryUrl } from '../core/page-fetch.js';
import { draftRoutes } from './barkpark-write.js';

/** @typedef {{ id: string, draftId: string, reviewUrl: string, publishUrl: string, rowsUrl: string }} PublishRoutes */

const MUTATE = '/v1/data/mutate/';
/** The draft and the published page as they are stored, in one answer. */
export const ROWS_QUERY = '*[_type == "page" && (_id == $id || _id == $draftId)]';

/** Every request that publishing makes for one page: a POST to `reviewUrl` and `publishUrl`, and a GET of `rowsUrl`
 * after a publish without an answer. A host that passes requests on lets these through beside `draftRoutes`.
 * @param {Parameters<typeof draftRoutes>[0]} settings @returns {PublishRoutes} */
export function publishRoutes(settings) {
  const { id, draftId, firstUrl } = draftRoutes(settings);
  const [apiUrl, dataset] = firstUrl.split(MUTATE);
  const config = { apiUrl, dataset, apiVersion: API_VERSION, perspective: 'raw' };
  return { id, draftId, reviewUrl: `${apiUrl}/v1/data/publish-review/${dataset}`, publishUrl: firstUrl,
    rowsUrl: queryUrl(config, ROWS_QUERY, /** @type {any} */ ({ __proto__: null, id, draftId })) };
}

/** The body of a request to `url`. A publish is never built without a version and a review.
 * @param {PublishRoutes} routes @param {string} url @param {unknown} [rev] @param {unknown} [review] */
export function publishWrite(routes, url, rev, review) {
  const page = { id: routes.id, type: 'page' };
  if (url === routes.reviewUrl) return JSON.stringify(page);
  if (url !== routes.publishUrl) throw new Error('A page is published only on /v1.');
  for (const part of [rev, review]) {
    if (typeof part !== 'string' || !part) throw new Error('A page is published only from a review of this version.');
  }
  const publish = { ...page, ifRevisionID: rev, publishApproval: { confirm: true, review } };
  return JSON.stringify({ mutations: [{ publish }] });
}
