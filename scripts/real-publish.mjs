// Asks a real Barkpark what test-support/barkpark-publish.mjs says it does: a made-up page is reviewed and published
// with the editor's own handle, and the stored documents are compared whole.
//   node scripts/real-publish.mjs
// From the environment: what scripts/real-barkpark.mjs needs, and BARKPARK_VERSION, `next` (the server has reviews) or
// `in-use` (it has none). No key and no review code is printed. No check is skipped.
import assert from 'node:assert/strict';
import { ask, contentOf, dataset, edited, editor, lost, publisher, refusal, row } from './lib/real-barkpark.mjs';
import { answers, clean, codes, compared, drafted, handle, refused, version } from './lib/real-publish.mjs';

/** @type {[string, () => Promise<void>][]} */
const next = [
  ['a review stores nothing, and shows the pages as they are stored', async () => {
    const { opened, review, untouched, wire, draft, published } = await drafted();
    const seen = await review(opened);
    const { title, ...content } = contentOf(draft), { title: old, ...was } = contentOf(published);
    assert.deepEqual([seen.after, seen.before], [{ title, content }, { title: old, content: was }]);
    assert.deepEqual([seen.first, seen.replaced], [false, false]);
    assert.ok(JSON.stringify(seen.after).includes('New words'));
    assert.deepEqual(wire.sent, ['read', 'review']);
    await untouched();
  }],
  ['a publish makes the whole draft public, and the next save makes a new draft', async () => {
    const { id, draftId, opened, review, publish, save, draft } = await drafted();
    const done = await publish(opened, await review(opened));
    const published = await row(id);
    assert.deepEqual(contentOf(published), contentOf(draft));
    assert.deepEqual([await row(draftId), done.draft, done.rev], [null, false, published._rev]);
    await save(edited(done, 'After that'));
    assert.equal(JSON.stringify(await row(id)), JSON.stringify(published));
    assert.equal((await row(draftId)).sections[0].blocks[1].text, 'After that');
  }],
  ['a page that was never published is shown as new', async () => {
    const { id } = await drafted();
    const { _rev, _createdAt, _updatedAt, ...doc } = await row(id);
    const other = `${id}-new`;
    const { status } = await ask(`/data/mutate/${dataset}`, { mutations: [{ create: { ...doc, _id: other } }] });
    assert.deepEqual([status, await row(other)], [200, null]);
    const { load, review, publish } = handle(other), opened = await load(), seen = await review(opened);
    assert.deepEqual([seen.first, seen.before], [true, null]);
    await publish(opened, seen);
    assert.deepEqual(contentOf(await row(other)), contentOf(doc));
  }],
  ['a key that may not publish: refused at the review, and at the publish itself', async () => {
    const { id, opened, review, untouched, wire } = await drafted('New words', editor);
    assert.equal((await refused(id, () => review(opened))).reason, 'forbidden');
    assert.deepEqual(wire.sent, ['read', 'review']);
    const other = handle(id), again = await other.load();
    await other.review(again);
    const publishApproval = { confirm: true, review: codes.at(-1) };
    const { status } = await ask(`/data/mutate/${dataset}`, { mutations: [{ publish: { id, type: 'page',
      ifRevisionID: again.rev, publishApproval } }] }, editor);
    assert.equal(status, 403, 'the publisher’s review doesn’t help another key');
    await untouched();
  }],
  ['a key that lost the right after the review: refused when the method is called directly', async () => {
    const { id, opened, review, publish, wire, untouched } = await drafted();
    const seen = await review(opened);
    wire.key = editor;
    assert.equal((await refused(id, () => publish(opened, seen))).reason, 'forbidden');
    assert.equal(wire.sent.at(-1), 'publish', 'the server said no');
    await untouched();
  }],
  ['words that aren’t saved, and no review at all: nothing is sent', async () => {
    const { id, opened, review, publish, wire, untouched } = await drafted();
    const seen = await review(opened), sent = wire.sent.length;
    assert.equal((await refused(id, () => publish(edited(opened, 'Not saved'), seen))).reason, 'outdated');
    assert.equal((await refused(id, () => publish(opened, { ...seen }))).reason, 'outdated');
    assert.equal(wire.sent.length, sent);
    await untouched();
  }],
  ['somebody else saved after the review: nothing is published, then the author is told to reload', async () => {
    const { id, opened, review, publish, theirDraft } = await drafted();
    const seen = await review(opened), before = JSON.stringify(await row(id));
    await theirDraft();
    assert.equal((await refused(id, () => publish(opened, seen))).reason, 'outdated');
    assert.equal((await refused(id, () => review(opened))).reason, 'changed');
    assert.equal(JSON.stringify(await row(id)), before);
  }],
  ['somebody else published after the review: nothing is published', async () => {
    const { id, opened, review, publish, publishAgain } = await drafted();
    const seen = await review(opened);
    await publishAgain();
    assert.equal((await refused(id, () => publish(opened, seen))).reason, 'outdated');
    assert.equal((await refused(id, () => review(opened))).reason, 'changed');
  }],
  ['somebody else took the page away from readers after the review: a new review says so', async () => {
    const { id, draftId, opened, review, publish } = await drafted();
    const seen = await review(opened), draft = JSON.stringify(await row(draftId));
    const { status } = await ask(`/data/mutate/${dataset}`, { mutations: [{ unpublish: { id, type: 'page' } }] });
    assert.deepEqual([status, await row(id)], [200, null]);
    assert.equal((await refused(id, () => publish(opened, seen))).reason, 'outdated');
    assert.equal(JSON.stringify(await row(draftId)), draft);
    assert.equal((await review(opened)).first, true);
  }],
  ['a publish without a review is refused by the server too', async () => {
    const { id, opened, untouched } = await drafted();
    const { status, data } = await ask(`/data/mutate/${dataset}`, { mutations: [{ publish: { id, type: 'page',
      ifRevisionID: opened.rev } }] });
    answers.set(`publish ${status}`, data);
    assert.equal(status, 428);
    await untouched();
  }],
  ...[true, false].map((worked) => /** @type {[string, () => Promise<void>]} */ ([
    `an answer that is lost, and the publish ${worked ? 'worked' : 'never arrived'}: asked first, public once`,
    async () => {
      const { id, opened, review, publish, wire, draft } = await drafted();
      const seen = await review(opened);
      wire.on = async (send) => { wire.on = null; if (worked) await send(); return lost(); };
      const lose = () => publish(opened, seen);
      assert.equal((await (worked ? refusal(lose()) : refused(id, lose))).unconfirmed, true);
      const at = wire.sent.length, done = await publish(opened, seen), published = await row(id);
      assert.deepEqual(wire.sent.slice(at), worked ? ['rows'] : ['rows', 'publish']);
      assert.equal(done.rev, published._rev);
      assert.deepEqual(contentOf(published), contentOf(draft));
    }])),
  ['an answer that is lost, and then somebody else published: nobody claims to know, and nothing more is sent',
    async () => {
      const { opened, review, publish, publishAgain, standing, wire } = await drafted();
      const seen = await review(opened);
      wire.on = async () => { wire.on = null; return lost(); };
      await refusal(publish(opened, seen));
      await publishAgain();
      for (const again of [() => publish(opened, seen), () => review(opened)]) {
        assert.match((await refusal(again())).message, /^It isn’t clear whether this page was published\. Reload/);
      }
      assert.deepEqual([standing(opened), wire.sent.filter((kind) => kind === 'publish').length], ['unknown', 1]);
    }],
  ['two presses at once are one publish', async () => {
    const { opened, review, publish, wire } = await drafted();
    const seen = await review(opened);
    await Promise.all([publish(opened, seen), publish(opened, seen)]);
    assert.equal(wire.sent.filter((kind) => kind === 'publish').length, 1);
  }],
  ['liveEdit: there is no draft, and nothing is asked or sent', async () => {
    const { load, review, wire } = handle('live-home', publisher, 'livePage'), opened = await load();
    assert.equal((await refused('live-home', () => review(opened), 'livePage')).reason, 'nothing');
    assert.deepEqual(wire.sent, ['read']);
  }],
];
/** @type {[string, () => Promise<void>][]} */
const inUse = [editor, publisher].map((key) => [
  `no reviews here, ${key === editor ? 'a key that may only save' : 'a key that may publish'}: no publish is sent`,
  async () => {
    const { id, opened, review, publish, untouched, wire } = await drafted('New words', key);
    const error = await refused(id, () => review(opened));
    assert.equal(error.reason, 'unsupported');
    assert.match(error.message, /^Nothing was published\. This Barkpark is too old.*Look it over there before/);
    assert.equal((await refused(id, () => publish(opened, undefined))).reason, 'outdated');
    assert.deepEqual(wire.sent, ['read', 'review', 'read']);
    await untouched();
  }]);

const checks = version === 'next' ? next : inUse;
let failed = 0;
for (const [name, check] of checks) {
  const error = await check().then(() => null, (reason) => reason ?? new Error('failed'));
  if (error) failed += 1;
  console.log(`${error ? 'not ok' : 'ok    '}  ${name}`);
  if (error) console.log(clean(error.stack ?? error).slice(0, 1500).replace(/^/gm, '        '));
}
for (const [kind, data] of answers) {
  const { before: _, result, results, ...rest } = data ?? {};
  const [one] = results ?? [];
  const short = { ...rest, ...(result ? { result: Object.keys(result) } : {}), ...(one ? { results: [{ ...one,
    document: { _id: one.document?._id, _rev: one.document?._rev } }] } : {}) };
  console.log(`answer  ${kind}: ${clean(JSON.stringify(short)).slice(0, 2000)}`);
}
console.log(`${compared.count} refusals, each with the published page compared whole before and after`);
console.log(`${checks.length - failed} of ${checks.length} checks passed`);
process.exit(failed ? 1 : 0);
