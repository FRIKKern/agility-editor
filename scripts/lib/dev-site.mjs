// The dev server's site (M4, src/model/site.js): the editor's draft is its home page, between a shared header and
// footer, beside a draft page and one redirect, so every part of the site type runs here. GET /api/site reads it and
// PUT /api/site replaces it when it validates; /site/... serves its pages and redirects (src/core/site-route.js), and
// /sitemap.xml its sitemap. The tests' starting page comes from here too, with the site it sits in.
import { routeSite } from '../../src/core/site-route.js';
import { SITEMAP_PATH } from '../../src/model/site-paths.js';
import { validateSite } from '../../src/model/site.js';
import { readDraftJson, staleRev } from './draft.mjs';
import { renderSitePage } from './site-live.mjs';

export { createNewPage } from '../../src/model/new-page.js';
export { START_IMAGE, startImage, startPage } from './start-page.mjs';

export const SITE_API = '/api/site';
export const SITE_MOUNT = '/site';
/** The page that is the editor's draft, by its document id: its sections are always the draft's one section. */
export const DRAFT_PAGE = 'm1-page';
const HTML = 'text/html; charset=utf-8';

/** A section of blocks, one row each across a 12-column frame. @param {string} id @param {object[]} blocks */
function rows(id, blocks) {
  const places = Object.fromEntries(blocks.map((block, i) => [block.id, { area: [i + 1, 1, i + 2, 13] }]));
  return { type: 'section', id, blocks, layout: { mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
    frames: { wide: { cols: 12, ref: true, places } }, relations: [] } };
}

/** The synthetic site the dev server starts with. */
export function startSite() {
  return {
    type: 'site', id: 'dev-site', baseUrl: 'https://site.example',
    globalSections: {
      header: rows('site-header', [{ type: 'paragraph', id: 'site-name', text: 'Example site' }]),
      footer: rows('site-footer', [{ type: 'paragraph', id: 'site-note', text: 'Each page ships with its proof.' }]),
    },
    pages: [
      { id: DRAFT_PAGE, path: '/', title: 'Welcome' },
      { id: 'coming-soon', path: '/coming-soon', title: 'Coming soon', draft: true,
        sections: [rows('soon', [{ type: 'heading', id: 'soon-title', level: 1, heading: 'Coming soon' }])] },
    ],
    redirects: [{ from: '/home', to: '/', status: 301 }],
  };
}

/** `site` with the draft page's sections set to `section`; anything that is not a site with pages stays as it is.
 * @param {any} site @param {unknown} section */
export function withDraft(site, section) {
  if (site === null || typeof site !== 'object' || Array.isArray(site) || !Array.isArray(site.pages)) return site;
  const pages = site.pages.map((page) => page?.id === DRAFT_PAGE ? { ...page, sections: [section] } : page);
  return { ...site, pages };
}

/**
 * @param {{ draft: { section: unknown, fields?: any } }} document the editor's draft (draft.mjs devDocument)
 * @param {string} links the live page's stylesheet links
 * @param {string} [first] the site's first revision
 */
export function devSite(document, links, first = '1') {
  let site = startSite();
  let rev = first;
  const current = () => withDraft(site, document.draft.section);

  /** GET or PUT /api/site. PUT takes `{ site, rev }`: a stale rev is refused (409), a site with findings too (422). */
  async function api(req, json) {
    if (req.method === 'GET') return json(200, { site, rev, findings: validateSite(current()) });
    const { body, status, error } = await readDraftJson(req);
    if (error) return json(status, { error });
    if (staleRev(body, rev)) return json(409, { error: 'Site changed.' });
    const findings = validateSite(withDraft(body?.site, document.draft.section));
    if (findings.length) return json(422, { error: 'The site has problems.', findings });
    site = body.site;
    rev = String(Number(rev) + 1);
    return json(200, { site, rev, findings });
  }

  /** GET or HEAD of /sitemap.xml or a path under /site. Draft pages show here, marked noindex, and never in the
   * sitemap. */
  function serve(pathname, frame, send, json) {
    const mount = pathname === SITEMAP_PATH ? '' : SITE_MOUNT;
    const answer = routeSite(current(), pathname, { mount, drafts: true });
    if (answer.kind === 'invalid') return json(500, { error: 'The site has problems.', findings: answer.findings });
    if (answer.kind === 'missing') return json(404, { error: 'Not found.' });
    if (answer.kind === 'sitemap') return send(200, answer.body, answer.type);
    if (answer.kind === 'redirect') return send(answer.status, '', 'text/plain', { location: answer.location });
    const noindex = answer.page.draft || answer.page.noindex ? { 'x-robots-tag': 'noindex' } : {};
    return send(200, renderSitePage(answer, document.draft.fields, frame, links), HTML,
      { 'content-security-policy': "script-src 'none'", ...noindex });
  }

  /** Whether the site answers this request. @param {string} method @param {string} pathname */
  const owns = (method, pathname) => pathname === SITE_API ? method === 'GET' || method === 'PUT'
    : (method === 'GET' || method === 'HEAD')
      && (pathname === SITEMAP_PATH || pathname === SITE_MOUNT || pathname.startsWith(`${SITE_MOUNT}/`));

  /** @param {import('node:http').IncomingMessage} req @param {string} pathname
   * @param {URLSearchParams} searchParams `frame` forces a page's frame, as on /live */
  const route = (req, pathname, searchParams, send, json) => pathname === SITE_API ? api(req, json)
    : serve(pathname, searchParams.get('frame'), send, json);

  return { get site() { return current(); }, get rev() { return rev; }, owns, route };
}
