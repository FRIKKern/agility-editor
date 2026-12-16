// The Next and Astro starters (starters/) build pages from the documented page shape: each asks a Barkpark query URL
// for PAGE_QUERY, which here a stand-in answers with groq-js over stored page documents, and draws the answer with
// the editor's renderer. Next's route module runs for real, with react and next/navigation stubbed to plain functions
// (no framework is installed here); the Astro route's .astro file needs Astro's compiler, so its frontmatter seam
// (starters/astro/src/lib/agility.mjs) runs and the file is read for that seam.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { createM1Page } from '../src/model/m1-page.js';
import { renderPageShape } from '../src/canvas/page-render.js';
import { PAGE_QUERY } from '../src/core/page-shape.js';
import { runQuery } from '../scripts/lib/dev-query.mjs';

const STUBS = {
  react: `export const Fragment = Symbol.for('react.fragment');
export const cache = (fn) => fn;
export const createElement = (type, props, ...children) => ({ type, props: props ?? {}, children });`,
  'next/navigation': `export function notFound() { throw Object.assign(new Error('NEXT_HTTP_ERROR_FALLBACK;404'),
  { digest: 'NEXT_HTTP_ERROR_FALLBACK;404' }); }`,
};
const HOOKS = `const stubs = ${JSON.stringify(STUBS)};
export async function resolve(specifier, context, next) {
  if (Object.hasOwn(stubs, specifier))
    return { url: 'data:text/javascript,' + encodeURIComponent(stubs[specifier]), shortCircuit: true };
  return next(specifier, context);
}`;
register(`data:text/javascript,${encodeURIComponent(HOOKS)}`);

const starter = (path) => new URL(`../starters/${path}`, import.meta.url);
const STAMP = '2026-12-01T10:00:00.000Z';
const ENV = { AGILITY_API_URL: 'https://barkpark.example', AGILITY_DATASET: 'site', AGILITY_PAGE_IDS: 'home,about' };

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
    try {
      const result = await runQuery(docs, query, { id }, url.searchParams.get('perspective') ?? undefined);
      return { ok: true, status: 200, json: async () => ({ query, result, ms: 1 }) };
    } catch (error) {
      return { ok: false, status: error.status ?? 500, json: async () => ({ error: { type: error.type } }) };
    }
  };
}

/** The page the renderer draws from PAGE_QUERY's answer itself, to compare both starters against. */
const direct = async (id, perspective) => renderPageShape(await runQuery(documents(), PAGE_QUERY, { id },
  perspective));

test('Next: the [id] route builds each page from PAGE_QUERY, 404s a missing one and refuses a broken one', async () => {
  const asked = [];
  Object.assign(process.env, ENV);
  globalThis.fetch = barkpark(documents(), asked);
  const route = await import(starter('next/app/[id]/page.js').href);
  assert.deepEqual([route.dynamicParams, route.revalidate], [true, 60]);
  assert.deepEqual(await route.generateStaticParams(), [{ id: 'home' }, { id: 'about' }]);

  for (const id of ['home', 'about']) {
    const params = Promise.resolve({ id });
    const want = await direct(id);
    const tree = await route.default({ params });
    assert.equal(tree.type, Symbol.for('react.fragment'));
    const [style, body] = tree.children;
    assert.deepEqual([style.type, style.props.dangerouslySetInnerHTML.__html], ['style', want.css]);
    assert.deepEqual([body.type, body.props.dangerouslySetInnerHTML.__html], ['div', want.html]);
    assert.deepEqual(await route.generateMetadata({ params }), { title: want.title });
  }
  assert.match(asked[0].href, /^https:\/\/barkpark\.example\/v2025-02-19\/data\/query\/site\?query=/);
  assert.equal(new URL(asked[0].href).searchParams.get('query'), PAGE_QUERY);
  assert.equal(new URL(asked[0].href).searchParams.get('perspective'), 'published');

  await assert.rejects(route.default({ params: Promise.resolve({ id: 'nowhere' }) }),
    (e) => e.digest === 'NEXT_HTTP_ERROR_FALLBACK;404');
  assert.deepEqual(await route.generateMetadata({ params: Promise.resolve({ id: 'nowhere' }) }), {});
  await assert.rejects(route.default({ params: Promise.resolve({ id: 'broken' }) }),
    { message: 'Agility page not drawn (422): sections.0.layout.frames: exactly one frame has ref: true, found 0.' });

  process.env.AGILITY_PERSPECTIVE = 'drafts';
  const preview = await route.default({ params: Promise.resolve({ id: 'home' }) });
  assert.match(preview.children[1].props.dangerouslySetInnerHTML.__html, /data-draft>[\s\S]*Welcome back/);
  assert.deepEqual(await route.generateMetadata({ params: Promise.resolve({ id: 'home' }) }),
    { title: 'Welcome back', robots: { index: false } });
  delete process.env.AGILITY_PERSPECTIVE;

  globalThis.fetch = async () => { throw new Error('offline'); };
  await assert.rejects(route.default({ params: Promise.resolve({ id: 'home' }) }),
    { message: 'Agility page not drawn (502): the top: Barkpark could not be reached.' });

  const layout = (await import(starter('next/app/layout.js').href)).default;
  assert.deepEqual(layout({ children: 'page' }), { type: 'html', props: { lang: 'en' }, children: [
    { type: 'body', props: {}, children: ['page'] }] });
});

test('Astro: the [id] route\'s seam builds the same pages as Next, and names a refusal', async () => {
  const { astroPage, staticPaths } = await import(starter('astro/src/lib/agility.mjs').href);
  const fetch = barkpark(documents());
  assert.deepEqual(staticPaths(ENV), [{ params: { id: 'home' } }, { params: { id: 'about' } }]);
  for (const id of ['home', 'about']) {
    const page = await astroPage(id, { env: ENV, fetch });
    const want = await direct(id);
    assert.deepEqual(page, want);
    assert.equal(page.status, 200);
  }
  const draft = await astroPage('home', { env: { ...ENV, AGILITY_PERSPECTIVE: 'drafts' }, fetch });
  assert.deepEqual(draft, await direct('home', 'drafts'));
  assert.equal(draft.draft, true);
  assert.deepEqual(await astroPage('nowhere', { env: ENV, fetch }), { status: 404, findings: [] });
  const broken = await astroPage('broken', { env: ENV, fetch });
  assert.deepEqual([broken.status, broken.message],
    [422, 'Agility page not drawn (422): sections.0.layout.frames: exactly one frame has ref: true, found 0.']);
  const unset = await astroPage('home', { env: {}, fetch });
  assert.deepEqual([unset.status, unset.findings.map((f) => f.path)], [500, ['apiUrl', 'dataset']]);

  // The route file wires that seam: 404 as a response, a refusal as an error, the drawn page as the whole document.
  const route = readFileSync(starter('astro/src/pages/[id].astro'), 'utf8');
  const [, frontmatter, template] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(route);
  assert.match(frontmatter, /import \{ astroPage, staticPaths \} from '\.\.\/lib\/agility\.mjs';/);
  assert.match(frontmatter, /export const getStaticPaths = \(\) => staticPaths\(\);/);
  assert.match(frontmatter, /if \(page\.status === 404\) return new Response\(null, \{ status: 404 \}\);/);
  assert.match(frontmatter, /if \(page\.status !== 200\) throw new Error\(page\.message\);/);
  assert.match(template, /<title>\{page\.title\}<\/title>/);
  assert.match(template, /<style is:inline set:html=\{page\.css\}><\/style>/);
  assert.match(template, /<Fragment set:html=\{page\.html\} \/>/);
  assert.equal((template.match(/set:html/g) ?? []).length, 2, 'only the renderer\'s own output is raw');
});

test('both starters pin their framework and read the renderer from this repo', () => {
  const next = JSON.parse(readFileSync(starter('next/package.json'), 'utf8'));
  const astro = JSON.parse(readFileSync(starter('astro/package.json'), 'utf8'));
  for (const pkg of [next, astro]) {
    assert.equal(pkg.type, 'module');
    for (const version of Object.values(pkg.dependencies)) assert.match(version, /^\d+\.\d+\.\d+$/);
  }
  assert.deepEqual(Object.keys(next.dependencies), ['next', 'react', 'react-dom']);
  assert.deepEqual(Object.keys(astro.dependencies), ['astro']);
  for (const lib of ['next/lib/agility.mjs', 'astro/src/lib/agility.mjs'])
    assert.match(readFileSync(starter(lib), 'utf8'), /from '(\.\.\/)+src\/canvas\/page-render\.js'/);
});
