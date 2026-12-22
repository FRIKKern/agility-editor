// Publishing a page through the handle an app uses: what the author is shown, and what readers get.
import assert from 'node:assert/strict';
import test from 'node:test';
import { barkparkDraft } from '@agility/editor/barkpark';
import { contentOf, fullPage, publishedAgain, theirDraft } from '../test-support/barkpark-rows.mjs';
import { PUBLISH, publisher, savedDraft, stored } from '../test-support/barkpark-publish.mjs';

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

test('the author sees what changes for readers, and nothing is published yet', async () => {
  const { server, store, page } = await open();
  const review = await store.review(page);
  assert.equal(review.first, false);
  assert.equal(review.replaced, false);
  assert.deepEqual(review.changes.map(({ kind, what, from, to }) => [kind, what, from, to]),
    [['changed', 'Paragraph “New words”', fullPage().sections[0].blocks[1].text, 'New words']]);
  assert.deepEqual([review.before, review.after], [stored(fullPage()), stored(savedDraft())]);
  assert.deepEqual(server.kinds(), ['read', 'review']);
  untouched(server);
});

test('a publish makes the whole draft public, and nothing else', async () => {
  const { server, store, page, write } = await open();
  const done = await store.publish(page, await store.review(page));
  assert.deepEqual(contentOf(server.rows.published), { ...contentOf(savedDraft()), _type: 'page' });
  assert.equal(server.rows.draft, null);
  assert.deepEqual([done.draft, done.rev], [false, server.rows.published._rev]);
  assert.equal(server.sent().length, 1);
  const [{ path, op }] = server.sent();
  assert.equal(path, PUBLISH);
  assert.deepEqual({ ...op, publishApproval: { ...op.publishApproval, review: '' } },
    { id: 'story', type: 'page', ifRevisionID: 'd1', publishApproval: { confirm: true, review: '' } });
  // The next change starts a new draft from what is public now.
  const saved = await store.save(write('Words after that', done));
  assert.equal(saved.draft, true);
  assert.equal(server.rows.draft.sections[0].blocks[1].text, 'Words after that');
  assert.equal(server.rows.published.sections[0].blocks[1].text, 'New words');
  assert.equal((await store.review(saved)).replaced, false, 'this editor published that version itself');
});

test('a page that was never published is shown as new, whole', async () => {
  const { store, page, server } = await open({ published: null });
  const review = await store.review(page);
  assert.deepEqual([review.first, review.before], [true, null]);
  assert.ok(review.changes.every(({ kind }) => kind === 'added' || kind === 'unseen'));
  assert.ok(review.changes.some(({ to }) => to === 'A made-up page'));
  await store.publish(page, review);
  assert.equal(server.rows.published.title, 'A made-up page');
});

test('a page saved here for the first time can be published', async () => {
  const { server, store, page, write } = await open({ draft: null });
  assert.match((await refusal(store.review(page))).message, /Readers already see this page as it is here/);
  const saved = await store.save(write('My words'));
  await store.publish(saved, await store.review(saved));
  assert.equal(server.rows.published.sections[0].blocks[1].text, 'My words');
  assert.deepEqual(contentOf(server.rows.published).sections[1], fullPage().sections[1]);
});

test('a draft that is the same as the published page has nothing to publish', async () => {
  const { store, page, server } = await open({ draft: savedDraft(fullPage().sections[0].blocks[1].text) });
  const error = await refusal(store.review(page));
  assert.deepEqual([error.reason, server.sent()], ['nothing', []]);
});

for (const [who, change, says] of /** @type {[string, (server: any) => void, RegExp][]} */ ([
  ['another draft', server => { server.rows.draft = theirDraft(); }, /changed elsewhere after you opened it/],
  ['no draft any more', server => { server.rows.draft = null; }, /changed elsewhere after you opened it/],
  ['a publish of this draft', server => {
    server.rows.published = { ...server.rows.draft, _id: 'story', _rev: 'p2' };
    server.rows.draft = null;
  }, /changed elsewhere after you opened it/],
])) {
  test(`somebody else made ${who}: before the review the author is told to reload`, async () => {
    const { server, store, page } = await open();
    change(server);
    const rows = structuredClone(server.rows);
    const error = await refusal(store.review(page));
    assert.equal(error.name, 'DraftConflict');
    assert.equal(error.reason, 'changed');
    assert.match(error.message, says);
    assert.match(error.message, /nothing was published/);
    assert.deepEqual([server.rows, server.sent()], [rows, []]);
  });
  test(`somebody else made ${who}: after the review nothing is published, and a new review says why`, async () => {
    const { server, store, page } = await open();
    const review = await store.review(page);
    change(server);
    const rows = structuredClone(server.rows);
    const error = await refusal(store.publish(page, review));
    assert.equal(error.reason, 'outdated');
    assert.match(error.message, /out of date, so nothing was published.*Look at the changes again/s);
    const sent = server.sent().length;
    assert.equal((await refusal(store.publish(page, review))).reason, 'outdated', 'and it stays out of date');
    assert.equal(server.sent().length, sent, 'without asking again');
    assert.equal((await refusal(store.review(page))).reason, 'changed');
    assert.deepEqual(server.rows, rows);
  });
}

test('somebody published meanwhile: a new review shows what would be replaced', async () => {
  const { server, store, page } = await open();
  const old = await store.review(page);
  server.rows.published = publishedAgain();
  assert.equal((await refusal(store.publish(page, old))).reason, 'outdated');
  untouched(server, publishedAgain());
  const review = await store.review(page);
  assert.equal(review.replaced, true);
  assert.equal(review.changes[0].from, 'Published again');
  assert.equal((await store.review(page)).replaced, true, 'and it says so until the page is opened again');
  assert.equal((await refusal(store.publish(page, review))).reason, 'outdated', 'only the newest review counts');
  await store.publish(page, await store.review(page));
  assert.equal(server.rows.published.sections[0].blocks[1].text, 'New words');
});

test('somebody took the page away from readers meanwhile: a new review says that they can’t see it', async () => {
  const { server, store, page } = await open({ draft: null });
  const saved = await store.save({ ...page, values: { ingress: 'Words' } });
  const old = await store.review(saved);
  server.rows.published = null;
  assert.equal((await refusal(store.publish(saved, old))).reason, 'outdated');
  assert.equal(server.rows.published, null);
  const review = await store.review(saved);
  assert.deepEqual([review.first, review.replaced], [true, false]);
});

test('a review is good for 30 minutes', async () => {
  const { server, store, page } = await open();
  const review = await store.review(page);
  server.state.minutes = 31;
  assert.match((await refusal(store.publish(page, review))).message, /more than 30 minutes went by/);
  untouched(server);
  await store.publish(page, await store.review(page));
  assert.equal(server.rows.draft, null);
});

test('words that aren’t saved are never published, and stop a publish', async () => {
  const { server, store, page, write } = await open();
  assert.equal((await refusal(store.review(write('Not saved')))).reason, 'changed');
  const review = await store.review(page);
  assert.equal((await refusal(store.publish(write('Not saved'), review))).reason, 'outdated');
  const saved = await store.save(write('Saved since'));
  assert.equal((await refusal(store.publish(saved, review))).reason, 'outdated');
  assert.deepEqual([server.sent(), server.rows.published], [[], fullPage()]);
});

test('the same words in another version of the draft need a review of their own', async () => {
  const { server, store, page } = await open();
  const review = await store.review(page);
  assert.equal((await refusal(store.publish({ ...page, rev: 'd2' }, review))).reason, 'outdated');
  assert.deepEqual(server.sent(), []);
});

test('a page opened as published says so when somebody published after that', async () => {
  const { server, store, page, write } = await open({ draft: null });
  const saved = await store.save(write('My words', page));
  server.rows.published = publishedAgain();
  assert.equal((await store.review(saved)).replaced, true);
});
