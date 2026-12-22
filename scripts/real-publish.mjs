// Asks a real Barkpark what test-support/barkpark-publish.mjs says it does: a made-up page is reviewed and published
// with the editor's own handle, and the stored documents are compared whole.
//   node scripts/real-publish.mjs
// From the environment: what scripts/real-barkpark.mjs needs, and BARKPARK_VERSION, `next` (the server has reviews) or
// `in-use` (it has none). No key and no review code is printed. No check is skipped.
import assert from 'node:assert/strict';
import { barkparkDraft } from '../src/chrome/barkpark-draft.js';
import { ask, contentOf, dataset, edited, editor, lost, page, publisher, refusal, row } from './lib/real-barkpark.mjs';

const { BARKPARK_API: api = '', BARKPARK_VERSION: version = '' } = process.env;
if (!['next', 'in-use'].includes(version)) {
  console.error('Set BARKPARK_VERSION to next or in-use.');
  process.exit(2);
}
const [, workspace, project] = /^\/w\/([^/]+)\/p\/([^/]+)\/v1\/?$/.exec(new URL(api).pathname) ?? [];
/** @type {Map<string, any>} one answer of each kind, for the record */ const answers = new Map();
/** @type {string[]} */ const codes = [];
let compared = 0;

/** The editor's handle on a page, with a record of what it sends. `wire.on` may step in at a publish.
 * @param {string} id */
function handle(id, key = publisher, type = 'page') {
  /** @type {{ on: ((send: () => Promise<Response>) => Promise<Response>) | null, sent: string[], key: string }} */
  const wire = { on: null, sent: [], key };
  const request = async (/** @type {any} */ address, /** @type {any} */ init) => {
    const url = new URL(address), query = url.searchParams.get('query');
    if (query && type !== 'page') url.searchParams.set('query', query.replace('"page"', `"${type}"`));
    const kind = url.pathname.includes('/publish-review/') ? 'review' : init.body?.includes('"publish"') ? 'publish'
      : url.searchParams.get('perspective') === 'raw' ? 'rows' : init.method === 'GET' ? 'read' : 'save';
    wire.sent.push(kind);
    const send = async () => {
      const response = await fetch(url, init);
      const data = await response.clone().json().catch(() => null);
      if (typeof data?.review === 'string') codes.push(data.review);
      if (['review', 'publish'].includes(kind) && !answers.has(`${kind} ${response.status}`)) {
        answers.set(`${kind} ${response.status}`, data);
      }
      return response;
    };
    return kind === 'publish' && wire.on ? wire.on(send) : send();
  };
  return { wire, ...barkparkDraft({ origin: new URL(api).origin, workspace, project, dataset, id, token: () => wire.key,
    request: /** @type {any} */ (request) }) };
}
/** A refused request, with the published page compared whole before and after it.
 * @param {string} id @param {() => Promise<any>} run */
async function refused(id, run, type = 'page') {
  const before = JSON.stringify(await row(id, type)), error = await refusal(run());
  assert.equal(JSON.stringify(await row(id, type)), before, 'refused, but the published page is not the same');
  compared += 1;
  return error;
}
/** A published page with a saved draft of it, opened with this key. */
async function drafted(text = 'New words', key = publisher) {
  const made = await page();
  await made.save(edited(made.opened, text));
  const own = handle(made.id, key), opened = /** @type {any} */ (await own.load());
  const draft = await row(made.draftId), published = await row(made.id);
  const untouched = async () => {
    assert.equal(JSON.stringify(await row(made.id)), JSON.stringify(published), 'the published page, byte for byte');
    assert.equal(JSON.stringify(await row(made.draftId)), JSON.stringify(draft), 'the draft, byte for byte');
  };
  return { ...made, ...own, opened, draft, published, untouched };
}

/** @type {[string, () => Promise<void>][]} */
const next = [
  ['a review stores nothing, and shows the pages as they are stored', async () => {
    const { opened, review, untouched, wire, draft, published } = await drafted();
    const seen = await review(opened);
    const { title, ...content } = contentOf(draft), { title: old, ...was } = contentOf(published);
    assert.deepEqual([seen.after, seen.before], [{ title, content }, { title: old, content: was }]);
    assert.deepEqual([seen.first, seen.replaced], [false, false]);
    assert.ok(seen.changes.some(({ to }) => to === 'New words'));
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
    assert.match(error.message, /Publish the page in Barkpark instead/);
    assert.equal((await refused(id, () => publish(opened, undefined))).reason, 'outdated');
    assert.deepEqual(wire.sent, ['read', 'review', 'read']);
    await untouched();
  }]);

/** @param {any} value */
function clean(value) {
  let text = String(value);
  for (const secret of [editor, publisher, ...codes]) text = text.replaceAll(secret, '***');
  return text;
}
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
console.log(`${compared} refusals, each with the published page compared whole before and after`);
console.log(`${checks.length - failed} of ${checks.length} checks passed`);
process.exit(failed ? 1 : 0);
