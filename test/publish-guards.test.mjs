// What keeps a page from being published when it shouldn't be. A server from before reviews publishes for anyone who
// can save, so nothing but these guards stops it there.
import assert from 'node:assert/strict';
import test from 'node:test';
import { barkparkDraft, draftRoutes, publishRoutes, publishWrite } from '@agility/editor/barkpark';
import { fullPage, theirDraft, unsafe } from '../test-support/barkpark-rows.mjs';
import { CODE, PUBLISH, publisher, REVIEW, savedDraft } from '../test-support/barkpark-publish.mjs';

const settings = { origin: 'https://example.org', workspace: 'w', project: 'p', dataset: 'test', id: 'story' };
const lost = () => { throw new TypeError('Failed to fetch'); };
const refusal = (/** @type {Promise<any>} */ run) => run.then(() => assert.fail('it went through'), error => error);
/** @param {Parameters<typeof publisher>[0]} [setup] */
async function open(setup) {
  const server = publisher(setup);
  const store = /** @type {any} */ (barkparkDraft(server.options));
  return { server, store, page: /** @type {any} */ (await store.load()) };
}
function untouched(/** @type {any} */ server) {
  assert.deepEqual([server.rows.published, server.rows.draft], [fullPage(), savedDraft()]);
}

test('a server without reviews: the stand-in would publish, and Agility sends nothing', async () => {
  const { server, store, page } = await open({ version: 'in-use', mayPublish: false });
  const error = await refusal(store.review(page));
  assert.equal(error.reason, 'unsupported');
  assert.match(error.message, 
    /^Nothing was published\. This Barkpark is too old.*saved is a draft in Barkpark\. Look it over there before/);
  for (const review of [undefined, null, {}, { review: CODE }, 'x', { first: false, replaced: false }]) {
    assert.equal((await refusal(store.publish(page, review))).reason, 'outdated');
  }
  assert.deepEqual(server.sent(), []);
  untouched(server);
  const body = JSON.stringify({ mutations: [{ publish: { id: 'story', type: 'page' } }] });
  assert.equal((await server.request(settings.origin + PUBLISH, { method: 'POST', body })).status, 200);
  assert.equal(server.rows.draft, null, 'the stand-in does what such a server does');
});

test('no right to publish: refused at the review, and by the server when the method is called directly', async () => {
  const { server, store, page } = await open({ mayPublish: false });
  const error = await refusal(store.review(page));
  assert.equal(error.reason, 'forbidden');
  assert.match(error.message, 
    /^Nothing was published\. Barkpark says you can’t publish this page\. What you last saved is a draft/);
  server.state.mayPublish = true;
  const review = await store.review(page);
  server.state.mayPublish = false;
  assert.equal((await refusal(store.publish(page, review))).reason, 'forbidden');
  assert.equal(server.sent().length, 1, 'the server said no');
  untouched(server);
});

test('what Barkpark would publish must be what is on the screen, all of it that is shown', async () => {
  const changes = /** @type {[string, (version: any) => void][]} */ ([
    ['a word', version => { version.content.sections[0].blocks[1].text += '.'; }],
    ['an unknown key', version => { version.content.sections[0].acme.keep = [1, 2, 3]; }],
    ['null for nothing', version => { version.content.sections[0].blocks[1].more = null; }],
    ['nothing for null', version => { delete version.content.sections[0].blocks[1].acmeNote; }],
    ['a later section', version => { version.content.sections[1].blocks[1].text = 'Other'; }],
    ['one section less', version => { version.content.sections.pop(); }],
    ['a field', version => { version.content.fields = [{ name: 'a', title: 'A', type: 'string' }]; }],
    ['a value', version => { version.content.values = { a: 'b' }; }],
    ['sections that can’t be read', version => { version.content.sections = 'x'; }],
    ['another type', version => { version.content.sections[0].blocks[1].type = 'heading'; }],
  ]);
  for (const [name, change] of changes) {
    const { server, store, page } = await open({ result: version => { change(version); return version; } });
    const error = await refusal(store.review(page));
    assert.match(error.message, /^Nothing was published\. Barkpark would publish something else than the page/, name);
    assert.deepEqual(server.sent(), []);
    untouched(server);
  }
  // What the editor doesn't show is allowed to differ from the draft. The panel always says that the whole draft is
  // published, also what isn't shown.
  const { store, page } = await open({ result: version => ({ title: 'New title',
    content: { ...version.content, main_tag: 'news' } }) });
  const { after } = await store.review(page);
  assert.deepEqual([after.title, after.content.main_tag], ['New title', 'news']);
});

test('a reference that waited for its page is no difference', async () => {
  const draft = savedDraft();
  draft.sections[0].blocks[1].ref = { _ref: 'a', _weak: true, _strengthenOnPublish: { type: 'page' } };
  const { server, store, page } = await open({ draft, result: version => {
    version.content.sections[0].blocks[1].ref = { _ref: 'a' };
    return version;
  } });
  await store.publish(page, await store.review(page));
  assert.deepEqual(server.rows.published.sections[0].blocks[1].ref, { _ref: 'a' });
});

test('one place builds the requests: only on /v1, and never without a version and a review', () => {
  const routes = publishRoutes(settings);
  assert.deepEqual([new URL(routes.reviewUrl).pathname, new URL(routes.publishUrl).pathname], [REVIEW, PUBLISH]);
  assert.equal(new URL(routes.rowsUrl).searchParams.get('perspective'), 'raw');
  assert.deepEqual(JSON.parse(publishWrite(routes, routes.reviewUrl)), { id: 'story', type: 'page' });
  for (const [rev, review] of [[undefined, 'x'], ['', 'x'], ['d1', undefined], ['d1', ''], ['d1', 7], [7, 'x']]) {
    assert.throws(() => publishWrite(routes, routes.publishUrl, rev, review), /only from a review/);
  }
  for (const url of [draftRoutes(settings).writeUrl, routes.rowsUrl, 'https://example.org/']) {
    assert.throws(() => publishWrite(routes, url, 'd1', 'x'), /only on \/v1/);
  }
  assert.throws(() => publishRoutes({ ...settings, id: 'drafts.story' }), /Invalid/);
});

test('through all kinds of trouble, only a page the author was shown gets public, and only on a publish', async () => {
  const troubles = /** @type {Record<string, (server: any, call: any, run: any) => any>} */ ({
    none: (_server, _call, run) => run(), lost: () => lost(),
    'done, then lost': async (_server, _call, run) => { await run(); return lost(); },
    down: () => new Response('<h1>', { status: 500 }),
    'done, then down': async (_server, _call, run) => { await run(); return new Response('', { status: 502 }); },
    'their draft': (server, _call, run) => { server.rows.draft = theirDraft(); return run(); },
    'their title': (server, _call, run) => {
      if (server.rows.published) server.rows.published = { ...server.rows.published, _rev: 'p9', title: 'Theirs' };
      return run();
    },
    'not allowed': () => Response.json({ error: { code: 'forbidden' } }, { status: 403 }),
    empty: () => Response.json({}),
  });
  const names = Object.keys(troubles);
  for (const version of /** @type {const} */ (['next', 'in-use'])) {
    for (const first of names) for (const second of names) for (const third of ['none', 'lost']) {
      const { server, store, page } = await open({ version });
      const plan = [first, second, third], name = `${version}: ${plan.join(', ')}`;
      server.hooks.answer = (/** @type {any} */ call, /** @type {any} */ run) =>
        call.kind ? troubles[plan.shift() ?? 'none'](server, call, run) : run();
      /** @type {any} */ let review, now = page;
      const shown = new Set([JSON.stringify(fullPage().sections)]);
      for (const press of ['review', 'publish', 'save', 'publish', 'review', 'publish']) {
        const was = JSON.stringify(server.rows.published?.sections);
        if (press === 'review') {
          review = await store.review(now).catch(() => undefined);
          if (review) shown.add(JSON.stringify(review.after.content.sections));
        } else if (press === 'save') {
          const next = structuredClone(now);
          next.section.blocks[1].text += '!';
          now = await store.save(next).catch(() => now);
        } else now = await store.publish(now, review).catch(() => now);
        const is = JSON.stringify(server.rows.published?.sections);
        if (press !== 'publish') assert.equal(is, was, `${name}: a ${press} publishes nothing`);
        assert.ok(shown.has(is), `${name}: readers get only what was shown`);
      }
      if (version === 'in-use') assert.deepEqual(server.sent(), [], name);
      for (const { op } of server.sent()) assert.ok(op.ifRevisionID && op.publishApproval.review, name);
      assert.deepEqual(unsafe(server.log.filter(({ patch, dry }) => patch && !dry)), [], name);
    }
  }
});
