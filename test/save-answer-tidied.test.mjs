// The server tidies what it stores: it adds the field a block is filled from when the list lacks it, and keeps the
// values when none are sent. A save that lost its answer is still known again then, and nothing else is
// (../src/model/saved-fields.js). With the dev server itself, over HTTP.
import { deepEqual, equal, rejects } from 'node:assert/strict';
import { test } from 'node:test';
import { DraftConflict, draftSender } from '../src/chrome/standalone-request.js';
import { draftPayload } from '../src/model/draft-size.js';
import { startDevServer } from '../scripts/dev.mjs';

const SUMMARY = { name: 'summary', title: 'Summary', type: 'string' };

/** The dev server with one page stored, and a sender whose next answer is lost. @param {any} t */
async function open(t) {
  const server = await startDevServer(0), real = globalThis.fetch;
  t.after(() => server.close());
  let lose = false;
  t.mock.method(globalThis, 'fetch', async (/** @type {any} */ path, /** @type {any} */ init) => {
    const answer = await real(new URL(path, server.url), init);
    if (!lose || init?.method !== 'PUT') return answer;
    lose = false;
    await answer.arrayBuffer();
    equal(answer.status, 200, 'it is stored');
    throw new TypeError('Failed to fetch');
  });
  const read = async () => (await real(new URL('/api/draft', server.url))).json();
  const put = async (/** @type {any} */ page) =>
    real(new URL('/api/draft', server.url), { method: 'PUT', body: JSON.stringify(page) });
  const first = await read();
  await put({ section: first.section, fields: [SUMMARY], values: { summary: 'Short' } });
  const sender = draftSender(), saved = await read(), /** @type {any[]} */ onto = [];
  const send = (/** @type {any} */ { section, fields, values, missing }) => sender.send('save', { section, fields, values },
    saved, (rev) => draftPayload(section, fields, rev, missing, values), (found) => { onto.push(found.rev); });
  return { read, put, saved, send, onto, loseNext() { lose = true; } };
}
/** The page with its first paragraph filled from `field`. */
function bound(/** @type {any} */ section, /** @type {string} */ field) {
  const next = structuredClone(section);
  next.blocks.find((/** @type {any} */ block) => block.type === 'paragraph').binding = { field };
  return next;
}
/** The same, its keys in another order. @param {any} value @returns {any} */
const turned = (value) => Array.isArray(value) ? value.map(turned) : value && typeof value === 'object'
  ? Object.fromEntries(Object.entries(value).reverse().map(([key, each]) => [key, turned(each)])) : value;

for (const [what, page] of /** @type {[string, (saved: any) => any][]} */ ([
  ['a field the list lacks', ({ section, values }) => ({ section: bound(section, 'intro'), fields: [SUMMARY], values })],
  ['a field that was taken out on purpose', ({ section, values }) =>
    ({ section: bound(section, 'summary'), fields: [], values, missing: ['summary'] })],
  ['no values, and no list', ({ section }) => ({ section: bound(section, 'intro') })],
  ['fields with more in them than a field has', ({ section, values }) =>
    ({ section, fields: [{ ...SUMMARY, extra: 1 }], values })],
])) test(`known again: ${what}`, async (t) => {
  const p = await open(t), mine = page(p.saved);
  p.loseNext();
  await rejects(p.send(mine), { noAnswer: true });
  const stored = await p.read();
  deepEqual(await p.send(turned(mine)), stored, 'the same page is not written twice');
  const more = structuredClone(mine);
  more.section.blocks[0].heading = 'Written since';
  const done = await p.send(more);
  deepEqual([done.rev, done.section.blocks[0].heading], [String(Number(stored.rev) + 1), 'Written since']);
});

test('not known: the same page with another title for the field the server added', async (t) => {
  const p = await open(t), { section, values } = p.saved;
  const mine = { section: bound(section, 'intro'), fields: [SUMMARY], values };
  await p.put({ ...mine, fields: [SUMMARY, { name: 'intro', title: 'Theirs', type: 'string' }] });
  await rejects(p.send(mine), DraftConflict);
  deepEqual(p.onto, []);
});
