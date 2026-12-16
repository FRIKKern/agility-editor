// M4's site type, live on the dev server: the editor's draft is the home page between the site's header and footer,
// /sitemap.xml lists the published pages, /site/... answers redirects, and PUT /api/site takes only a valid site.
// HTTP only, no browser.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DRAFT_PAGE, startSite } from '../scripts/lib/dev-site.mjs';
import { devTestServer } from '../test-support/dev-test-server.mjs';

const { request, draft, put } = devTestServer();
const manual = (path, init) => request(path, { redirect: 'manual', ...init });
const putSite = (body, headers = {}) => request('/api/site', {
  method: 'PUT', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body),
});
const between = (html, open, close) => html.slice(html.indexOf(open), html.indexOf(close) + close.length);

test('the home page is the editor draft between the site header and footer, in landmarks', async () => {
  const res = await request('/site/');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type') ?? '', /^text\/html/);
  assert.equal(res.headers.get('content-security-policy'), "script-src 'none'");
  assert.equal(res.headers.get('x-robots-tag'), null);
  const html = await res.text();
  assert.match(html, /<title>Welcome<\/title>/);
  const header = between(html, '<header data-live data-site-part="header">', '</header>');
  const main = between(html, '<main data-live data-site-part="main">', '</main>');
  const footer = between(html, '<footer data-live data-site-part="footer">', '</footer>');
  assert.match(header, /data-section="site-header"[^>]*data-part="0"/);
  assert.match(header, />Example site</);
  assert.match(main, /data-section="s1"[^>]*data-part="1"/);
  assert.match(main, /<h1 data-block="h1" [^\n]*>Welcome<\/h1>/);
  assert.match(footer, /data-section="site-footer"[^>]*data-part="2"/);
  assert.ok(html.indexOf('</header>') < html.indexOf('<main') && html.indexOf('</main>') < html.indexOf('<footer'));
  // Each part's grid rules reach only that part.
  assert.match(html, /\[data-part="1"\]\.canvas\{--agility-cols:24\}/);
  assert.match(html, /\[data-part="0"\]\.canvas\{--agility-cols:12\}/);
  assert.doesNotMatch(html, /(^|\n)\.canvas > :nth-child/);
  assert.equal((await request('/site')).status, 200);
});

test('an edit to the draft shows on the site page and its frame can be forced, as on /live', async () => {
  const { section, rev } = await draft();
  const heading = section.blocks.find((block) => block.id === 'h1');
  heading.heading = 'Edited <on> the site';
  assert.equal((await put({ section, rev })).status, 200);
  const html = await (await request('/site/?frame=compact')).text();
  assert.match(html, />Edited &lt;on&gt; the site<\/h1>/);
  assert.doesNotMatch(html, /@container page/);
  assert.match(await (await request('/site/')).text(), /@container page \(width >= 48em\)/);
});

test('/sitemap.xml lists published pages at the site origin, never the draft page', async () => {
  for (const path of ['/sitemap.xml', '/site/sitemap.xml']) {
    const res = await request(path);
    assert.equal(res.status, 200, path);
    assert.equal(res.headers.get('content-type'), 'application/xml; charset=utf-8');
    assert.equal(await res.text(), ['<?xml version="1.0" encoding="UTF-8"?>',
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
      '  <url><loc>https://site.example/</loc></url>', '</urlset>', ''].join('\n'));
  }
});

test('a draft page previews on the dev server, marked noindex', async () => {
  const res = await request('/site/coming-soon');
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('x-robots-tag'), 'noindex');
  assert.match(await res.text(), /<h1 data-block="soon-title" [^\n]*>Coming soon<\/h1>/);
});

test('redirects answer under /site; HEAD too; unknown and malformed paths are 404', async () => {
  for (const method of ['GET', 'HEAD']) {
    const res = await manual('/site/home?utm=x', { method });
    assert.equal(res.status, 301, method);
    assert.equal(res.headers.get('location'), '/site/');
  }
  for (const path of ['/site/nope', '/site/home/', '/site/HOME', '/site/%5C', '/site/__proto__', '/sitex']) {
    assert.equal((await manual(path)).status, 404, path);
  }
  assert.equal((await manual('/site/home', { method: 'POST', body: '{}' })).status, 404);
});

test('PUT /api/site takes a valid site; the draft page keeps the draft', async () => {
  const before = await (await request('/api/site')).json();
  assert.deepEqual(before.findings, []);
  const site = startSite();
  site.pages.push({ id: 'news', path: '/news', title: 'News', lastmod: '2026-12-16', globals: ['header'] });
  site.redirects.push({ from: '/old-news', to: '/news', status: 308 },
    { from: '/out', to: 'https://other.example/', status: 302 });
  site.pages[0].sections = [];
  const res = await putSite({ site, rev: before.rev });
  assert.equal(res.status, 200);
  const saved = await res.json();
  assert.equal(saved.rev, String(Number(before.rev) + 1));

  const map = await (await request('/sitemap.xml')).text();
  assert.match(map, /<url><loc>https:\/\/site\.example\/news<\/loc><lastmod>2026-12-16<\/lastmod><\/url>/);
  const news = await manual('/site/old-news');
  assert.deepEqual([news.status, news.headers.get('location')], [308, '/site/news']);
  const out = await manual('/site/out');
  assert.deepEqual([out.status, out.headers.get('location')], [302, 'https://other.example/']);
  const page = await (await request('/site/news')).text();
  assert.match(page, /data-site-part="header"/);
  assert.doesNotMatch(page, /data-site-part="footer"/);
  // The draft page's stored sections are ignored: it always shows the draft.
  assert.match(await (await request('/site/')).text(), /data-section="s1"/);
  assert.deepEqual((await (await request('/api/site')).json()).site.pages.find(({ id }) => id === DRAFT_PAGE).sections,
    []);
});

test('PUT /api/site refuses loops, clashes, stale revs, bad JSON and other origins, and keeps the site', async () => {
  const { site, rev } = await (await request('/api/site')).json();
  const loop = structuredClone(site);
  loop.redirects = [{ from: '/a', to: '/b', status: 301 }, { from: '/b', to: '/a', status: 301 }];
  let res = await putSite({ site: loop, rev });
  assert.equal(res.status, 422);
  assert.deepEqual((await res.json()).findings.map(({ code, path }) => [code, path]),
    [['redirect-loop', 'redirects.0.to'], ['redirect-loop', 'redirects.1.to']]);

  // The draft's section is on the draft page, so a global section with its id clashes.
  const clash = structuredClone(site);
  clash.globalSections.header.id = 's1';
  res = await putSite({ site: clash, rev });
  assert.equal(res.status, 422);
  assert.deepEqual((await res.json()).findings.map(({ code, path }) => [code, path]),
    [['section-id', 'pages.0.sections.0.id']]);

  for (const body of [{ rev }, { site: null, rev }, { site: [], rev }]) {
    res = await putSite(body);
    assert.equal(res.status, 422);
    assert.deepEqual((await res.json()).findings, [{ code: 'site', path: '', message: 'a site is a plain object' }]);
  }
  assert.equal((await putSite({ site, rev: '0' })).status, 409);
  res = await request('/api/site', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: '{' });
  assert.equal(res.status, 400);
  res = await putSite({ site, rev }, { origin: 'https://evil.example' });
  assert.equal(res.status, 403);
  assert.deepEqual(await (await request('/api/site')).json(), { site, rev, findings: [] });
});

test('a draft edit that breaks the site is refused on its pages and sitemap, with the findings', async () => {
  const { section, rev } = await draft();
  try {
    assert.equal((await put({ section: { ...section, id: 'site-footer' }, rev })).status, 200);
    for (const path of ['/site/', '/sitemap.xml']) {
      const res = await request(path);
      assert.equal(res.status, 500, path);
      const body = await res.json();
      assert.equal(body.error, 'The site has problems.');
      assert.deepEqual(body.findings.map(({ code }) => code), ['section-id']);
    }
    assert.deepEqual((await (await request('/api/site')).json()).findings.map(({ code }) => code), ['section-id']);
  } finally {
    const now = await draft();
    assert.equal((await put({ section, rev: now.rev })).status, 200);
  }
  assert.equal((await request('/site/')).status, 200);
});
