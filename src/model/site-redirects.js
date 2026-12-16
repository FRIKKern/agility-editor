// A site's redirects (site.js): sources, destinations and statuses, and the chains and loops a reader would follow.
import { redirectTarget, sitePath, SITEMAP_PATH } from './site-paths.js';

/** @typedef {(code: string, path: string, message: string) => void} AddFinding */

export const REDIRECT_STATUSES = Object.freeze([301, 302, 307, 308]);

/** @param {unknown} value @returns {value is Record<string, unknown>} */
const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/** @param {unknown} redirects @param {string} origin @param {Set<string>} pagePaths @param {AddFinding} add */
export function checkRedirects(redirects, origin, pagePaths, add) {
  if (redirects === undefined) return;
  if (!Array.isArray(redirects)) return add('redirects', 'redirects', 'redirects is a list');
  /** @type {Map<string, { local: string | null, at: string }>} */
  const edges = new Map();
  for (const [index, redirect] of redirects.entries()) {
    const at = `redirects.${index}`;
    if (!isRecord(redirect)) {
      add('redirect', at, 'a redirect is an object');
      continue;
    }
    const from = sitePath(redirect.from);
    const to = redirectTarget(redirect.to, origin);
    if (!from) add('redirect-from', `${at}.from`, 'a redirect source starts with one / and has no query or fragment');
    else if (from === SITEMAP_PATH) add('reserved-path', `${at}.from`, `${SITEMAP_PATH} is the sitemap`);
    else if (edges.has(from)) add('duplicate-from', `${at}.from`, 'redirect sources must be unique');
    else if (pagePaths.has(from)) add('redirect-shadows-page', `${at}.from`, 'a redirect source hides a page there');
    if (!to) add('redirect-to', `${at}.to`, 'a redirect leads to a /path or an HTTP(S) URL with no space or control');
    if (!REDIRECT_STATUSES.includes(/** @type {number} */ (redirect.status))) {
      add('redirect-status', `${at}.status`, 'redirect status is 301, 302, 307 or 308');
    }
    if (from && !edges.has(from)) edges.set(from, { local: to?.local ?? null, at: `${at}.to` });
  }
  // A reader follows one redirect to a page: one that leads to another source is a chain, or a loop when it returns.
  for (const [from, { local, at }] of edges) {
    if (local === null || !edges.has(local)) continue;
    const seen = new Set([from]);
    let next = /** @type {string | null} */ (local);
    while (next !== null && edges.has(next) && !seen.has(next)) {
      seen.add(next);
      next = /** @type {{ local: string | null }} */ (edges.get(next)).local;
    }
    if (next === from) add('redirect-loop', at, 'a redirect leads back to its own source');
    else add('redirect-chain', at, 'a redirect leads to another redirect; point it at where that one ends');
  }
}
