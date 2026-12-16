// M4.1's audit (judge/m4-site-ships.test.mjs): named checks over the site type, its global sections, redirects,
// sitemap and both website starters, run against the modules under any root, so a throwaway copy of src/ with a
// planted fault can be audited the same way. This file holds the loader, the synthetic site, the runner and the
// site-type and redirect checks; ./site-pages.mjs and ./site-starters.mjs hold the rest. Synthetic data only.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const BASE = 'https://judge.example';
/** Characters a header value may carry as it is: printable ASCII, no space, CR or LF. */
export const HEADER_SAFE = /^[\x21-\x7e]+$/;

/** The modules M4.1 ships, read from `root` (the repo, or a copy with a planted fault). @param {string} root */
export async function siteModules(root) {
  const load = (/** @type {string} */ path) => import(pathToFileURL(join(root, path)).href);
  const [site, sitemap, route, render, siteFetch, pageShape, next, astro, nextRoute, astroSitemap, sample] =
    await Promise.all(['src/model/site.js', 'src/model/sitemap.js', 'src/core/site-route.js',
      'src/canvas/site-render.js', 'src/core/site-fetch.js', 'src/core/page-shape.js',
      'starters/next/lib/agility.mjs', 'starters/astro/src/lib/agility.mjs', 'starters/next/app/[[...path]]/route.js',
      'starters/astro/src/pages/sitemap.xml.js', 'starters/site.mjs'].map(load));
  return { ...site, ...sitemap, routeSite: route.routeSite, ...render, SITE_QUERY: siteFetch.SITE_QUERY,
    PAGE_QUERY: pageShape.PAGE_QUERY, next, astro, nextRoute, astroSitemap, sample: sample.default };
}

/** A Seam 1 section of blocks, one row each across a 12-column frame. @param {string} id @param {object[]} blocks */
export function rows(id, blocks) {
  const places = Object.fromEntries(blocks.map((block, i) => [block.id, { area: [i + 1, 1, i + 2, 13] }]));
  return { type: 'section', id, blocks, layout: { mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
    frames: { wide: { cols: 12, ref: true, places } }, relations: [] } };
}
/** A one-paragraph section. @param {string} id @param {string} text */
export const body = (id, text) => rows(id, [{ type: 'paragraph', id: `${id}-p`, text }]);

/**
 * The judge's site: pages out of pathname order, one showing only the header, one showing neither (and so free to
 * reuse the header's id), a path and a title that need escaping, a draft, a noindex page, a redirect per status.
 */
export function judgeSite() {
  return { type: 'site', id: 'judge-site', baseUrl: BASE,
    globalSections: { header: body('g-head', 'Judge site'), footer: body('g-foot', 'Footer & <note>') },
    pages: [
      { id: 'zeta', path: '/Zeta', title: 'Zeta', lastmod: '2026-12-02', sections: [body('zeta-body', 'Zeta')] },
      { id: 'home', path: '/', title: 'Home', sections: [body('home-body', 'Home')] },
      { id: 'about', path: '/about', title: 'About & us', lastmod: '2026-12-01T09:30:00+01:00', globals: ['header'],
        sections: [body('about-body', 'About'), body('about-more', 'More')] },
      { id: 'quote', path: "/a&b'c", title: 'Quote', sections: [body('quote-body', 'Quote')] },
      { id: 'bare', path: '/bare', title: 'Bare', globals: [], sections: [body('g-head', 'Reuses a hidden id')] },
      { id: 'draft', path: '/draft', title: 'Draft', draft: true, sections: [body('draft-body', 'Draft')] },
      { id: 'hidden', path: '/hidden', title: 'Hidden', noindex: true, sections: [body('hidden-body', 'Hidden')] },
    ],
    redirects: [
      { from: '/old', to: '/about', status: 301 },
      { from: '/tmp', to: '/about?x=1#y', status: 302 },
      { from: '/away', to: 'https://elsewhere.example/ü', status: 307 },
      { from: '/same', to: `${BASE}/bare`, status: 308 },
    ] };
}

/** The judge's site with `change` made to it. @param {(site: any) => void} change */
export function edited(change) {
  const site = judgeSite();
  change(site);
  return site;
}

/** The finding codes `validateSite` gives `value`; it must not throw. @param {any} m @param {unknown} value */
export const codes = (m, value) => m.validateSite(value).map((/** @type {{ code: string }} */ f) => f.code);

/** @param {any} m @param {(site: any) => void} change @param {string} code */
export function refuses(m, change, code) {
  const found = codes(m, edited(change));
  assert.ok(found.includes(code), `expected ${code}, got [${found.join(', ')}]`);
}

/** @typedef {{ area: string, name: string, run: (m: any) => unknown }} Check */

/**
 * Runs every check; a check that throws or rejects is a failure named by its area and check.
 * @param {any} m @param {Check[]} checks
 */
export async function audit(m, checks) {
  /** @type {string[]} */ const failures = [];
  /** @type {Record<string, number>} */ const areas = {};
  for (const { area, name, run } of checks) {
    areas[area] = (areas[area] ?? 0) + 1;
    try {
      await run(m);
    } catch (error) {
      failures.push(`${area}: ${name}: ${String(/** @type {Error} */ (error)?.message ?? error).split('\n')[0]}`);
    }
  }
  return { ran: checks.length, areas, failures };
}

/** Values a host could be handed that are not JSON data: each must be refused, never thrown on. */
function hostile() {
  const state = { ran: false };
  const getter = judgeSite();
  Object.defineProperty(getter, 'pages', { enumerable: true, get() { state.ran = true; return []; } });
  const trap = () => { throw new Error('trap'); };
  const throwing = new Proxy({}, { get: trap, ownKeys: trap, getOwnPropertyDescriptor: trap, getPrototypeOf: trap,
    has: trap });
  const revocable = Proxy.revocable({}, {});
  revocable.revoke();
  const cyclic = judgeSite();
  /** @type {any} */ (cyclic.pages[0]).self = cyclic;
  const holed = judgeSite();
  holed.pages = [, ...holed.pages];
  const nested = edited((s) => { s.pages[1] = new Proxy(s.pages[1], { get: trap, getOwnPropertyDescriptor: trap }); });
  return { state, values: [getter, throwing, revocable.proxy, cyclic, holed, nested,
    edited((s) => { s.pages[0].title = undefined; }), null, undefined, 'site', 42, [], new Map(),
    Object.create(judgeSite())] };
}

/** @type {Check[]} */
export const SITE_CHECKS = [
  { area: 'site', name: 'a valid site and the starters\' sample read as a copy with no findings', run(m) {
    const value = judgeSite();
    const { site, findings } = m.readSite(value);
    assert.deepEqual(findings, []);
    assert.notEqual(site, value, 'readSite hands back a copy, never the value');
    assert.deepEqual(site, value);
    assert.deepEqual(m.validateSite(m.sample), []);
  } },
  { area: 'site', name: 'a baseUrl that is not exactly one HTTPS origin is refused', run(m) {
    for (const url of ['http://judge.example', `${BASE}/`, 'https://user@judge.example', `${BASE}/path`,
      `${BASE}?q`, `${BASE}#f`, 'https://judge.example:443', 'https://judge .example', 'https:/judge.example',
      'judge.example', '', 42, null]) refuses(m, (s) => { s.baseUrl = url; }, 'base-url');
  } },
  { area: 'site', name: 'duplicate page ids and paths, reserved and bad paths are refused', run(m) {
    refuses(m, (s) => { s.pages[1].id = 'zeta'; }, 'duplicate-page-id');
    refuses(m, (s) => { s.pages[1].path = '/Zeta'; }, 'duplicate-path');
    refuses(m, (s) => { s.pages[1].path = '/x/../about'; }, 'duplicate-path');
    refuses(m, (s) => { s.pages[1].path = '/sitemap.xml'; }, 'reserved-path');
    for (const path of ['about', '//evil.example', '/a/..//evil.example', '/a?b', '/a#b', '/a b', '/a\\b', '/a\nb'])
      refuses(m, (s) => { s.pages[1].path = path; }, 'page-path');
    refuses(m, (s) => { s.pages = []; }, 'pages');
    refuses(m, (s) => { s.pages[0].lastmod = '2026-02-30'; }, 'lastmod');
    refuses(m, (s) => { s.pages[0].draft = 'yes'; }, 'draft');
  } },
  { area: 'site', name: 'hostile values are refused without a throw, a getter run or a route', async run(m) {
    const { state, values } = hostile();
    for (const [i, value] of values.entries()) {
      let found;
      try { found = m.validateSite(value); } catch (error) { assert.fail(`value ${i} threw: ${error}`); }
      assert.ok(found.length > 0, `value ${i} was accepted`);
      assert.equal(m.readSite(value).site, null, `value ${i} was read`);
      assert.equal(m.routeSite(value, '/').status, 500, `value ${i} was routed`);
      assert.equal((await m.loadSitePath(value, '/')).status, 422, `value ${i} was served`);
      assert.throws(() => m.buildSitemap(value), Error, `value ${i} got a sitemap`);
    }
    assert.equal(state.ran, false, 'a getter on the site ran');
  } },
];

/** @type {Check[]} */
export const REDIRECT_CHECKS = [
  { area: 'redirects', name: 'loops, chains, escapes, bad statuses and shadows are refused', run(m) {
    const add = (/** @type {object[]} */ more) => (/** @type {any} */ s) => { s.redirects.push(...more); };
    refuses(m, add([{ from: '/a', to: '/b', status: 301 }, { from: '/b', to: '/a', status: 301 }]), 'redirect-loop');
    refuses(m, add([{ from: '/a', to: '/a', status: 302 }]), 'redirect-loop');
    refuses(m, add([{ from: '/a', to: '/old', status: 301 }]), 'redirect-chain');
    refuses(m, add([{ from: '/a', to: `${BASE}/old`, status: 301 }]), 'redirect-chain');
    for (const to of ['//evil.example', '/x/..//evil.example', '/\\evil.example', 'javascript:alert(1)',
      'ftp://evil.example', 'https:evil.example', '/a\r\nSet-Cookie: x=1', 'evil.example', '', 7])
      refuses(m, add([{ from: '/a', to, status: 301 }]), 'redirect-to');
    for (const status of [200, 303, 304, '301', null]) refuses(m, add([{ from: '/a', to: '/', status }]),
      'redirect-status');
    refuses(m, add([{ from: '/about', to: '/', status: 301 }]), 'redirect-shadows-page');
    refuses(m, add([{ from: '/x/../Zeta', to: '/', status: 301 }]), 'redirect-shadows-page');
    refuses(m, add([{ from: '/old', to: '/', status: 301 }]), 'duplicate-from');
    refuses(m, add([{ from: '/sitemap.xml', to: '/', status: 301 }]), 'reserved-path');
  } },
  { area: 'redirects', name: 'each redirect answers its exact status and a header-safe Location', async run(m) {
    /** @type {Record<string, [number, string]>} */
    const want = { '/old': [301, '/about'], '/tmp': [302, '/about?x=1#y'],
      '/away': [307, 'https://elsewhere.example/%C3%BC'], '/same': [308, `${BASE}/bare`] };
    for (const [from, [status, location]] of Object.entries(want)) {
      for (const path of [from, `${from}?q=1`, `${from}#f`]) {
        assert.deepEqual(m.routeSite(judgeSite(), path), { kind: 'redirect', status, location }, path);
        const served = await m.loadSitePath(judgeSite(), path);
        assert.deepEqual([served.status, served.headers, served.body], [status, { location }, ''], path);
        assert.match(served.headers.location, HEADER_SAFE);
      }
      // Under a mount a target on the site is written under it, an absolute one on the site too.
      const mounted = m.routeSite(judgeSite(), `/site${from}`, { mount: '/site' });
      const local = location.startsWith(BASE) ? location.slice(BASE.length) : location;
      assert.equal(mounted.location, local.startsWith('/') ? `/site${local}` : local, `mounted ${from}`);
    }
  } },
  { area: 'redirects', name: 'a local redirect never leaves the site and never hides a page', async run(m) {
    const site = edited((s) => { s.redirects.push({ from: '/up', to: '/a/../b/./c', status: 301 }); });
    assert.equal(m.routeSite(site, '/up').location, '/b/c');
    for (const { from } of site.redirects) {
      const { location } = m.routeSite(site, from);
      if (!location.startsWith('https://elsewhere.example/')) assert.equal(new URL(location, BASE).origin, BASE);
    }
    for (const page of judgeSite().pages.filter((p) => !p.draft)) {
      assert.equal(m.routeSite(judgeSite(), page.path).kind, 'page', page.path);
      assert.equal((await m.loadSitePath(judgeSite(), page.path)).status, 200, page.path);
    }
  } },
];
