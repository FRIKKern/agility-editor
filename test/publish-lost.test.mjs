// A publish that nobody confirmed. Barkpark is asked what happened before anything is sent again.
import assert from 'node:assert/strict';
import test from 'node:test';
import { barkparkDraft } from '@agility/editor/barkpark';
import { fullPage, publishedAgain } from '../test-support/barkpark-rows.mjs';
import { publisher, savedDraft } from '../test-support/barkpark-publish.mjs';

const lost = () => { throw new TypeError('Failed to fetch'); };
const refusal = (/** @type {Promise<any>} */ run) => run.then(() => assert.fail('it went through'), error => error);
/** @param {Parameters<typeof publisher>[0]} [setup] */
async function open(setup) {
  const server = publisher(setup);
  const store = /** @type {any} */ (barkparkDraft(server.options));
  const page = /** @type {any} */ (await store.load());
  const write = (/** @type {string} */ text, from = page) => {
    const next = structuredClone(from);
    next.section.blocks[1].text = text;
    return next;
  };
  return { server, store, page, write };
}
/** Nothing public has changed, and the draft is as it was. */
function untouched(/** @type {any} */ server, published = fullPage(), draft = savedDraft()) {
  assert.deepEqual(server.rows.published, published);
  assert.deepEqual(server.rows.draft, draft);
}

/** Loses the answer to the next publish, after it worked or before it arrived. */
function losePublish(/** @type {any} */ server, /** @type {boolean} */ worked) {
  server.hooks.answer = async (/** @type {any} */ call, /** @type {any} */ run) => {
    if (call.kind !== 'publish') return run();
    server.hooks.answer = null;
    if (worked) await run();
    return lost();
  };
}
for (const worked of [true, false]) {
  const how = worked ? 'worked' : 'didn’t arrive';
  test(`no answer, and it ${how}: Barkpark is asked before the next publish`, async () => {
    const { server, store, page } = await open();
    const review = await store.review(page);
    losePublish(server, worked);
    const error = await refusal(store.publish(page, review));
    assert.deepEqual([error.reason, error.unconfirmed], ['unconfirmed', true]);
    assert.match(error.message, /may or may not be published\. Nothing is sent again by itself/);
    const before = server.log.length;
    const done = await store.publish(page, review);
    assert.deepEqual(server.kinds().slice(before), worked ? ['rows'] : ['rows', 'publish']);
    assert.deepEqual([done.draft, done.rev], [false, server.rows.published._rev]);
    assert.equal(server.rows.published.sections[0].blocks[1].text, 'New words');
    assert.equal(server.rows.draft, null);
  });
  test(`no answer, and it ${how}: Barkpark is asked before a save`, async () => {
    const { server, store, page, write } = await open();
    const review = await store.review(page);
    losePublish(server, worked);
    await refusal(store.publish(page, review));
    const before = server.log.length;
    const saved = await store.save(write('Written since'));
    assert.equal(server.kinds()[before], 'rows');
    assert.equal(saved.rev, server.rows.draft._rev);
    assert.equal(server.rows.draft.sections[0].blocks[1].text, 'Written since');
    assert.equal(server.rows.published.sections[0].blocks[1].text,
      worked ? 'New words' : fullPage().sections[0].blocks[1].text);
  });
  test(`no answer, and it ${how}: a new review knows`, async () => {
    const { server, store, page } = await open();
    losePublish(server, worked);
    await refusal(store.publish(page, await store.review(page)));
    if (worked) {
      assert.equal((await refusal(store.review(page))).reason, 'nothing');
      assert.equal((await store.settle(page)).rev, server.rows.published._rev);
    } else await store.publish(page, await store.review(page));
    assert.equal(server.rows.published.sections[0].blocks[1].text, 'New words');
  });
}

test('a publish that arrives late, after it was asked about, is found and not sent twice', async () => {
  const { server, store, page } = await open();
  const review = await store.review(page);
  /** @type {any} */ let late;
  server.hooks.answer = (/** @type {any} */ call, /** @type {any} */ run) => {
    if (call.kind !== 'publish') return run();
    late = run;
    server.hooks.answer = null;
    return lost();
  };
  await refusal(store.publish(page, review));
  server.hooks.before = async (/** @type {any} */ call) => {
    if (call.kind === 'publish') { server.hooks.before = null; await late(); }
  };
  const done = await store.publish(page, review);
  assert.equal(done.rev, server.rows.published._rev);
  assert.equal(server.rows.published._rev, 'pub2', 'published once');
});

test('a publish without an answer, and then somebody else’s: nothing is sent', async () => {
  const { server, store, page } = await open();
  const review = await store.review(page);
  losePublish(server, false);
  await refusal(store.publish(page, review));
  server.rows.published = publishedAgain();
  const error = await refusal(store.publish(page, review));
  assert.match(error.message, /it isn’t clear whether your version was published\. Reload/);
  assert.equal(server.sent().length, 1);
  for (const again of [() => store.review(page), () => store.publish(page, review)]) {
    assert.doesNotMatch((await refusal(again())).message, /nothing was published/i, 'and nobody claims to know later');
  }
  untouched(server, publishedAgain());
});

test('after a publish without an answer, a title somebody else changed is not taken for ours', async () => {
  const { server, store, page } = await open();
  const review = await store.review(page);
  losePublish(server, false);
  await refusal(store.publish(page, review));
  server.rows.published = { ...server.rows.draft, _id: 'story', _rev: 'p2', title: 'Another title' };
  server.rows.draft = null;
  assert.equal((await refusal(store.publish(page, review))).reason, 'changed');
});

test('a publish that arrives late, after a new review, is still found before a save', async () => {
  const { server, store, page, write } = await open();
  /** @type {any} */ let late;
  server.hooks.answer = (/** @type {any} */ call, /** @type {any} */ run) => {
    if (call.kind !== 'publish') return run();
    late = run;
    return lost();
  };
  await refusal(store.publish(page, await store.review(page)));
  await store.review(page);
  await late();
  await store.save(write('Written since'));
  assert.equal(server.rows.published.sections[0].blocks[1].text, 'New words');
  assert.equal(server.rows.draft.sections[0].blocks[1].text, 'Written since');
});

test('a save during a publish waits for it, and makes a new draft', async () => {
  const { server, store, page, write } = await open();
  const review = await store.review(page);
  const [, saved] = await Promise.all([store.publish(page, review), store.save(write('Written meanwhile'))]);
  assert.equal(saved.draft, true);
  assert.equal(server.rows.published.sections[0].blocks[1].text, 'New words');
  assert.equal(server.rows.draft.sections[0].blocks[1].text, 'Written meanwhile');
});

test('a publish that did not arrive is not taken for done when only a type was added', async () => {
  const result = (/** @type {any} */ version) => {
    version.content.sections[0].blocks[1]._type = 'paragraph';
    return version;
  };
  const { server, store, page } = await open({ draft: savedDraft(fullPage().sections[0].blocks[1].text), result });
  const review = await store.review(page);
  losePublish(server, false);
  await refusal(store.publish(page, review));
  await store.publish(page, review);
  assert.equal(server.sent().length, 2);
  assert.equal(server.rows.published.sections[0].blocks[1]._type, 'paragraph');
});

test('a double press is one publish, and a third press later sends nothing', async () => {
  const { server, store, page } = await open();
  const review = await store.review(page);
  const [one, two] = await Promise.all([store.publish(page, review), store.publish(page, review)]);
  assert.equal(one, two);
  assert.equal(await store.publish(page, review), one);
  assert.equal(await store.publish(one, review), one);
  assert.equal(server.sent().length, 1);
});
