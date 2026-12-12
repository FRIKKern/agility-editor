import { after, before } from 'node:test';
import { startDevServer } from '../scripts/dev.mjs';

/** Registers a dev server and its HTTP helpers for one test file.
 * @param {Parameters<typeof startDevServer>[1]} [runProof]
 */
export function devTestServer(runProof) {
  /** @type {Awaited<ReturnType<typeof startDevServer>>} */
  let server;
  before(async () => { server = await startDevServer(0, runProof); });
  after(() => server?.close());

  const request = (path, init) => fetch(new URL(path, server.url), init);
  const readHtml = async (path = '/live') => (await request(path)).text();
  const draft = async () => (await request('/api/draft')).json();
  const put = (value) => request('/api/draft', {
    method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(value),
  });
  const post = (path) => request(path, { method: 'POST' });

  return { get url() { return server.url; }, request, readHtml, draft, put, post };
}
