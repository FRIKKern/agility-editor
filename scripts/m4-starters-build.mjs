// M4.3: build Next and Astro against synthetic pages on loopback. Check headers, footers, card contrast,
// redirects, drafts, sitemap and refused builds (404/502). No browser or live Barkpark.
//   npm --prefix starters/next ci && npm --prefix starters/astro ci && node scripts/m4-starters-build.mjs
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createM1Page } from '../src/model/m1-page.js';
import { checkStarterCards } from './lib/starter-cards.mjs';
import { QUERY_PATH, queryRoute } from './lib/dev-query.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const STAMP = '2026-12-01T10:00:00.000Z';
const DATASET = 'starter';
const SITE_ID = 'starter-site';
/** Each starter: its folder, its framework's command and the folders a build writes. */
const STARTERS = {
  next: { dir: join(ROOT, 'starters/next'), bin: 'next', outs: ['.next'] },
  astro: { dir: join(ROOT, 'starters/astro'), bin: 'astro', outs: ['dist', '.astro'] },
};

/** A Seam 1 section with its own id and first heading. @param {string} id @param {string} heading */
function section(id, heading) {
  const out = createM1Page();
  out.id = id;
  out.blocks[0].heading = heading;
  out.blocks[1] = id === 'site-footer'
    ? { id: 'p1', type: 'callout', tone: 'metric', title: '42', text: 'Seats left' }
    : { id: 'p1', type: 'callout', title: 'Note', text: 'Doors open at noon.' };
  return out;
}

/** The site (three pages read by PAGE_QUERY, a draft page with its own sections, two redirects) and its pages. */
const page = (id, heading) => ({ _id: id, _type: 'page', _rev: `rev-${id}`, _updatedAt: STAMP,
  sections: [section(`${id}-body`, heading)], fields: [] });
const DOCUMENTS = [
  { _id: SITE_ID, _type: 'site', _rev: 'rev-site', _updatedAt: STAMP, baseUrl: 'https://starter.example',
    globalSections: { header: section('site-header', 'Stand-in header'),
      footer: section('site-footer', 'Stand-in footer') },
    pages: [
      { _key: 'p1', _type: 'sitePage', id: 'home', path: '/', title: 'Home' },
      { _key: 'p2', _type: 'sitePage', id: 'about', path: '/about', title: 'About', lastmod: '2026-12-02' },
      { _key: 'p3', _type: 'sitePage', id: 'launch', path: '/launch', title: 'Launch', draft: true,
        sections: [section('launch-body', 'Launching soon')] },
      { _key: 'p4', _type: 'sitePage', id: 'gap', path: '/a%20b', title: 'Gap' },
    ],
    redirects: [{ _key: 'r1', from: '/home', to: '/', status: 301 },
      { _key: 'r2', from: '/about-us', to: '/about', status: 308 }] },
  page('home', 'Welcome home'), page('about', 'About the starter'), page('gap', 'Mind it'),
];

/** The stand-in Barkpark: GET /v<version>/data/query/<DATASET> answered with groq-js over DOCUMENTS, as the dev
 * server answers it, else 404. `down` makes every query a 502. Each query is kept as `<$id>@<perspective>`. */
async function standIn() {
  const state = { down: false, asked: /** @type {string[]} */ ([]) };
  const route = queryRoute(() => DOCUMENTS);
  const server = createServer((request, response) => {
    /** @param {number} status @param {unknown} body */
    const json = (status, body) => {
      response.writeHead(status, { 'content-type': 'application/json' });
      response.end(JSON.stringify(body));
    };
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    if (request.method !== 'GET' || QUERY_PATH.exec(url.pathname)?.[1] !== DATASET) return json(404, {});
    state.asked.push(`${url.searchParams.get('$id')}@${url.searchParams.get('perspective')}`);
    if (state.down) return json(502, { error: 'the stand-in is down' });
    route(url.searchParams, undefined, json).catch((error) => json(500, { error: String(error) }));
  });
  await new Promise((done, fail) => server.once('error', fail).listen(0, '127.0.0.1', () => done(undefined)));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  const close = () => new Promise((done) => { server.closeAllConnections(); server.close(() => done(undefined)); });
  return { url: `http://127.0.0.1:${port}`, state, close };
}

/** The build's environment: this process's less any AGILITY_ setting, the given settings, no telemetry. */
function buildEnv(settings) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('AGILITY_')));
  return { ...env, NEXT_TELEMETRY_DISABLED: '1', ASTRO_TELEMETRY_DISABLED: '1', ...settings };
}

/** One framework build, its output cleared first: exit code, output, seconds. @param {'next' | 'astro'} name */
async function build(name, env) {
  const { dir, bin, outs } = STARTERS[name];
  const cli = join(dir, 'node_modules/.bin', bin);
  if (!existsSync(cli)) throw new Error(`${cli} is missing: run npm --prefix starters/${name} ci first`);
  for (const out of outs) rmSync(join(dir, out), { recursive: true, force: true });
  const started = performance.now();
  const child = spawn(process.execPath, [cli, 'build'], { cwd: dir, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  child.stdout.on('data', (chunk) => { output += chunk; });
  child.stderr.on('data', (chunk) => { output += chunk; });
  const timer = setTimeout(() => child.kill('SIGKILL'), 5 * 60_000);
  const code = await new Promise((done) => {
    child.once('error', (error) => { output += String(error); done(-1); });
    child.once('close', (exit) => done(exit ?? -1));
  });
  clearTimeout(timer);
  return { code, output, seconds: (performance.now() - started) / 1000 };
}

/** A file a build wrote, as text; '' when it is not there. @param {string} dir @param {string} path */
const written = (dir, path) => existsSync(join(dir, path)) ? readFileSync(join(dir, path), 'utf8') : '';
const NEXT_APP = join(STARTERS.next.dir, '.next/server/app');
const DIST = join(STARTERS.astro.dir, 'dist');
const PAGES = [['home', 'Home', 'Welcome home'], ['about', 'About', 'About the starter']];
const NOINDEX = /<meta name="robots" content="noindex"\s*\/?>/;

/** A drawn page: its title, then the shared header, its own section in main and the shared footer, in order. */
function assertPage(html, id, title, heading, where) {
  checkStarterCards(html, where);
  assert.ok(html.includes(`<title>${title}</title>`), `${where}: no <title>${title}</title>`);
  const order = [`<header data-agility-page="${id}" data-agility-part="header">`, 'Stand-in header', '</header>',
    `<main data-agility-page="${id}"`, '<section data-section=', heading, '</main>',
    `<footer data-agility-page="${id}" data-agility-part="footer">`, 'Stand-in footer', '</footer>'];
  let at = 0;
  for (const part of order) {
    const found = html.indexOf(part, at);
    assert.ok(found >= 0, `${where}: ${JSON.stringify(part)} missing or out of order`);
    at = found + part.length;
  }
}

/** Next's prerendered answer for a path's file name: status, headers and body. */
function nextPrerendered(name) {
  const meta = written(NEXT_APP, `${name}.meta`);
  assert.ok(meta, `next build prerendered no ${name}.meta`);
  return { ...JSON.parse(meta), body: written(NEXT_APP, `${name}.body`) };
}

const barkpark = await standIn();
const settings = { AGILITY_API_URL: barkpark.url, AGILITY_DATASET: DATASET, AGILITY_SITE_ID: SITE_ID };
const published = buildEnv({ ...settings, AGILITY_PERSPECTIVE: 'published' });
const results = [];
const passed = (what, seconds) => { results.push(seconds); console.log(`ok  ${what}  ${seconds.toFixed(1)} s`); };

/** One build that must pass, having asked the stand-in for the site, then its checks. */
async function built(what, name, env, perspective, check) {
  barkpark.state.asked.length = 0;
  const run = await build(name, env);
  assert.equal(run.code, 0, `${what} failed (exit ${run.code}):\n${run.output.slice(-4000)}`);
  assert.ok(barkpark.state.asked.includes(`"${SITE_ID}"@${perspective}`), `${what}: never asked the stand-in`);
  check();
  passed(what, run.seconds);
}

try {
  await built('next build: / and /about between header and footer, 301 and 308 kept', 'next', published,
    'published', () => {
      for (const [id, title, heading] of PAGES) {
        const got = nextPrerendered(id === 'home' ? 'index' : id);
        assert.equal(got.status, 200, `next ${id}: status`);
        assert.match(got.headers['content-type'], /^text\/html/, `next ${id}: content-type`);
        assertPage(got.body, id, title, heading, `next ${id}`);
        assert.doesNotMatch(got.body, NOINDEX, `next ${id}: a published page is indexed`);
      }
      for (const [file, status, location] of [['home', 301, '/'], ['about-us', 308, '/about']]) {
        const moved = nextPrerendered(file);
        assert.deepEqual([moved.status, moved.headers.location], [status, location], `next /${file}`);
      }
      assert.equal(written(NEXT_APP, 'launch.meta'), '', 'next: a draft is not built');
    });

  await built('astro build: /, /about, /a%20b, the sitemap, the redirects', 'astro', published,
    'published', () => {
      for (const [id, title, heading] of PAGES) {
        const html = written(DIST, id === 'home' ? 'index.html' : `${id}/index.html`);
        assertPage(html, id, title, heading, `astro ${id}`);
        assert.doesNotMatch(html, NOINDEX, `astro ${id}: a published page is indexed`);
      }
      assertPage(written(DIST, 'a b/index.html'), 'gap', 'Gap', 'Mind it', 'astro /a%20b');
      const locs = [...written(DIST, 'sitemap.xml').matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1]);
      assert.deepEqual(locs, ['', 'a%20b', 'about'].map((path) => `https://starter.example/${path}`), 'astro sitemap');
      // A static build cannot send a status: Astro writes each redirect as a page that refreshes to its target.
      for (const [from, to] of [['home', '/'], ['about-us', '/about']])
        assert.ok(written(DIST, `${from}/index.html`).includes(`content="0;url=${to}"`), `astro /${from} to ${to}`);
      assert.equal(written(DIST, 'launch/index.html'), '', 'astro: a draft is not built');
    });

  await built('astro build, drafts preview: /launch drawn and noindex, empty sitemap', 'astro',
    buildEnv({ ...settings, AGILITY_PERSPECTIVE: 'drafts' }), 'drafts', () => {
      const launch = written(DIST, 'launch/index.html');
      assertPage(launch, 'launch', 'Launch', 'Launching soon', 'astro drafts launch');
      assert.match(launch, /<main data-agility-page="launch" data-draft>/, 'astro drafts launch: marked a draft');
      for (const file of ['launch/index.html', 'index.html', 'about/index.html'])
        assert.match(written(DIST, file), NOINDEX, `astro drafts ${file}: noindex`);
      assert.doesNotMatch(written(DIST, 'sitemap.xml'), /<url>/, 'astro drafts: the sitemap offers no page');
    });

  // A refused build must fail without writing the sample site.
  const refusals = [[404, false, buildEnv({ ...settings, AGILITY_SITE_ID: 'no-such-site' })], [502, true, published]];
  for (const name of /** @type {const} */ (['next', 'astro'])) for (const [status, down, env] of refusals) {
    const what = `${name} build refused: Barkpark answers ${status}, the build fails`;
    barkpark.state.down = down;
    barkpark.state.asked.length = 0;
    try {
      const run = await build(name, env);
      assert.notEqual(run.code, 0, `${what}: it passed`);
      const refused = run.output.includes(`Agility site not drawn (${status})`);
      assert.ok(refused, `${what}: no refusal\n${run.output.slice(-4000)}`);
      assert.ok(barkpark.state.asked.length > 0, `${what}: never asked the stand-in`);
      const drawn = name === 'next' ? written(NEXT_APP, 'index.body') : written(DIST, 'index.html');
      assert.equal(drawn, '', `${what}: a refused build wrote a page`);
      passed(what, run.seconds);
    } finally {
      barkpark.state.down = false;
    }
  }
  const total = results.reduce((sum, seconds) => sum + seconds, 0);
  console.log(`${results.length} starter builds checked in ${total.toFixed(1)} s`);
} catch (error) {
  console.error(`FAIL  ${error?.message ?? error}`);
  process.exitCode = 1;
} finally {
  await barkpark.close();
}
