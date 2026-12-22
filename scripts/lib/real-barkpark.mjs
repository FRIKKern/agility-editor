// The server, the made-up pages and the editor's handle that scripts/real-barkpark.mjs tries on them.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { barkparkDraft } from '../../src/chrome/barkpark-draft.js';
import { fullPage } from '../../test-support/barkpark-rows.mjs';

const { BARKPARK_API: api, EDITOR_KEY: editor = '', PUBLISHER_KEY: publisher = '' } = process.env;
export { editor, publisher };
if (!api || !editor || !publisher) {
  console.error('Set BARKPARK_API, EDITOR_KEY and PUBLISHER_KEY.');
  process.exit(2);
}
const [, workspace, project] = /^\/w\/([^/]+)\/p\/([^/]+)\/v1\/?$/.exec(new URL(api).pathname) ?? [];
if (!project || !['127.0.0.1', 'localhost', '[::1]'].includes(new URL(api).hostname)) {
  console.error('BARKPARK_API must be <url>/w/<workspace>/p/<project>/v1 on this machine.');
  process.exit(2);
}
/** @type {any[]} what went wrong inside a request, where the editor would call it a lost connection */
export const faults = [];
export const dataset = 'production';
const run = randomBytes(4).toString('hex');
/** @typedef {{ dry: boolean, body: any, send: () => Promise<Response> }} Call */
/** @type {Map<string, any>} an answer of each kind, for the record */
export const answers = new Map();
let made = 0;

/** @param {string} path @param {any} [body] */
export async function ask(path, body, key = publisher) {
  const response = await fetch(`${api}${path}`, { method: body ? 'POST' : 'GET', body: body && JSON.stringify(body),
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' } });
  return { status: response.status, data: await response.json().catch(() => null) };
}
/** @param {any[]} mutations */
async function store(...mutations) {
  const { status, data } = await ask(`/data/mutate/${dataset}`, { mutations });
  assert.equal(status, 200, `the setup was refused: ${status} ${JSON.stringify(data?.error)}`);
}
/** The document stored under exactly this id, or null. @param {string} id */
export async function row(id, type = 'page') {
  const { status, data } = await ask(`/data/doc/${dataset}/${type}/${id}?perspective=raw`);
  if (status === 404) return null;
  assert.equal(status, 200, `a stored page could not be read: ${status}`);
  const doc = data.result ?? data;
  return doc._id === id ? doc : null;
}
export const contentOf = (/** @type {any} */ doc) =>
  Object.fromEntries(Object.entries(doc).filter(([key]) => !key.startsWith('_')));
export const refusal = (/** @type {Promise<any>} */ save) =>
  save.then(() => assert.fail('it was saved'), (error) => error);
/** @param {any} draft @param {string} text */
export function edited(draft, text) {
  const next = structuredClone(draft);
  next.section.blocks.find((/** @type {any} */ block) => block.type === 'paragraph').text = text;
  return next;
}
/** @param {any} doc @param {string} text the document as `edited` should have it stored */
export const expected = (doc, text) => {
  const { section, ...rest } = edited({ ...contentOf(doc), section: doc.sections[0] }, text);
  return { ...rest, sections: [section, ...doc.sections.slice(1)] };
};

/** The editor's handle on a page. `wire.on` may step in at each save. A type other than `page` is put into the
 * requests on their way, as the editor itself only opens pages. @param {string} id */
export function handle(id, key = editor, type = 'page') {
  /** @type {{ on: ((call: Call) => Promise<Response>) | null, posts: number }} */ const wire = { on: null, posts: 0 };
  const request = async (/** @type {any} */ address, /** @type {any} */ init) => {
    const url = new URL(address);
    let { body } = init;
    if (type !== 'page') {
      const query = url.searchParams.get('query');
      if (query) url.searchParams.set('query', query.replace('_type == "page"', `_type == "${type}"`));
      body = body?.replace('"type":"page"', `"type":"${type}"`);
    }
    const dry = url.searchParams.get('dryRun') === 'true';
    const send = async () => {
      const response = await fetch(url, { ...init, body });
      if (init.method === 'POST') note(`${dry ? 'rehearsal' : 'save'} ${response.status}`, response.clone());
      return response;
    };
    if (init.method !== 'POST') return send();
    wire.posts += 1;
    if (!wire.on) return send();
    return wire.on({ dry, body: JSON.parse(body), send }).catch((error) => {
      if (error instanceof assert.AssertionError) faults.push(error);
      throw error;
    });
  };
  return { wire, ...barkparkDraft({ origin: new URL(/** @type {string} */ (api)).origin, workspace, project, dataset,
    id, token: () => key, request: /** @type {any} */ (request) }) };
}
/** @param {string} kind @param {Response} response */
async function note(kind, response) {
  const data = await response.json().catch(() => null);
  for (const result of data?.results ?? []) {
    if (result.document) result.document = { _id: result.document._id, _rev: result.document._rev };
  }
  if (!answers.has(kind)) answers.set(kind, data);
}
/** A new published page, opened by the editor. */
export async function page() {
  const id = `made-up-${run}-${made += 1}`, draftId = `drafts.${id}`;
  const { _rev, _createdAt, _updatedAt, ...doc } = fullPage();
  await store({ create: { ...doc, _id: id } }, { publish: { id, type: 'page' } });
  const own = handle(id), opened = /** @type {any} */ (await own.load());
  assert.equal(opened.draft, false);
  assert.equal(await row(draftId), null);
  const before = await row(id);
  const same = async () => assert.equal(JSON.stringify(await row(id)), JSON.stringify(before),
    'the published page is as it was, byte for byte');
  const theirDraft = () => store({ patch: { id, type: 'page', set: { title: 'Theirs' } } });
  // As a publisher does: a draft, a review of it and a confirmation. An older server has no review and asks for none.
  const publishAgain = async () => {
    await theirDraft();
    const { status, data } = await ask(`/data/publish-review/${dataset}`, { id, type: 'page' });
    const review = data?.review ?? data?.result?.review;
    assert.ok(status === 404 || review, `no review: ${status} ${JSON.stringify(data?.error)}`);
    const publishApproval = review && { review, confirm: true };
    await store({ publish: { id, type: 'page', ...(review ? { publishApproval } : {}) } });
  };
  return { id, draftId, opened, before, same, theirDraft, publishAgain, ...own };
}
export const lost = () => { throw new TypeError('The answer was lost'); };
