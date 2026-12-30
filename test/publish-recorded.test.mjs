// What a real Barkpark answered to scripts/real-publish.mjs, with the page's id and the review code changed and its
// content left out: given to the editor's handle, and compared with what the stand-in answers.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { barkparkDraft } from '@agility/editor/barkpark';
import { fullPage, theirDraft } from '../test-support/barkpark-rows.mjs';
import { PUBLISH, publisher, savedDraft, stored } from '../test-support/barkpark-publish.mjs';

const REAL = JSON.parse(readFileSync(new URL('../test-support/publish-answers.json', import.meta.url), 'utf8'));
const { next } = REAL;
const refusal = (/** @type {Promise<any>} */ run) => run.then(() => assert.fail('it went through'), error => error);
/** @param {Parameters<typeof publisher>[0]} [setup] */
async function open(setup) {
  const server = publisher(setup);
  const store = /** @type {any} */ (barkparkDraft(server.options));
  /** The real answer in place of the stand-in's. @param {string} kind @param {number} status @param {any} body */
  const answer = (kind, status, body) => {
    server.hooks.answer = (/** @type {any} */ call, /** @type {any} */ run) =>
      call.kind === kind ? Response.json(body, { status }) : run();
  };
  return { server, store, page: /** @type {any} */ (await store.load()), answer };
}

test('a real review and a real publish are understood', async () => {
  const { store, page, answer } = await open();
  const review = { ...next['review 200'], draftRevision: 'd1', before: stored(fullPage()),
    result: stored(savedDraft()) };
  answer('review', 200, review);
  const seen = await store.review(page);
  assert.deepEqual([seen.first, seen.replaced], [false, false]);
  answer('publish', 200, next['publish 200']);
  assert.equal((await store.publish(page, seen)).rev, next['publish 200'].results[0].document._rev);
});

test('each real refusal is told for what it is, and says that nothing was published', async () => {
  for (const [kind, status, reason] of /** @type {[string, number, string][]} */ ([
    ['review', 403, 'forbidden'], ['review', 404, 'unsupported'], ['publish', 403, 'forbidden'],
    ['publish', 409, 'outdated'], ['publish', 412, 'outdated'], ['publish', 428, 'unsupported'],
  ])) {
    const { store, page, answer } = await open();
    const review = kind === 'publish' ? await store.review(page) : undefined;
    const real = next[`${kind} ${status}`];
    answer(kind, status, real);
    const error = await refusal(review ? store.publish(page, review) : store.review(page));
    assert.equal(error.reason, reason, `${status} to a ${kind}`);
    assert.match(error.message, /nothing was published/i);
    assert.ok(!error.message.includes(real.error.message) && !error.unconfirmed);
  }
});

test('a server in use gives the same answer as a missing page, so only a read can tell them apart', () => {
  assert.deepEqual(REAL['in-use']['review 404'], next['review 404']);
});

test('the stand-in answers in the same form, with the same status and code', async () => {
  const shape = (/** @type {any} */ value) => Object.keys(value).sort();
  const ask = async (/** @type {any} */ server, /** @type {string} */ path, /** @type {any} */ body) => {
    const response = await server.request(`https://example.org${path}`, { method: 'POST', body: JSON.stringify(body) });
    return { status: response.status, data: await response.json() };
  };
  const review = (/** @type {any} */ server) => ask(server, '/w/w/p/p/v1/data/publish-review/test',
    { id: 'story', type: 'page' });
  const publish = (/** @type {any} */ server, /** @type {any} */ more = {}) => ask(server, PUBLISH,
    { mutations: [{ publish: { id: 'story', type: 'page', ifRevisionID: 'd1', ...more } }] });
  const approve = async (/** @type {any} */ server) => ({ publishApproval: { confirm: true,
    review: (await review(server)).data.review } });

  const good = publisher(), { data } = await review(good), { before: _b, result: _r, ...rest } = data;
  assert.deepEqual(shape(rest), shape(next['review 200']));
  const { data: done } = await publish(good, await approve(good));
  const { _id, _rev } = done.results[0].document;
  done.results[0].document = { _id, _rev };
  assert.deepEqual([shape(done), shape(done.results[0])],
    [shape(next['publish 200']), shape(next['publish 200'].results[0])]);
  assert.equal(done.results[0].operation, next['publish 200'].results[0].operation);

  const stale = publisher(), old = await approve(stale);
  stale.rows.published = null;
  const theirs = publisher(), before = await approve(theirs);
  theirs.rows.draft = theirDraft();
  const closed = publisher({ mayPublish: false });
  for (const [kind, answer] of /** @type {[string, any][]} */ ([
    ['publish 409', await publish(stale, old)], ['publish 412', await publish(theirs, before)],
    ['publish 428', await publish(publisher())], ['publish 403', await publish(closed)],
    ['review 403', await review(closed)], ['review 404', await review(publisher({ version: 'in-use' }))],
  ])) {
    const { error } = next[kind];
    assert.deepEqual([`${kind.split(' ')[0]} ${answer.status}`, answer.data.error.code, answer.data.error.reason],
      [kind, error.code, error.reason]);
  }
});
