// The Next and Astro starters (starters/) serve a site (starters/site.mjs, docs/SITE.md): its paths, the header and
// footer every page shows, its redirects and /sitemap.xml. A page's own sections come from Barkpark with PAGE_QUERY,
// which here a stand-in answers with groq-js over stored page documents. Next's route handler runs for real (it needs
// nothing from Next but the Web Response); the Astro files need Astro's compiler, so their seam
// (starters/astro/src/lib/agility.mjs) and the sitemap endpoint run, and the .astro file is read for that seam.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createM1Page } from '../src/model/m1-page.js';
import { loadSitePath } from '../src/canvas/site-render.js';
import { PAGE_QUERY } from '../src/core/page-shape.js';
import { runQuery } from '../scripts/lib/dev-query.mjs';
import starterSite from '../starters/site.mjs';

const starter = (path) => new URL(`../starters/${path}`, import.meta.url);
const STAMP = '2026-12-01T10:00:00.000Z';
const ENV = { AGILITY_API_URL: 'https://barkpark.example', AGILITY_DATASET: 'site' };

/** Synthetic stored pages: home published with an edited draft over it, about published, broken published. */
function documents() {
  const doc = (id, sections, extra = {}) => ({ _id: id, _type: 'page', _rev: `rev-${id}`, _updatedAt: STAMP,
    sections, fields: [], ...extra });
  const edited = createM1Page();
  edited.blocks[0].heading = 'Welcome back';
  const about = createM1Page();
  about.id = 'about-top';
  about.blocks[0].heading = 'About us';
  const broken = createM1Page();
  broken.layout.frames.wide.ref = false;
  return [doc('home', [createM1Page()]), doc('drafts.home', [edited]), doc('about', [about]),
    doc('broken', [broken])];
}

/** A stand-in for Barkpark's query URL: GET /v<version>/data/query/<dataset>, answered as Barkpark answers. */
function barkpark(docs, asked = []) {
  return async (href, init) => {
    asked.push({ href, init });
    const url = new URL(href);
    const route = /^\/v\d{4}-\d{2}-\d{2}\/data\/query\/([a-z0-9_-]+)$/.exec(url.pathname);
    if (url.origin !== 'https://barkpark.example' || route?.[1] !== 'site')
      return { ok: false, status: 404, json: async () => ({}) };
    const query = url.searchParams.get('query');
    const id = JSON.parse(url.searchParams.get('$id'));
    const result = await runQuery(docs, query, { id }, url.searchParams.get('perspective') ?? undefined);
    return { ok: true, status: 200, json: async () => ({ query, result, ms: 1 }) };
  };
}

/** The example site with one more page, whose stored document breaks the page shape. */
const withBroken = () => ({ ...starterSite, pages: [...starterSite.pages,
  { id: 'broken', path: '/broken', title: 'Broken' }] });
/** The answer the helper itself gives, to compare both starters against. */
const direct = (path, env = ENV) => loadSitePath(starterSite, path, { config: {
  apiUrl: env.AGILITY_API_URL, dataset: env.AGILITY_DATASET, apiVersion: '2025-02-19',
  perspective: env.AGILITY_PERSPECTIVE ?? 'published' }, fetch: barkpark(documents()) });
const sections = (html) => [...html.matchAll(/<(header|main|footer) [^>]*>|<section data-section="([^"]+)"/g)]
  .map(([, tag, id]) => tag ?? id);

test('the example site holds: two Barkpark pages, a draft, a shared header and footer, two redirects', async () => {
  const { validateSite } = await import('../src/model/site.js');
  assert.deepEqual(validateSite(starterSite), []);
  assert.deepEqual(starterSite.pages.map(({ path, sections: own }) => [path, own === undefined]),
    [['/', true], ['/about', true], ['/launch', false]]);
});

test('Next: the [[...path]] route handler serves pages, redirects, the sitemap and 404s by site path', async () => {
  const asked = [];
  Object.assign(process.env, ENV);
  globalThis.fetch = barkpark(documents(), asked);
  const route = await import(starter('next/app/[[...path]]/route.js').href);
  assert.deepEqual([route.dynamicParams, route.revalidate], [true, 60]);
  assert.deepEqual(await route.generateStaticParams(), [{ path: [] }, { path: ['about'] }, { path: ['home'] },
    { path: ['about-us'] }]);
  // As Next calls the handler: the catch-all's segments decoded in `params` (none for `/`), not read from the URL.
  const get = (path) => {
    const segments = new URL(path, 'https://site.example').pathname.split('/').filter(Boolean).map(decodeURIComponent);
    return route.GET(new Request(`https://site.example${path}`),
      { params: Promise.resolve(segments.length ? { path: segments } : {}) });
  };

  const lib = await import(starter('next/lib/agility.mjs').href);
  for (const path of ['/', '/about']) {
    const response = await get(path);
    const want = await direct(path);
    assert.deepEqual([response.status, Object.fromEntries(response.headers)], [200, want.headers]);
    assert.equal(await response.text(), lib.siteDocument(want));
    assert.deepEqual(sections(want.body).slice(0, 2), ['header', 'site-header']);
    assert.deepEqual(sections(want.body).slice(-2), ['footer', 'site-footer']);
  }
  assert.match((await direct('/about')).body, /<main data-agility-page="about">[\s\S]*About us[\s\S]*<\/main>/);
  assert.match(asked[0].href, /^https:\/\/barkpark\.example\/v2025-02-19\/data\/query\/site\?query=/);
  assert.equal(new URL(asked[0].href).searchParams.get('query'), PAGE_QUERY);
  assert.equal(new URL(asked[0].href).searchParams.get('perspective'), 'published');

  const moved = await get('/home?from=mail');
  assert.deepEqual([moved.status, moved.headers.get('location'), await moved.text()], [301, '/', '']);
  const renamed = await get('/about-us');
  assert.deepEqual([renamed.status, renamed.headers.get('location')], [308, '/about']);
  const map = await get('/sitemap.xml');
  assert.deepEqual([map.status, map.headers.get('content-type')], [200, 'application/xml; charset=utf-8']);
  assert.equal(await map.text(), ['<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">', '  <url><loc>https://site.example/</loc></url>',
    '  <url><loc>https://site.example/about</loc><lastmod>2026-12-01</lastmod></url>', '</urlset>', ''].join('\n'));
  for (const path of ['/launch', '/nowhere', '/%2F%2Fother.test', '/__proto__']) {
    assert.equal((await get(path)).status, 404, path);
  }

  // The path comes from params alone, so a prerendered page never depends on the URL it was asked at.
  const about = await route.GET(new Request('https://site.example/elsewhere'),
    { params: Promise.resolve({ path: ['about'] }) });
  assert.equal(await about.text(), lib.siteDocument(await direct('/about')));

  // A mistyped perspective previews nothing: no draft page is listed or served.
  process.env.AGILITY_PERSPECTIVE = 'Published';
  assert.equal((await get('/launch')).status, 404);
  assert.deepEqual((await route.generateStaticParams()).map(({ path }) => path.join('/')),
    ['', 'about', 'home', 'about-us']);
  process.env.AGILITY_PERSPECTIVE = 'drafts';
  const preview = await get('/');
  assert.deepEqual([preview.status, preview.headers.get('x-robots-tag')], [200, 'noindex']);
  assert.match(await preview.text(), /<meta name="robots" content="noindex">[\s\S]*data-draft>[\s\S]*Welcome back/);
  const launch = await get('/launch');
  assert.deepEqual([launch.status, launch.headers.get('x-robots-tag')], [200, 'noindex']);
  assert.deepEqual((await route.generateStaticParams()).map(({ path }) => path.join('/')),
    ['', 'about', 'launch', 'home', 'about-us']);
  delete process.env.AGILITY_PERSPECTIVE;

  await assert.rejects(lib.nextResponse('/broken', { site: withBroken() }),
    { message: 'Agility page not drawn (422): sections.0.layout.frames: exactly one frame has ref: true, found 0.' });
  await assert.rejects(lib.nextResponse('/', { site: { ...starterSite, baseUrl: 'http://site.example' } }),
    { message: 'Agility site not drawn (422): baseUrl: baseUrl is an HTTPS origin without a trailing slash.' });
  globalThis.fetch = async () => { throw new Error('offline'); };
  await assert.rejects(get('/'), { message: 'Agility page not drawn (502): the top: Barkpark could not be reached.' });
});

test('Astro: the [...path] route\'s seam and the sitemap endpoint answer as Next does', async () => {
  const { astroAnswer, astroPath, astroResponse, staticPaths } = await import(starter('astro/src/lib/agility.mjs')
    .href);
  const fetch = barkpark(documents());
  assert.deepEqual(await staticPaths(ENV), [{ params: { path: undefined } }, { params: { path: 'about' } },
    { params: { path: 'home' } }, { params: { path: 'about-us' } }]);
  for (const path of ['/', '/about', '/home', '/about-us', '/sitemap.xml', '/launch', '/nowhere']) {
    assert.deepEqual(await astroAnswer(path, { env: ENV, fetch }), await direct(path), path);
  }
  const drafts = { ...ENV, AGILITY_PERSPECTIVE: 'drafts' };
  const preview = await astroAnswer('/', { env: drafts, fetch });
  assert.deepEqual(preview, await direct('/', drafts));
  assert.equal(preview.noindex, true);
  const moved = astroResponse(await astroAnswer('/home', { env: ENV, fetch }));
  assert.deepEqual([moved.status, moved.headers.get('location')], [301, '/']);
  const broken = await astroAnswer('/broken', { env: ENV, fetch, site: withBroken() });
  assert.deepEqual([broken.kind, broken.status, broken.body], ['refused', 422,
    'Agility page not drawn (422): sections.0.layout.frames: exactly one frame has ref: true, found 0.']);
  // The route asks by its rest param, never Astro.url.pathname: a directory-format build asks for `/about/`.
  assert.deepEqual([undefined, '', 'about', 'a/b', 42].map(astroPath), ['/', '/', '/about', '/a/b', '/']);
  assert.deepEqual((await staticPaths(ENV)).map(({ params }) => astroPath(params.path)),
    ['/', '/about', '/home', '/about-us']);
  assert.equal((await astroAnswer(astroPath('about'), { env: ENV, fetch })).kind, 'page');
  assert.equal((await astroAnswer('/about/', { env: ENV, fetch })).status, 404);
  assert.deepEqual(await staticPaths({ ...ENV, AGILITY_PERSPECTIVE: 'Published' }), await staticPaths(ENV));
  assert.equal((await astroAnswer('/launch', { env: { ...ENV, AGILITY_PERSPECTIVE: 'Published' }, fetch })).status,
    404);
  const unset = await astroAnswer('/', { env: {}, fetch });
  assert.deepEqual([unset.status, unset.findings.map((f) => f.path)], [500, ['apiUrl', 'dataset']]);

  Object.assign(process.env, ENV);
  globalThis.fetch = fetch;
  const { GET } = await import(starter('astro/src/pages/sitemap.xml.js').href);
  const map = await GET();
  assert.equal(await map.text(), (await direct('/sitemap.xml')).body);

  // The route file wires that seam: a refusal as an error, any other answer but a page as its Response, the drawn
  // page as the whole document.
  const file = readFileSync(starter('astro/src/pages/[...path].astro'), 'utf8');
  const [, frontmatter, template] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(file);
  assert.match(frontmatter,
    /import \{ astroAnswer, astroPath, astroResponse, staticPaths \} from '\.\.\/lib\/agility\.mjs';/);
  assert.match(frontmatter, /export const getStaticPaths = \(\) => staticPaths\(\);/);
  assert.match(frontmatter, /const answer = await astroAnswer\(astroPath\(Astro\.params\.path\)\);/);
  assert.doesNotMatch(file, /Astro\.url/);
  assert.match(frontmatter, /if \(answer\.kind === 'refused'\) throw new Error\(answer\.body\);/);
  assert.match(frontmatter, /if \(answer\.kind !== 'page'\) return astroResponse\(answer\);/);
  assert.match(frontmatter, /if \(answer\.noindex\) Astro\.response\.headers\.set\('x-robots-tag', 'noindex'\);/);
  assert.match(template, /\{answer\.noindex && <meta name="robots" content="noindex" \/>\}/);
  assert.match(template, /<title>\{answer\.title\}<\/title>/);
  assert.match(template, /<style is:inline set:html=\{answer\.css\}><\/style>/);
  assert.match(template, /<Fragment set:html=\{answer\.body\} \/>/);
  assert.equal((template.match(/set:html/g) ?? []).length, 2, 'only the renderer\'s own output is raw');
});

test('both starters pin their framework and read the site helper from this repo', () => {
  const next = JSON.parse(readFileSync(starter('next/package.json'), 'utf8'));
  const astro = JSON.parse(readFileSync(starter('astro/package.json'), 'utf8'));
  for (const pkg of [next, astro]) {
    assert.equal(pkg.type, 'module');
    for (const version of Object.values(pkg.dependencies)) assert.match(version, /^\d+\.\d+\.\d+$/);
  }
  assert.deepEqual(next.dependencies, { next: '15.5.28', react: '19.0.0', 'react-dom': '19.0.0' });
  assert.deepEqual(astro.dependencies, { astro: '7.2.8' });
  for (const lib of ['next/lib/agility.mjs', 'astro/src/lib/agility.mjs']) {
    const text = readFileSync(starter(lib), 'utf8');
    assert.match(text, /from '(\.\.\/)+src\/canvas\/site-render\.js'/);
    assert.match(text, /from '(\.\.\/)+site\.mjs'/);
  }
});
