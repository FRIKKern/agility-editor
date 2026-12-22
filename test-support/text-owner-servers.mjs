// Two servers for the text-owner cases: Agility's own page over its dev server, and the Paper app over a fake Barkpark.
// Both stand behind the same front, which decides how a save is answered: at once, late, with an error, never, or
// with a connection that breaks before or after the page was stored. The page under test
// can't tell them from real ones.
import assert from 'node:assert/strict';
import { createServer, request as forward } from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';
import { paperHandler } from '../examples/paper-consumer/server.mjs';
import { startDevServer } from '../scripts/dev.mjs';
import { service } from './field-flow-service.mjs';

const ENV = { BARKPARK_URL: 'https://example.org', BARKPARK_WORKSPACE: 'w', BARKPARK_PROJECT: 'p',
  BARKPARK_DATASET: 'test', BARKPARK_PAGE_ID: 'story', BARKPARK_TOKEN: 'test-only' };
/** `after`: ms until the answer. `how`: '' stores the page; a number refuses it with that status; 'lost' breaks the
 * connection before the page is stored, 'stored' after it; 'never' neither stores nor answers.
 * `change` gives the answer other content than what was sent.
 * @typedef {{ after?: number, how?: '' | number | 'lost' | 'stored' | 'never', body?: object,
 *   change?: (answer: any) => void }} Answer */
/** @typedef {{ section: any, fields: any[], values?: any }} Content */

const listen = (/** @type {import('node:http').Server} */ server) => new Promise((done) =>
  server.listen(0, '127.0.0.1', () => done(/** @type {any} */ (server.address()).port)));

/** The words a save carries. @param {any} body */
const textsOf = (body) => (body.section ?? body.mutations[0].patch.set.sections[0]).blocks
  .map((/** @type {any} */ each) => each.heading ?? each.text ?? '');

/** @param {() => string} behind the address of the server behind it @param {Content} content the page it starts with
 * @param {(body: any) => void} blind makes a save forget which version it builds on */
async function front(behind, content, blind) {
  /** @type {Answer} */ let saves = {}, loads = {};
  const isSave = (/** @type {any} */ req) => (req.method === 'PUT' && req.url === '/api/draft')
    || (req.method === 'POST' && /\/mutate\//.test(req.url));
  const isLoad = (/** @type {any} */ req) => (req.method === 'GET' && (req.url === '/api/draft'
    || /\/query\//.test(req.url))) || req.url === '/api/reset';
  let seen = 0, underway = 0;
  /** @type {{ t: number, texts: string[] }[]} */ const answered = [];
  /** @type {[string, string, string][]} */ let breaks = [];
  let blinded = false;
  const server = createServer(async (req, res) => {
    const save = isSave(req), { after = 0, how = '', body: refusal, change } = save ? saves : isLoad(req) ? loads : {};
    if (save) {
      seen++;
      underway++;
      res.on('close', () => { underway--; });
    }
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    if (how === 'never') return;
    const late = sleep(after);
    if (how === 'lost') { await late; return void req.socket.destroy(); }
    if (typeof how === 'number') {
      await late;
      res.writeHead(how, { 'content-type': 'application/json' });
      return void res.end(JSON.stringify(refusal ?? { error: 'No room.' }));
    }
    if (save && blinded) {
      const body = JSON.parse(Buffer.concat(chunks).toString());
      blind(body);
      chunks.splice(0, chunks.length, Buffer.from(JSON.stringify(body)));
      delete req.headers['content-length'];
    }
    const to = new URL(behind()), headers = { ...req.headers, host: to.host };
    // A script's request, not another site's: the front is the only one who may call what stands behind it.
    delete headers.origin;
    const next = forward(new URL(req.url, to), { method: req.method, headers }, async (answer) => {
      await late;
      if (how === 'stored') return void req.socket.destroy();
      if (save && answer.statusCode === 200)
        answered.push({ t: Date.now(), texts: textsOf(JSON.parse(Buffer.concat(chunks).toString())) });
      const broken = breaks.filter(([file]) => req.url.split('?')[0].endsWith(`/${file}`));
      if (broken.length) {
        const parts = [];
        for await (const part of answer) parts.push(part);
        let code = Buffer.concat(parts).toString();
        for (const [file, find, put] of broken) {
          if (!code.includes(find)) code = `throw new Error(${JSON.stringify(`${file} has no such line to break`)});`;
          code = code.replace(find, () => put);
        }
        res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' });
        return void res.end(code);
      }
      if (change) {
        const parts = [];
        for await (const part of answer) parts.push(part);
        const body = JSON.parse(Buffer.concat(parts).toString());
        change(body);
        res.writeHead(answer.statusCode, { 'content-type': 'application/json' });
        return void res.end(JSON.stringify(body));
      }
      res.writeHead(answer.statusCode, answer.headers);
      answer.pipe(res);
    });
    next.on('error', () => req.socket.destroy());
    res.on('close', () => next.destroy());
    next.end(Buffer.concat(chunks));
  });
  const port = await listen(server);
  return {
    url: `http://127.0.0.1:${port}/`,
    answer: (/** @type {Answer} */ next = {}) => { saves = next; },
    loading: (/** @type {Answer} */ next = {}) => { loads = next; },
    /** How many saves have been sent, and how many of them have no answer yet. */
    get saves() { return seen; }, get underway() { return underway; },
    /** What each save that was answered had in it, and the words before the first. */
    answered, first: textsOf(content),
    /** For scripts/text-owner-proof.mjs: serves files of the editor's with one line changed, or lets each save be
     * written over whatever is there. @param {{ files?: [string, string, string][], blind?: boolean }} how */
    broken({ files = [], blind: over = false }) { breaks = files; blinded = over; },
    close() { server.closeAllConnections(); server.close(); },
  };
}

/** Agility's own page. @param {Content} content @param {{ name: string, token: string }} [agent] */
export async function ownPage(content, agent) {
  let dev = await startDevServer(0, undefined, undefined, agent);
  const draft = () => fetch(new URL('/api/draft', dev.url)).then((res) => res.json());
  const put = async (/** @type {any} */ body) => {
    const res = await fetch(new URL('/api/draft', dev.url), { method: 'PUT', body: JSON.stringify(body) });
    assert.equal(res.status, 200, await res.text());
  };
  await put(content);
  const gate = await front(() => dev.url, content, (body) => { delete body.rev; });
  return {
    ...gate, get saves() { return gate.saves; }, get underway() { return gate.underway; },
    stored: async () => (await draft()).section, version: async () => (await draft()).rev,
    /** Another tab saves the page. @param {(section: any, draft: any) => void} change */
    async elsewhere(change) {
      const page = await draft();
      change(page.section, page);
      await put(page);
    },
    /** The server starts over and holds another page, at the same revision number or `more` above it.
     * @param {any} section */
    async replace(section, more = 0) {
      const { rev } = await draft();
      await dev.close();
      dev = await startDevServer(0);
      while (Number((await draft()).rev) < Number(rev) + more) await put({ section, fields: [] });
    },
    /** An agent changes a paragraph, as Barkpark's own tools do. */
    async agent(/** @type {string} */ id, /** @type {string} */ text) {
      const { rev } = await draft();
      const res = await fetch(new URL('/v1/data/doc/verification/page/drafts.m1-page/ops', dev.url), { method: 'POST',
        headers: { authorization: `Bearer ${agent.token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ op: { op: 'patch-block', id, patch: { text } }, ifRev: rev }) });
      assert.equal(res.status, 200, await res.text());
    },
    async close() { gate.close(); await dev.close(); },
  };
}

/** The Paper app, as an app that mounts the editor. @param {Content} content */
export async function appPage({ section, fields = [], values = {} }) {
  const backend = service({ id: 'story', draft: true, rev: 'a', updatedAt: null, sections: [section], fields, values,
    readingOrder: section.blocks.map((/** @type {any} */ { id }) => id) });
  const request = async (/** @type {any} */ url, /** @type {any} */ init) => {
    if (init.method === 'POST') {
      const base = JSON.parse(init.body).mutations[0].patch.ifRevisionID;
      if (base !== backend.page.rev) return Response.json({ error: { code: 'precondition_failed',
        details: { expected: base, actual: backend.page.rev } } }, { status: 412 });
    }
    const answer = await backend.options.request(url, init);
    // Barkpark works the reading order out of what is stored; the fake keeps the one it began with.
    if (init.method === 'POST') backend.page.readingOrder = backend.page.sections.flatMap((/** @type {any} */ each) =>
      each.blocks.map((/** @type {any} */ { id }) => id));
    return answer;
  };
  const app = createServer(paperHandler(ENV, /** @type {any} */ (request)));
  const port = await listen(app), gate = await front(() => `http://127.0.0.1:${port}/`,
    { section, fields }, (body) => { body.mutations[0].patch.ifRevisionID = backend.page.rev; });
  return {
    ...gate, get saves() { return gate.saves; }, get underway() { return gate.underway; },
    stored: async () => structuredClone(backend.page.sections[0]), version: async () => backend.page.rev,
    async elsewhere(/** @type {(section: any, page: any) => void} */ change) {
      const page = structuredClone(backend.page);
      change(page.sections[0], page);
      const patch = { id: 'drafts.story', ifRevisionID: page.rev,
        set: { sections: page.sections, fields: page.fields, values: page.values } };
      await backend.options.request('https://example.org/w/w/p/p/v2025-02-19/data/mutate/test', { method: 'POST',
        headers: { authorization: 'Bearer test-only', 'content-type': 'application/json' },
        body: JSON.stringify({ mutations: [{ patch }] }) });
    },
    /** @type {(section: any, more?: number) => Promise<void>} */
    replace: async () => assert.fail('only for Agility’s own page'),
    /** @type {(id: string, text: string) => Promise<void>} */
    agent: async () => assert.fail('only for Agility’s own page'),
    async close() { gate.close(); app.closeAllConnections(); app.close(); },
  };
}
