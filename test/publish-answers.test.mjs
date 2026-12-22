// Barkpark's answers to a review and to a publish, in the author's words. Only a missing answer to a publish is unsure.
import assert from 'node:assert/strict';
import { inspect } from 'node:util';
import test from 'node:test';
import { barkparkDraft, publishRoutes } from '@agility/editor/barkpark';
import { fullPage } from '../test-support/barkpark-rows.mjs';
import { CODE, KEY, publisher, savedDraft } from '../test-support/barkpark-publish.mjs';

const settings = { origin: 'https://example.org', workspace: 'w', project: 'p', dataset: 'test', id: 'story' };
const lost = () => { throw new TypeError('Failed to fetch'); };
const refusal = (/** @type {Promise<any>} */ run) => run.then(() => assert.fail('it went through'), error => error);
/** `answer` in place of the server's own to a request of this kind. @param {string} kind @param {() => any} answer */
const instead = (kind, answer) => (/** @type {any} */ call, /** @type {any} */ run) =>
  call.kind === kind ? answer() : run();
/** @param {Parameters<typeof publisher>[0]} [setup] */
async function open(setup) {
  const server = publisher(setup);
  const store = /** @type {any} */ (barkparkDraft(server.options));
  return { server, store, page: /** @type {any} */ (await store.load()) };
}
function untouched(/** @type {any} */ server) {
  assert.deepEqual([server.rows.published, server.rows.draft], [fullPage(), savedDraft()]);
}

test('no answer to a review, or one that can’t be understood: nothing is published', async () => {
  const good = await (async () => {
    const { server, store, page } = await open();
    /** @type {any} */ let answer;
    server.hooks.answer = async (/** @type {any} */ call, /** @type {any} */ run) => {
      const response = await run();
      if (call.kind === 'review') answer = await response.clone().json();
      return response;
    };
    await store.review(page);
    return answer;
  })();
  const answers = /** @type {[string, () => any, RegExp][]} */ ([
    ['no answer', lost, /^Nothing was published\. Could not reach Barkpark/],
    ['a page of HTML', () => new Response('<h1>Hello</h1>'), /^Nothing was published\. Barkpark’s answer couldn’t be read/],
    ['nothing', () => Response.json(null), /couldn’t be read/],
    ['a list', () => Response.json([]), /couldn’t be read/],
    ['down', () => new Response('', { status: 503 }), /^Nothing was published\. Barkpark had a problem/],
    ['too many', () => Response.json({}, { status: 429, headers: { 'retry-after': '20' } }), /in 20 seconds/],
    ['not allowed by the host', () => new Response('{}', { status: 405 }), /too old for publishing/],
    ['signed out', () => new Response('{}', { status: 401 }), /signed out/],
    ...Object.entries({ id: 'other', publicId: 'other', type: 'post', draftRevision: null, publishedRevision: null,
      before: null, result: null, review: '' }).map(([key, value]) =>
      /** @type {[string, () => any, RegExp]} */ ([`wrong ${key}`, () => Response.json({ ...good, [key]: value }),
        /^Nothing was published\. Barkpark’s answer couldn’t be read/])),
    ['a review without its code', () => Response.json({ ...good, review: undefined }), /couldn’t be read/],
    ['another version', () => Response.json({ ...good, draftRevision: 'd9' }), /changed elsewhere/],
  ]);
  for (const [name, answer, says] of answers) {
    const { server, store, page } = await open();
    server.hooks.answer = instead('review', answer);
    const error = await refusal(store.review(page));
    assert.match(error.message, says, name);
    assert.match(error.message, /nothing was published/i, name);
    assert.ok(!error.unconfirmed, name);
    assert.deepEqual(server.sent(), [], name);
    untouched(server);
  }
});

test('Barkpark’s rules are named, and the draft stays', async () => {
  const findings = [{ code: 'string_too_long', path: '/sections/0/blocks/1/text', params: { max: 5 } }];
  const { server, store, page } = await open({ findings });
  const review = await store.review(page);
  const error = await refusal(store.publish(page, review));
  assert.equal(error.reason, 'to-fix');
  assert.match(error.message, /can’t publish this page yet\. Fix this and save, then publish again:\nParagraph “New/);
  assert.deepEqual(error.toFix.blocks.map(({ id }) => id), ['p1']);
  untouched(server);
});

test('each refusal of a publish says that nothing was published, and only a missing answer is unsure', async () => {
  const code = (/** @type {number} */ status, /** @type {string} */ name) =>
    () => Response.json({ error: { code: name, message: 'Barkpark’s own words' } }, { status });
  for (const [answer, reason, unsure] of /** @type {[() => any, string, boolean][]} */ ([
    [code(401, 'unauthorized'), 'forbidden', false], [code(403, 'forbidden'), 'forbidden', false],
    [code(428, 'publish_approval_required'), 'unsupported', false], [code(400, 'malformed'), 'unsupported', false],
    [() => new Response('{}', { status: 404 }), 'unsupported', false], [code(404, 'not_found'), 'outdated', false],
    [code(409, 'publish_review_stale'), 'outdated', false], [code(412, 'precondition_failed'), 'outdated', false],
    [code(409, 'halted'), 'failed', false], [code(422, 'x'), 'failed', false], [code(429, 'rate'), 'failed', false],
    [code(408, 'x'), 'unconfirmed', true],
    [code(500, 'internal_error'), 'unconfirmed', true], [lost, 'unconfirmed', true],
    [() => new Response('<h1>'), 'unconfirmed', true], [() => Response.json({}), 'unconfirmed', true],
    [() => Response.json({ results: [{ id: 'story', operation: 'noop', document: { _rev: 'x' } }] }), 'unconfirmed',
      true],
    [() => Response.json({ results: [{ id: 'drafts.story', operation: 'publish', document: { _rev: 'x' } }] }),
      'unconfirmed', true],
    [() => Response.json({ results: [{ id: 'story', operation: 'publish' }] }), 'unconfirmed', true],
  ])) {
    const { server, store, page } = await open();
    const review = await store.review(page);
    server.hooks.answer = instead('publish', answer);
    const error = await refusal(store.publish(page, review));
    const name = `${answer}`;
    assert.deepEqual([error.reason, Boolean(error.unconfirmed)], [reason, unsure], name);
    assert.match(error.message, unsure ? /^It isn’t clear whether this page was published\./ : /^Nothing was published\./,
      name);
    assert.doesNotMatch(error.message, /own words|<h1>|results/);
    untouched(server);
  }
});

test('the key and the review code are in no message, error, review or page', async () => {
  const secrets = new RegExp(`${KEY}|${CODE}`);
  const { server, store, page } = await open();
  const seen = /** @type {any[]} */ ([]);
  const review = await store.review(page);
  seen.push(review);
  for (const answer of [lost, () => Response.json({ error: { code: 'x', message: CODE } }, { status: 409 })]) {
    server.hooks.answer = instead('publish', answer);
    seen.push(await refusal(store.publish(page, review)));
  }
  server.hooks.answer = null;
  seen.push(await store.publish(page, review));
  for (const value of seen) assert.doesNotMatch(inspect(value, { depth: 20, showHidden: true }), secrets);
  const url = new URL(publishRoutes(settings).rowsUrl);
  assert.doesNotMatch(url.href, secrets);
});
