// Two servers for the text-owner cases: Agility's own page over its dev server, and the Paper app over a fake Barkpark.
// Both stand behind the same front (text-owner-front.mjs). The page under test can't tell them from real ones.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { paperHandler } from '../examples/paper-consumer/server.mjs';
import { startDevServer } from '../scripts/dev.mjs';
import { resolveAsset } from '../scripts/lib/barkui-serve.mjs';
import { service } from './field-flow-service.mjs';
import { front, listen } from './text-owner-front.mjs';

/** @typedef {import('./text-owner-front.mjs').Answer} Answer */
/** @typedef {import('./text-owner-front.mjs').Content} Content */
const ENV = { BARKPARK_URL: 'https://example.org', BARKPARK_WORKSPACE: 'w', BARKPARK_PROJECT: 'p',
  BARKPARK_DATASET: 'test', BARKPARK_PAGE_ID: 'story', BARKPARK_TOKEN: 'test-only' };

/** Agility's own page. @param {Content} content @param {{ name: string, token: string }} [agent]
 * @param {boolean} [apart] its scripts as the files they are, also in CI (one-file.mjs), for a page with a fault put in
 * one of them */
export async function ownPage(content, agent, apart) {
  /** @type {typeof resolveAsset | undefined} */
  const read = apart ? (assets, path) => resolveAsset(assets, path) : undefined;
  let dev = await startDevServer(0, undefined, read, agent);
  const draft = () => fetch(new URL('/api/draft', dev.url)).then((res) => res.json());
  const put = async (/** @type {any} */ body) => {
    const res = await fetch(new URL('/api/draft', dev.url), { method: 'PUT', body: JSON.stringify(body) });
    assert.equal(res.status, 200, await res.text());
  };
  await put(content);
  const gate = await front(() => dev.url, content, (body) => { delete body.rev; });
  return {
    ...gate, get saves() { return gate.saves; }, get underway() { return gate.underway; },
    get events() { return gate.events; }, get loadWaits() { return gate.loadWaits; },
    get isEager() { return gate.isEager; },
    /** All of the page that is the author's. */
    whole: async () => { const { section, fields, values } = await draft(); return { section, fields, values }; },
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
      dev = await startDevServer(0, undefined, read);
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
    get events() { return gate.events; }, get loadWaits() { return gate.loadWaits; },
    get isEager() { return gate.isEager; },
    whole: async () => {
      const { sections, fields: list, values: words } = structuredClone(backend.page);
      return { section: sections[0], fields: list, values: words };
    },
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
