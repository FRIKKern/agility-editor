import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildSitemap, resolveRedirect, validateSite } from './site.js';

const section = (id) => ({
  type: 'section', id, blocks: [{ type: 'heading', id: 'heading' }],
  layout: {
    mode: 'place',
    grid: { row: 'token:row.m', gap: 'token:gap.m' },
    frames: { wide: { cols: 4, ref: true, places: { heading: { area: [1, 1, 2, 5] } } } },
    relations: [],
  },
});

/** @returns {any} */
const valid = () => ({
  type: 'site', id: 'site', baseUrl: 'https://example.test',
  pages: [{ id: 'home', path: '/', title: 'Home' }],
  redirects: [],
});

const redirect = (from, to, status = 301) => ({ from, to, status });
const codesAndPaths = (site) => validateSite(site).map(({ code, path }) => [code, path]);

test('accepts minimal sites, HTTPS origins with ports and all three redirect statuses', () => {
  assert.deepEqual(validateSite(valid()), []);
  const site = {
    ...valid(), baseUrl: 'https://example.test:8443',
    redirects: [redirect('/home', '/'), redirect('/archive', '../', 302), redirect('/out', 'https://other.test/', 308)],
  };
  assert.deepEqual(validateSite(site), []);
});

test('checks the site shape and reports findings in a stable order', () => {
  for (const site of [null, [], new Date(), Object.create({ type: 'site' })]) {
    assert.deepEqual(codesAndPaths(site), [['site', '']]);
  }
  const site = { ...valid(), type: 'page', id: ' ', baseUrl: 'http://example.test', pages: [], redirects: null };
  assert.deepEqual(codesAndPaths(site), [
    ['site-type', 'type'], ['site-id', 'id'], ['base-url', 'baseUrl'], ['pages', 'pages'], ['redirects', 'redirects'],
  ]);
  assert.deepEqual(validateSite(site), validateSite(structuredClone(site)));
});

test('refuses base URLs that are missing, invalid or carry more than an HTTPS origin', () => {
  for (const baseUrl of [
    undefined, 'https://', 'example.test', 'http://example.test', 'https:///example.test',
    ' https://example.test', 'https://example.test/', 'https://example.test:bad', 'https://example.test/path',
    'https://example.test?', 'https://example.test#', 'https://name@example.test', 'https://example.test\n',
  ]) {
    assert.deepEqual(codesAndPaths({ ...valid(), baseUrl }), [['base-url', 'baseUrl']], String(baseUrl));
  }
});

test('checks page fields and refuses paths with queries, fragments, double slashes or whitespace', () => {
  for (const path of ['news', '/news?old', '/news#top', '//news', '/news//now', '/news now', '/news\n', '/a\\b']) {
    const site = valid();
    site.pages[0].path = path;
    assert.deepEqual(codesAndPaths(site), [['page-path', 'pages.0.path']], path);
  }
  const site = { ...valid(), pages: [null, { path: '/', noindex: 1, lastmod: '\u0000', sections: {} }] };
  assert.deepEqual(codesAndPaths(site), [
    ['page', 'pages.0'], ['page-id', 'pages.1.id'], ['page-title', 'pages.1.title'],
    ['noindex', 'pages.1.noindex'], ['lastmod', 'pages.1.lastmod'], ['sections', 'pages.1.sections'],
  ]);
});

test('refuses duplicate paths after normalization', () => {
  const pages = ['/', '/news', '/news', '/old/../news', '/news/'].map((path, i) => ({
    id: `page-${i}`, title: 'Page', path,
  }));
  assert.deepEqual(codesAndPaths({ ...valid(), pages }), [
    ['duplicate-path', 'pages.2.path'], ['duplicate-path', 'pages.3.path'],
  ]);
});

test('accepts header, footer and inline sections, and reports Seam 1 findings at their site paths', () => {
  const site = valid();
  const header = section('header');
  const footer = section('footer');
  const inline = section('inline');
  site.globalSections = { footer, header };
  site.pages[0].sections = [inline];
  assert.deepEqual(validateSite(site), []);

  inline.layout.grid.gap = '12px';
  header.layout.frames.wide.ref = false;
  footer.layout.frames.wide.places.heading.area[3] = 6;
  assert.deepEqual(codesAndPaths(site), [
    ['grid-token', 'pages.0.sections.0.layout.grid.gap'],
    ['ref', 'globalSections.header.layout.frames'],
    ['area-width', 'globalSections.footer.layout.frames.wide.places.heading.area'],
  ]);
});

test('returns findings for malformed section containers and sections', () => {
  assert.deepEqual(codesAndPaths({ ...valid(), globalSections: [] }), [['global-sections', 'globalSections']]);
  const site = { ...valid(), globalSections: { header: undefined, footer: { ...section('footer'), blocks: {} } } };
  assert.deepEqual(codesAndPaths(site), [['section', 'globalSections.header'], ['section', 'globalSections.footer']]);
});

test('refuses missing, malformed and duplicate redirect sources and unsupported status codes', () => {
  const redirects = [null, redirect('old', '/', 307), redirect('/old', '/'), redirect('/old?mode=archive', '/')];
  assert.deepEqual(codesAndPaths({ ...valid(), redirects }), [
    ['redirect', 'redirects.0'], ['redirect-from', 'redirects.1.from'], ['redirect-status', 'redirects.1.status'],
    ['duplicate-from', 'redirects.3.from'],
  ]);
});

test('refuses self-redirects by path even when the target adds a query or fragment', () => {
  for (const to of ['/old', '/old?param=1#part', 'https://example.test/old', './old']) {
    assert.deepEqual(codesAndPaths({ ...valid(), redirects: [redirect('/old', to)] }), [
      ['redirect-self', 'redirects.0.to'],
    ]);
  }
});

test('refuses multi-hop redirect chains across normalized, relative and same-origin targets', () => {
  const redirects = [
    redirect('/two', 'three'), redirect('/three', '/final'),
    redirect('/one', 'https://example.test/archive/../two?ref=old'),
  ];
  assert.deepEqual(codesAndPaths({ ...valid(), redirects }), [
    ['redirect-chain', 'redirects.0.to'], ['redirect-chain', 'redirects.2.to'],
  ]);
  redirects[2].to = 'https://other.test/two';
  assert.deepEqual(codesAndPaths({ ...valid(), redirects }), [['redirect-chain', 'redirects.0.to']]);
});

test('refuses cycles with two or more redirects', () => {
  const redirects = [redirect('/one', '/two'), redirect('/two', '/one')];
  assert.deepEqual(codesAndPaths({ ...valid(), redirects }), [
    ['redirect-chain', 'redirects.0.to'], ['redirect-chain', 'redirects.1.to'],
  ]);
  redirects[1].to = '/three';
  redirects.push(redirect('/three', '/one'));
  assert.deepEqual(codesAndPaths({ ...valid(), redirects }), [
    ['redirect-chain', 'redirects.0.to'], ['redirect-chain', 'redirects.1.to'], ['redirect-chain', 'redirects.2.to'],
  ]);
});

test('refuses unsafe or missing redirect destinations', () => {
  for (const to of [undefined, '', ' JaVaScRiPt:skip', 'data:text/plain,skip', 'vbscript:skip', '/ok\u0000',
    '/ok\u007f', '/ok\r\n', 'java\tscript:skip', 'https://']) {
    assert.deepEqual(codesAndPaths({ ...valid(), redirects: [redirect('/old', to)] }), [
      ['redirect-to', 'redirects.0.to'],
    ], String(to));
  }
});

test('looks up redirects by normalized request path and leaves the site and destination intact', () => {
  const target = redirect('/old', '/new?keep=1#start', 308);
  const site = { ...valid(), redirects: [target] };
  const before = structuredClone(site);
  Object.freeze(target);
  Object.freeze(site.redirects);
  Object.freeze(site);

  for (const path of ['/old', '/old?from=request', '/archive/../old?from=request#top']) {
    assert.deepEqual(resolveRedirect(site, path), { hit: true, to: target.to, status: 308 });
  }
  for (const path of ['/new', '/old/', '/OLD', 'old', '//other.test/old', '?next=/old']) {
    assert.deepEqual(resolveRedirect(site, path), { hit: false });
  }
  assert.deepEqual(site, before);
  assert.deepEqual(resolveRedirect(valid(), '/old'), { hit: false });
});

test('builds deterministic sitemap XML in normalized path order and escapes loc and lastmod', () => {
  const pages = [
    { id: 'archive', path: "/a&b'c", title: 'Archive', lastmod: `2026-12-08<&>"'` },
    { id: 'home', path: '/', title: 'Home' },
    { id: 'private', path: '/private', title: 'Private', noindex: true },
    { id: 'start', path: '/z/../A', title: 'Start', noindex: false, lastmod: '2026-12-08' },
  ];
  const site = { ...valid(), pages, redirects: [redirect('/old', '/')] };
  const before = structuredClone(site);
  const xml = [
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    '  <url><loc>https://example.test/</loc></url>',
    '  <url><loc>https://example.test/A</loc><lastmod>2026-12-08</lastmod></url>',
    '  <url><loc>https://example.test/a&amp;b&apos;c</loc>'
      + '<lastmod>2026-12-08&lt;&amp;&gt;&quot;&apos;</lastmod></url>',
    '</urlset>',
  ];
  assert.equal(buildSitemap(site), xml.join('\n'));
  assert.equal(buildSitemap({ ...site, pages: [...pages].reverse() }), xml.join('\n'));
  assert.deepEqual(site, before);
});

test('builds an empty urlset when all pages are excluded and throws with the first finding for invalid sites', () => {
  const site = valid();
  site.pages[0].noindex = true;
  assert.equal(buildSitemap(site), '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n</urlset>');

  site.baseUrl = 'http://example.test';
  site.redirects = [redirect('/old', '/old')];
  const [finding] = validateSite(site);
  assert.throws(() => buildSitemap(site), { name: 'Error', message: finding.message, cause: finding });
});
