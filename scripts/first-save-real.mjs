// Asks a real Barkpark what test-support/barkpark-rows.mjs says it does: a published page without a draft is opened,
// changed and saved with the editor's own handle, on made-up pages, and the stored documents are compared whole.
//   node scripts/first-save-real.mjs
// It takes everything from the environment and prints no token: BARKPARK_URL, BARKPARK_WORKSPACE, BARKPARK_PROJECT,
// BARKPARK_DATASET, BARKPARK_TOKEN (may read and write, not publish) and BARKPARK_SETUP_TOKEN (may publish and change
// schemas; it makes the pages, and turns liveEdit on and off for the type `page`). Only a server on this machine is
// asked, as it writes. Every check runs or fails; none is skipped.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { barkparkDraft } from '../src/chrome/barkpark-draft.js';
import { fullPage } from '../test-support/barkpark-rows.mjs';

const NAMES = ['BARKPARK_URL', 'BARKPARK_WORKSPACE', 'BARKPARK_PROJECT', 'BARKPARK_DATASET', 'BARKPARK_TOKEN',
  'BARKPARK_SETUP_TOKEN'];
const missing = NAMES.filter((name) => !process.env[name]);
if (missing.length) {
  console.error(`Set ${missing.join(', ')}.`);
  process.exit(2);
}
const [url, workspace, project, dataset, writer, setup] = NAMES.map((name) => String(process.env[name]));
if (!['127.0.0.1', 'localhost', '[::1]'].includes(new URL(url).hostname)) {
  console.error('BARKPARK_URL must be a server on this machine: this run writes and publishes made-up pages.');
  process.exit(2);
}
const base = `${new URL(url).origin}/w/${encodeURIComponent(workspace)}/p/${encodeURIComponent(project)}`;
const run = randomBytes(4).toString('hex');
let made = 0;

/** @param {string} path @param {any} [body] @returns {Promise<{ status: number, data: any }>} */
async function api(path, body) {
  const response = await fetch(`${base}${path}`, { method: body ? 'POST' : 'GET', body: body && JSON.stringify(body),
    headers: { authorization: `Bearer ${setup}`, 'content-type': 'application/json' } });
  return { status: response.status, data: await response.json().catch(() => null) };
}
/** @param {any} mutation */
async function store(mutation) {
  const { status, data } = await api(`/v1/data/mutate/${dataset}`, { mutations: [mutation] });
  assert.equal(status, 200, `the setup was refused: ${status} ${data?.error?.code}`);
  return data.results[0];
}
/** The document stored under exactly this id, or null. @param {string} id */
async function row(id) {
  const { status, data } = await api(`/v1/data/doc/${dataset}/page/${id}?perspective=raw`);
  if (status === 404) return null;
  assert.equal(status, 200, `a stored page could not be read: ${status}`);
  const doc = data.result ?? data;
  return doc._id === id ? doc : null;
}
/** @param {any} doc */
const contentOf = (doc) => Object.fromEntries(Object.entries(doc).filter(([key]) => !key.startsWith('_')));

/** A new published page and the editor's handle on it. */
async function page() {
  const id = `first-save-${run}-${made += 1}`;
  const { _rev, _createdAt, _updatedAt, ...doc } = fullPage();
  const publish = (/** @type {string} */ title) =>
    store({ createOrReplace: { ...doc, _id: id, title }, publish: true });
  await publish(doc.title);
  /** @type {{ lose: boolean, posts: string[] }} */ const wire = { lose: false, posts: [] };
  const open = (/** @type {string} */ token) => barkparkDraft({ origin: url, workspace, project, dataset, id,
    token: () => token, request: /** @type {typeof fetch} */ (async (address, init) => {
      const real = init?.method === 'POST' && !String(address).includes('dryRun=true');
      if (init?.method === 'POST') wire.posts.push(new URL(String(address)).pathname);
      const response = await fetch(address, init);
      if (!real || !wire.lose) return response;
      wire.lose = false;
      throw new TypeError('The answer was lost');
    }) });
  const handle = open(writer);
  const opened = await handle.load();
  assert.equal(opened.draft, false, 'the page opens as published');
  const write = (/** @type {string} */ text, from = opened) => {
    const next = structuredClone(from);
    /** @type {any} */ (next.section.blocks[1]).text = text;
    return next;
  };
  return { id, draftId: `drafts.${id}`, handle, open, opened, write, wire, publish, before: await row(id) };
}
/** @param {Promise<any>} save */
const refusal = (save) => save.then(() => assert.fail('it was saved'), (error) => error);

/** @type {[string, () => Promise<void>][]} */
const checks = [
  ['opening a page, and saving it unchanged, stores nothing', async () => {
    const { id, draftId, handle, opened, wire, before } = await page();
    await handle.save(opened);
    assert.deepEqual(wire.posts, []);
    assert.equal(await row(draftId), null);
    assert.deepEqual(await row(id), before);
  }],
  ['the first change makes the draft, and the rest of the page is unchanged', async () => {
    const { id, draftId, handle, write, before } = await page();
    const saved = await handle.save(write('New words'));
    const draft = await row(draftId);
    assert.equal(saved.rev, draft._rev);
    const expected = contentOf(structuredClone(before));
    /** @type {any} */ (expected).sections[0].blocks[1].text = 'New words';
    assert.deepEqual(contentOf(draft), expected);
    assert.deepEqual(await row(id), before, 'the published page is as it was');
    await handle.save(write('Newer words', saved));
    assert.equal((await row(draftId)).sections[0].blocks[1].text, 'Newer words');
    assert.deepEqual(await row(id), before);
  }],
  ['somebody else’s draft stands', async () => {
    const { id, draftId, handle, write, before } = await page();
    await store({ patch: { id, type: 'page', set: { title: 'Somebody else’s draft' } } });
    const theirs = await row(draftId);
    assert.equal((await refusal(handle.save(write('My words')))).name, 'DraftConflict');
    assert.deepEqual(await row(draftId), theirs);
    assert.deepEqual(await row(id), before);
  }],
  ['a page published again stands, and no draft is made', async () => {
    const { id, draftId, handle, write, publish } = await page();
    await publish('Published again');
    const theirs = await row(id);
    assert.equal((await refusal(handle.save(write('My words')))).name, 'DraftConflict');
    assert.equal(await row(draftId), null);
    assert.deepEqual(await row(id), theirs);
  }],
  ['a lost answer is checked, and the page is saved once', async () => {
    const { draftId, handle, write, wire } = await page();
    wire.lose = true;
    assert.equal((await refusal(handle.save(write('My words')))).unconfirmed, true);
    const sent = wire.posts.length, stored = await row(draftId);
    const saved = await handle.save(write('My words'));
    assert.equal(wire.posts.length, sent, 'nothing is sent again');
    assert.equal(saved.rev, stored._rev);
    assert.deepEqual(await row(draftId), stored);
  }],
  ['a type with liveEdit isn’t saved, with either token', async () => {
    const { id, draftId, open, before } = await page();
    const live = async (/** @type {boolean} */ liveEdit) => {
      const { status } = await api(`/v1/schemas/${dataset}`, { name: 'page', liveEdit });
      assert.equal(status, 201, `liveEdit could not be set: ${status}`);
    };
    await live(true);
    try {
      for (const token of [writer, setup]) {
        const handle = open(token), next = structuredClone(await handle.load());
        /** @type {any} */ (next.section.blocks[1]).text = 'My words';
        const { message } = await refusal(handle.save(next));
        // A server may refuse a token without the right to publish before it says which document it would store.
        assert.match(message, token === setup ? /have no drafts in Barkpark/ : /no drafts|not authorized to save/);
      }
      assert.deepEqual(await row(id), before);
      assert.equal(await row(draftId), null);
    } finally {
      await live(false);
    }
  }],
];

let failed = 0;
for (const [name, check] of checks) {
  try {
    await check();
    console.log(`ok      ${name}`);
  } catch (error) {
    failed += 1;
    const why = String(/** @type {any} */ (error)?.message ?? error).replaceAll(writer, '***').replaceAll(setup, '***');
    console.log(`not ok  ${name}\n        ${why.slice(0, 1500).replaceAll('\n', '\n        ')}`);
  }
}
console.log(`${checks.length - failed} of ${checks.length} checks passed`);
process.exit(failed ? 1 : 0);
