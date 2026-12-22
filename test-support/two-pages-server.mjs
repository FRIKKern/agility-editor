// Two pages behind one address, for scripts/two-pages*.mjs: the Paper example, a small app on the SDK, Agility's own
// page over a Barkpark handle, and Agility's own page as it ships. The stand-in Barkpark keeps a published row and a
// draft row for each page, and can answer late, badly or never. Block ids are the same on both pages on purpose.
import { createServer } from 'node:http';
import { evaluate, parse } from 'groq-js';
import { paperHandler } from '../examples/paper-consumer/server.mjs';
import { startDevServer } from '../scripts/dev.mjs';
import { editorAssets } from '../scripts/lib/sdk-assets.mjs';
import { createM1Page } from '../src/model/m1-page.js';

/** What only one page holds. */
export const NAMES = { one: 'Harbour', two: 'Orchard' };
/** What is written there during a journey, so it is found too. */
export const WORDS = { one: /harbour|lighthouse|beacon/i, two: /orchard|pears|cider/i };
const copy = (/** @type {any} */ value) => structuredClone(value);

/** @param {'one' | 'two'} id */
export function pageOf(id) {
  const name = NAMES[id], section = /** @type {any} */ (createM1Page());
  section.blocks[0].heading = `${name} town`;
  section.blocks[1].text = `${name} words.`;
  Object.assign(section.blocks[2], { alt: `${name} picture`, caption: `${name} caption` });
  section.blocks[3].label = `${name} link`;
  return { section, fields: [{ name: name.toLowerCase(), title: `${name} line`, type: 'string' }],
    values: { [name.toLowerCase()]: `${name} value` } };
}

const HOST = `<!doctype html><html lang="en" data-skin="neutral"><head><meta charset="utf-8"><title>Host</title>
<!-- barkui --></head><body><p id="status" role="status"></p><main></main>
<script type="module" src="/host.js"></script></body></html>`;
// An app as docs/SDK.md describes it, that saves after each edit and again when something was written meanwhile.
const HOST_JS = `import { mountAgilityEditor } from '@agility/editor';
const status = document.querySelector('#status');
async function open(id) {
  const app = await mountAgilityEditor(document.querySelector('main'), { barkpark: { origin: location.origin,
    workspace: 'w', project: 'p', dataset: 'test', id, token: () => 'paper' } });
  window.app = app;
  const say = text => { if (window.app === app) status.textContent = text; };
  let saving = false;
  async function save() {
    if (saving || window.app !== app) return;
    saving = true;
    say('Saving');
    try { await app.save(); say(app.unsaved ? 'Unsaved' : 'Saved'); saving = false; if (app.dirty) save(); }
    catch (error) { saving = false; say('Not saved. ' + error.message); }
  }
  app.editor.addEventListener('bp-agility:ops', save);
  app.editor.addEventListener('bp-agility:unsaved', () => { if (!saving && app.unsaved) say('Unsaved'); });
  say('Ready');
}
addEventListener('beforeunload', event => { if (window.app?.unsaved) event.preventDefault(); });
window.go = async id => {
  window.app.destroy();
  window.app = null;
  status.textContent = '';
  history.pushState(null, '', '?page=' + id);
  await open(id);
};
await open(new URLSearchParams(location.search).get('page'));`;

/** @param {{ surface: string, state: 'published' | 'draft', numbers?: 'same' | 'different' }} options */
export async function startPages({ surface, state, numbers = 'same' }) {
  /** @type {Record<string, { published: any, draft: any }>} */ const rows = {};
  for (const id of /** @type {const} */ (['one', 'two'])) {
    const { section, fields, values } = pageOf(id);
    const doc = { _type: 'page', _updatedAt: '2026-12-01T08:00:00Z', title: 'Made up', sections: [section], fields,
      values }, rev = id === 'two' && numbers === 'different' ? '41' : '1';
    rows[id] = { published: { ...doc, _id: id, _rev: state === 'draft' ? '0' : rev },
      draft: state === 'draft' ? { ...copy(doc), _id: `drafts.${id}`, _rev: rev } : null };
  }
  /** @type {{ id: string, dry: boolean, at: number, body: string }[]} */ const saves = [];
  const control = { delay: 0, inflight: 0,
    /** Decides a save instead of Barkpark. @type {null | ((save: { dry: boolean }, store: () => Response) => any)} */
    fate: null };
  const json = (/** @type {any} */ body, status = 200) => Response.json(body, { status });

  /** @param {string} address @param {any} init @returns {Promise<Response>} */
  async function barkpark(address, init) {
    const url = new URL(address);
    if (init.method !== 'POST') {
      const params = { id: JSON.parse(url.searchParams.get('$id') ?? '""') }, row = rows[params.id];
      const doc = row?.draft ?? row?.published, tree = parse(url.searchParams.get('query') ?? '', { params });
      const dataset = doc ? [{ ...copy(doc), _id: params.id, _originalId: doc._id }] : [];
      return json({ result: await (await evaluate(tree, { dataset, params })).get() });
    }
    const body = JSON.parse(init.body), { patch } = body.mutations[0], id = patch.id.replace('drafts.', '');
    const dry = url.searchParams.get('dryRun') === 'true', row = rows[id];
    saves.push({ id, dry, at: Date.now(), body: init.body });
    const store = () => {
      if (patch.id === id && !url.pathname.includes('/v1/')) return json({ error: { code: 'wrong_route' } }, 400);
      const base = row.draft ?? (patch.id === id ? row.published : null);
      if (!base) return json({ error: { code: 'not_found' } }, 404);
      if (patch.ifRevisionID !== base._rev)
        return json({ error: { code: 'precondition_failed', details: { actual: base._rev } } }, 412);
      const next = { ...copy(base), _id: `drafts.${id}`, _rev: String(Number(base._rev) + 1) };
      for (const [key, value] of Object.entries(patch.set)) {
        const at = /^sections\[(\d+)\]$/.exec(key);
        if (at) next.sections[Number(at[1])] = value; else next[key] = value;
      }
      if (!dry) row.draft = next;
      return json({ results: [{ id: next._id, document: { _id: next._id, _rev: next._rev } }],
        ...(dry && { dryRun: true }) });
    };
    control.inflight += 1;
    try {
      if (control.delay) await new Promise((done) => setTimeout(done, control.delay));
      return await (control.fate ? control.fate({ dry }, store) : store());
    } finally { control.inflight -= 1; }
  }

  /** @type {Awaited<ReturnType<typeof startDevServer>> | undefined} */ let dev;
  /** What each page was when its server was last stopped. */ const kept = { one: pageOf('one'), two: pageOf('two') };
  let current = '';
  const devDraft = async () => (await fetch(new URL('/api/draft', dev?.url))).json();
  const put = async (/** @type {any} */ page) => {
    const { rev } = await devDraft();
    const res = await fetch(new URL('/api/draft', dev?.url), { method: 'PUT', body: JSON.stringify({ ...page, rev }),
      headers: { 'content-type': 'application/json' } });
    if (res.status !== 200) throw new Error(`the page to start from was refused: ${await res.text()}`);
  };
  /** Agility's own server, stopped and started again on the same address with another page.
   * @param {'one' | 'two'} id */
  async function restart(id) {
    let rev = '';
    if (dev) {
      const { section, fields, values, ...left } = await devDraft();
      rev = left.rev;
      kept[/** @type {'one'} */ (current)] = { section, fields, values };
      await dev.close();
    }
    dev = await startDevServer(0);
    current = id;
    await put(kept[id]);
    // Its revisions count from 1 each time, so two pages often stand at the same number.
    while (numbers === 'same' && Number((await devDraft()).rev) < Number(rev)) await put(kept[id]);
  }
  if (surface === 'own') await restart('one');
  if (surface === 'own+handle') dev = await startDevServer(0);

  const assets = editorAssets();
  const env = { BARKPARK_URL: 'https://example.org', BARKPARK_WORKSPACE: 'w', BARKPARK_PROJECT: 'p',
    BARKPARK_DATASET: 'test', BARKPARK_TOKEN: 'test-only' };
  const papers = Object.fromEntries(['one', 'two'].map((id) =>
    [id, paperHandler({ ...env, BARKPARK_PAGE_ID: id }, /** @type {any} */ (barkpark))]));

  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1'), { pathname } = url;
    const send = (/** @type {number} */ status, /** @type {any} */ body, type = 'application/json') => {
      res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' });
      res.end(body);
    };
    try {
      if (surface === 'paper') {
        const referer = new URL(req.headers.referer ?? 'http://x/');
        const from = url.searchParams.get('page') ?? referer.searchParams.get('page');
        if (pathname === '/') req.url = '/';
        return await papers[from ?? 'one'](req, res);
      }
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const body = chunks.length ? Buffer.concat(chunks).toString() : undefined;
      if (pathname.startsWith('/w/')) {
        const answer = await barkpark(url.href, { method: req.method, body });
        return send(answer.status, await answer.text());
      }
      if (surface === 'sdk') {
        if (pathname === '/') return send(200, assets.html(HOST), 'text/html; charset=utf-8');
        if (pathname === '/host.js') return send(200, HOST_JS, 'text/javascript; charset=utf-8');
        const asset = assets.read(pathname);
        return asset ? send(200, asset.body, asset.type) : send(404, '{}');
      }
      const write = req.method === 'PUT' && pathname === '/api/draft';
      if (write) {
        saves.push({ id: current, dry: false, at: Date.now(), body: body ?? '' });
        control.inflight += 1;
      }
      const pass = async () => {
        const answer = await fetch(new URL(req.url ?? '/', dev?.url), { method: req.method, body,
          headers: { 'content-type': 'application/json' } });
        return new Response(await answer.arrayBuffer(), answer);
      };
      try {
        if (write && control.delay) await new Promise((done) => setTimeout(done, control.delay));
        const answer = await (write && control.fate ? control.fate({ dry: false }, /** @type {any} */ (pass)) : pass());
        const type = answer.headers.get('content-type') ?? 'text/plain';
        if (surface !== 'own+handle' || pathname !== '/')
          return send(answer.status, Buffer.from(await answer.arrayBuffer()), type);
        // Nothing that ships gives this page a handle. A host could, so it is given one here.
        const handle = `<script type="module">import { barkparkDraft } from '/src/chrome/barkpark-draft.js';
          document.querySelector('bp-agility').draftStore = barkparkDraft({ origin: location.origin, workspace: 'w',
            project: 'p', dataset: 'test', id: new URLSearchParams(location.search).get('page'), token: () => 't' });
          </script>\n  <script type="module" src="/src/element/standalone.js">`;
        const boot = '<script type="module" src="/src/element/standalone.js">';
        send(200, (await answer.text()).replace(boot, handle), type);
      } finally { if (write) control.inflight -= 1; }
    } catch (error) {
      if (!res.headersSent) send(500, JSON.stringify({ error: String(error) }));
    }
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', () => done(undefined)));
  const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
  return { url: `http://127.0.0.1:${port}/`, rows, saves, control, restart,
    /** The page as it is stored now. @param {'one' | 'two'} id */
    async stored(id) {
      if (surface === 'own') return id === current ? devDraft() : kept[id];
      const { sections, ...doc } = rows[id].draft ?? rows[id].published;
      return { ...doc, section: sections[0] };
    },
    async close() {
      server.closeAllConnections();
      await new Promise((done) => server.close(done));
      await dev?.close();
    } };
}
