import assert from 'node:assert/strict';
import { test } from 'node:test';
import { composePage, pageGlobals, validateSite } from './site.js';

/** @returns {any} */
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

/** @param {any} [status] */
const redirect = (from, to, status = 301) => ({ from, to, status });
const codesAndPaths = (site) => validateSite(site).map(({ code, path }) => [code, path]);

test('accepts minimal sites, HTTPS origins with ports, no redirects and all four redirect statuses', () => {
  assert.deepEqual(validateSite(valid()), []);
  const { redirects: _, ...bare } = valid();
  assert.deepEqual(validateSite(bare), []);
  const site = {
    ...valid(), baseUrl: 'https://example.test:8443',
    redirects: [redirect('/home', '/'), redirect('/archive', '/', 302), redirect('/out', 'https://other.test/', 308),
      redirect('/later', 'http://other.test/a?b#c', 307)],
  };
  assert.deepEqual(validateSite(site), []);
});

test('checks the site shape and reports findings in a stable order', () => {
  for (const site of [null, [], new Date(), Object.create({ type: 'site' }), 'site']) {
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
    null, 'https://', 'example.test', 'http://example.test', 'https:///example.test',
    ' https://example.test', 'https://example.test/', 'https://example.test:bad', 'https://example.test/path',
    'https://example.test?', 'https://example.test#', 'https://name@example.test', 'https://example.test\n',
    'https://example.test:443',
  ]) {
    assert.deepEqual(codesAndPaths({ ...valid(), baseUrl }), [['base-url', 'baseUrl']], String(baseUrl));
  }
});

test('checks page fields and refuses paths with queries, fragments, double slashes or whitespace', () => {
  for (const path of ['news', '/news?old', '/news#top', '//news', '/news now', '/news\n', '/a\\b']) {
    const site = valid();
    site.pages[0].path = path;
    assert.deepEqual(codesAndPaths(site), [['page-path', 'pages.0.path']], path);
  }
  const site = { ...valid(), pages: [null, { path: '/', draft: 'no', noindex: 1, lastmod: '\u0000', sections: {} }] };
  assert.deepEqual(codesAndPaths(site), [
    ['page', 'pages.0'], ['page-id', 'pages.1.id'], ['page-title', 'pages.1.title'], ['draft', 'pages.1.draft'],
    ['noindex', 'pages.1.noindex'], ['lastmod', 'pages.1.lastmod'], ['sections', 'pages.1.sections'],
  ]);
});

test('takes lastmod as a real W3C date or instant only', () => {
  for (const lastmod of ['2026-12-16', '2024-02-29', '2026-12-16T09:30Z', '2026-12-16T09:30:00+01:00',
    '2026-12-16T09:30:00.123Z']) {
    assert.deepEqual(codesAndPaths({ ...valid(), pages: [{ ...valid().pages[0], lastmod }] }), [], lastmod);
  }
  for (const lastmod of ['', 'yesterday', '2026-02-30', '2025-02-29', '2026-13-01', '2026-12-16T24:00Z',
    '2026-12-16T09:30', '2026-12-16 09:30Z', '<2026-12-16>', 20261216]) {
    assert.deepEqual(codesAndPaths({ ...valid(), pages: [{ ...valid().pages[0], lastmod }] }),
      [['lastmod', 'pages.0.lastmod']], String(lastmod));
  }
});

test('refuses duplicate paths after normalization, duplicate page ids and the sitemap path', () => {
  const pages = ['/', '/news', '/news', '/old/../news', '/news/', '/sitemap.xml'].map((path, i) => ({
    id: i === 4 ? 'page-0' : `page-${i}`, title: 'Page', path,
  }));
  assert.deepEqual(codesAndPaths({ ...valid(), pages }), [
    ['duplicate-path', 'pages.2.path'], ['duplicate-path', 'pages.3.path'], ['duplicate-page-id', 'pages.4.id'],
    ['reserved-path', 'pages.5.path'],
  ]);
});

test('takes prototype names as plain paths and ids', () => {
  const pages = ['/__proto__', '/constructor', '/toString'].map((path, i) => ({ id: path.slice(1), title: 'P', path }));
  const site = { ...valid(), pages, redirects: [redirect('/hasOwnProperty', '/__proto__')] };
  assert.deepEqual(validateSite(site), []);
  const proto = JSON.parse('{"__proto__": {"type": "site"}}');
  assert.deepEqual(codesAndPaths({ ...valid(), globalSections: proto }), [['global-slot', 'globalSections.__proto__']]);
});

test('accepts header, footer and page sections, and reports Seam 1 findings at their site paths', () => {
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
  // Global sections are read first: the header, then the footer, whatever order the site stores them in.
  assert.deepEqual(codesAndPaths(site), [
    ['ref', 'globalSections.header.layout.frames'],
    ['area-width', 'globalSections.footer.layout.frames.wide.places.heading.area'],
    ['grid-token', 'pages.0.sections.0.layout.grid.gap'],
  ]);
});

test('returns findings for malformed section containers, slots and sections', () => {
  assert.deepEqual(codesAndPaths({ ...valid(), globalSections: [] }), [['global-sections', 'globalSections']]);
  const site = {
    ...valid(),
    globalSections: { header: null, footer: { ...section('footer'), blocks: {} }, sidebar: section('side') },
  };
  // A block list that is not one is its own finding (validateSection never throws), with the place it orphans.
  assert.deepEqual(codesAndPaths(site), [
    ['section', 'globalSections.header'], ['blocks', 'globalSections.footer.blocks'],
    ['place-orphan', 'globalSections.footer.layout.frames.wide.places.heading'],
    ['global-slot', 'globalSections.sidebar'],
  ]);
  const { id: _, ...noId } = section('x');
  assert.deepEqual(codesAndPaths({ ...valid(), globalSections: { header: noId } }),
    [['section-id', 'globalSections.header.id']]);
});

test('pages name the global sections they show; unknown, repeated or malformed names are refused', () => {
  const site = valid();
  site.globalSections = { header: section('header'), footer: section('footer') };
  site.pages.push({ id: 'bare', path: '/bare', title: 'Bare', globals: [] },
    { id: 'top', path: '/top', title: 'Top', globals: ['footer', 'header'] });
  assert.deepEqual(validateSite(site), []);
  assert.deepEqual(site.pages.map((page) => pageGlobals(site, page)), [['header', 'footer'], [], ['header', 'footer']]);

  site.pages[1].globals = ['sidebar', 'header', 'header', '__proto__'];
  site.pages[2].globals = 'header';
  assert.deepEqual(codesAndPaths(site), [
    ['global-ref', 'pages.1.globals.0'], ['global-ref', 'pages.1.globals.2'], ['global-ref', 'pages.1.globals.3'],
    ['globals', 'pages.2.globals'],
  ]);
  delete site.globalSections.footer;
  site.pages[1].globals = ['footer'];
  site.pages[2].globals = ['header'];
  assert.deepEqual(codesAndPaths(site), [['global-ref', 'pages.1.globals.0']]);
});

test('every section a page shows has its own id, its global sections counted', () => {
  const site = valid();
  site.globalSections = { header: section('top'), footer: section('bottom') };
  site.pages[0].sections = [section('body'), section('top'), section('body')];
  site.pages.push({ id: 'plain', path: '/plain', title: 'Plain', globals: ['footer'], sections: [section('top')] });
  assert.deepEqual(codesAndPaths(site), [
    ['section-id', 'pages.0.sections.1.id'], ['section-id', 'pages.0.sections.2.id'],
  ]);
});

test('composes a page as header, its own sections in order, then footer', () => {
  const site = valid();
  site.globalSections = { footer: section('footer'), header: section('header') };
  const page = { id: 'p', path: '/p', title: 'P', sections: [section('a'), section('b')] };
  const parts = (globals) => composePage(site, { ...page, globals }).map(({ slot, section: s }) => `${slot}:${s.id}`);
  assert.deepEqual(parts(undefined), ['header:header', 'main:a', 'main:b', 'footer:footer']);
  assert.deepEqual(parts(['footer']), ['main:a', 'main:b', 'footer:footer']);
  assert.deepEqual(parts([]), ['main:a', 'main:b']);
  assert.equal(composePage(site, page)[0].section, site.globalSections.header);
  assert.deepEqual(composePage(valid(), { id: 'e', path: '/e', title: 'E' }), []);
});


test('refuses a page path that resolves to another host', () => {
  const site = valid();
  site.pages.push({ id: 'away', path: '/a/..//other.test/page', title: 'Away' });
  assert.deepEqual(codesAndPaths(site), [['page-path', 'pages.1.path']]);
});

test('a header and footer a page shows both cannot share a section id', () => {
  const site = valid();
  site.globalSections = { header: section('chrome'), footer: section('chrome') };
  site.pages.push({ id: 'top', path: '/top', title: 'Top', globals: ['header'] },
    { id: 'both', path: '/both', title: 'Both', globals: ['footer', 'header'] });
  assert.deepEqual(codesAndPaths(site), [['section-id', 'pages.0.globals'], ['section-id', 'pages.2.globals']]);
  site.globalSections.footer.id = 'bottom';
  assert.deepEqual(validateSite(site), []);
});
