// Barkpark as one page meets it: a published row, a draft row or both, and the rules for which of them a request reads
// or writes. The rules are read from Barkpark's code (api/lib/barkpark/content/mutations.ex, live_edit.ex and
// mutations/added_item_types.ex) and its docs/api-v1.md; the refusal of an old version is one of its recorded answers.
// scripts/real-barkpark.mjs asks a real server the same questions.
//
// A save with an `Idempotency-Key` is answered as Barkpark does (api/lib/barkpark_web/plugs/idempotency.ex): the first
// one runs, and its answer is kept, a refusal too. The same request with the same key gets that answer again and
// changes nothing, and another request with that key is refused. A repeated answer doesn't come to `hooks.answer`,
// where a test decides what becomes of a new save, but to `hooks.repeat`.
import { evaluate, parse } from 'groq-js';
import { createM1Page } from '../src/model/m1-page.js';
import { ANSWERS } from './save-answers.mjs';

const BASE = '/w/w/p/p';
export const DATED = `${BASE}/v2025-02-19/data/mutate/test`;
export const FIRST = `${BASE}/v1/data/mutate/test`;
const copy = (/** @type {any} */ value) => structuredClone(value);
const json = (/** @type {any} */ body, status = 200) => Response.json(body, { status });

/** A page with much that Agility doesn't know: a block type, fields at every level, nulls, an order that matters, and a
 * later section in Barkpark's own spelling. It has no `fields` and no `values`. */
export function fullPage() {
  const first = /** @type {any} */ (createM1Page());
  first.acme = { keep: [3, 1, 2], none: null, nested: { a: [null, { b: false }] } };
  first.blocks[1].acmeNote = null;
  first.blocks[2] = { id: 'img', type: 'acme-map', kind: 'relief', zoom: null, pins: [{ y: 2, x: 1 }, 0, ''] };
  const later = /** @type {any} */ (createM1Page());
  later.id = 'later';
  later.kind = 'aside';
  later.blocks[1].text = 'A later section, not shown here.';
  later.blocks[2] = { id: 'img', type: 'acme-chart', kind: 'line', rows: [[1, null], [0, 2.5]], unit: null };
  later.layout.grid = { row: 'md', gap: 'md' };
  if (!later.layout.relations?.length) delete later.layout.relations;
  return { _id: 'story', _type: 'page', _rev: 'p1', _createdAt: '2026-12-01T08:00:00Z',
    _updatedAt: '2026-12-02T08:00:00Z', title: 'A made-up page', sections: [first, later], legacy: null,
    seo: { metaTitle: 'Made up', tags: ['b', 'a', null] }, order: [2, 1], hidden: false };
}

/** What a read adds: a block's `kind` as its `_type`, where none is stored. @param {any} doc */
export function read(doc) {
  const out = copy(doc);
  for (const section of out.sections) {
    section._type ??= 'section';
    for (const block of section.blocks) if (block.kind) block._type ??= block.kind;
  }
  return out;
}
/** Takes the added types out of what a save sent back, for the blocks that were stored. @param {any} next
 * @param {any} stored */
function dropAdded(next, stored) {
  const known = new Map(stored.sections.flatMap((/** @type {any} */ section) => [[section.id, section],
    ...section.blocks.map((/** @type {any} */ block) => [`${section.id}/${block.id}`, block])]));
  for (const section of next.sections) {
    if (known.has(section.id) && !known.get(section.id)._type && section._type === 'section') delete section._type;
    for (const block of section.blocks) {
      const was = known.get(`${section.id}/${block.id}`);
      if (was && !was._type && block._type === was.kind) delete block._type;
    }
  }
}

/** @param {{ published?: any, draft?: any, liveEdit?: boolean, storesAddedTypes?: boolean }} [rows]
 *   `storesAddedTypes`: a Barkpark before #37402 */
export function barkpark({ published = fullPage(), draft = null, liveEdit = false, storesAddedTypes = false } = {}) {
  const rows = { published: copy(published), draft: copy(draft) };
  /** @type {{ method: string, path: string, dry: boolean, patch?: any, body?: any, key?: string }[]} */ const log = [];
  /** Steps in before a request is answered (`at`), or changes its answer. `live`: `liveEdit` was turned on or off.
   * @type {any} */
  const hooks = { before: null, answer: null, repeat: null, live: liveEdit };
  /** The answers that are kept, by key. @type {Map<string, { asked: string, status: number, body: any }>} */
  const kept = new Map();
  let count = 0;

  /** @param {URL} url */
  async function query(url) {
    const params = { id: JSON.parse(/** @type {string} */ (url.searchParams.get('$id'))) };
    const row = rows.draft ?? rows.published;
    const shown = row && { ...read(row), _id: 'story', _originalId: row._id };
    const tree = parse(/** @type {string} */ (url.searchParams.get('query')), { params });
    const value = await evaluate(tree, { dataset: shown ? [shown] : [], params });
    return json({ result: await value.get(), ms: 1 });
  }
  /** @param {string} path @param {any} patch @param {boolean} dry */
  function mutate(path, patch, dry) {
    const bare = patch.id === 'story';
    const live = hooks.live || (bare && path === DATED);
    if (!live && path !== DATED && path !== FIRST) return json({ error: { code: 'not_found' } }, 404);
    if (live && rows.draft) return json({ error: { code: 'conflict' } }, 409);
    const base = live ? rows.published : rows.draft ?? (bare ? rows.published : null);
    if (!base) return json({ error: { code: 'not_found', message: 'document not found' } }, 404);
    if (patch.ifRevisionID && patch.ifRevisionID !== base._rev) {
      const { status, response } = copy(ANSWERS['production-old-revision']);
      response.error.details = { id: base._id, index: 0, actual: base._rev, expected: patch.ifRevisionID };
      return json(response, status);
    }
    const next = copy(base);
    for (const [key, value] of Object.entries(copy(patch.set))) {
      const at = /^sections\[(\d+)\]$/.exec(key);
      if (at) next.sections[Number(at[1])] = value; else next[key] = value;
    }
    if (!storesAddedTypes) dropAdded(next, base);
    next._id = live ? 'story' : 'drafts.story';
    next._rev = `r${count += 1}`;
    const forked = !live && base === rows.published;
    if (!dry) rows[live ? 'published' : 'draft'] = next;
    return json({ transactionId: 't', results: [{ id: next._id, operation: 'update', document: read(next) }],
      ...(dry ? { dryRun: true } : {}), ...(forked ? { warnings: [{ code: 'patch.forked_published',
        message: 'this patch names a published document but writes a DRAFT twin', severity: 'warning' }] } : {}) });
  }
  const request = async (/** @type {any} */ address, /** @type {any} */ init = {}) => {
    const url = new URL(String(address)), method = init.method ?? 'GET';
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    const patch = body?.mutations[0].patch;
    const dry = method === 'POST' && (url.searchParams.get('dryRun') === 'true' || body.dryRun === true);
    const key = new Headers(init.headers).get('idempotency-key') ?? undefined;
    const call = { method, path: url.pathname, dry, patch, body, ...(key && { key }) };
    log.push(call);
    await hooks.before?.(call);
    const asked = `${url} ${init.body}`;
    const repeated = () => {
      const { asked: first, status, body: said } = kept.get(key);
      return first === asked ? json(copy(said), status) : json({ error: { code: 'idempotency_key_reused' } }, 422);
    };
    const run = async () => {
      if (method === 'GET') return query(url);
      if (!key) return mutate(url.pathname, patch, dry);
      // A copy that was held up on its way comes after its repeat. Nobody hears what it gets, and it is no 200 here, as
      // test/open-published-orders.test.mjs counts each of those as a save that was stored.
      if (kept.has(key)) return json({ error: { code: 'came_late' } }, 422);
      const answer = mutate(url.pathname, patch, dry);
      if (answer.status < 500) kept.set(key, { asked, status: answer.status, body: await answer.clone().json() });
      return answer;
    };
    if (kept.has(key)) return hooks.repeat ? hooks.repeat(call, repeated) : repeated();
    return hooks.answer ? hooks.answer(call, run) : run();
  };
  return { rows, log, hooks, kept, request, saves: () => log.filter(({ method, dry }) => method === 'POST' && !dry),
    posts: () => log.filter(({ method }) => method === 'POST'),
    options: { origin: 'https://example.org', workspace: 'w', project: 'p', dataset: 'test', id: 'story',
      token: () => 'test-only', request: /** @type {any} */ (request), saveKeys: true } };
}

/** Somebody else's draft of the page. */
export function theirDraft() {
  const page = fullPage();
  page.sections[0].blocks[1].text = 'Somebody else’s words';
  return { ...page, _id: 'drafts.story', _rev: 'd9' };
}
/** The page published again by somebody else. */
export function publishedAgain() {
  const page = fullPage();
  page.sections[0].blocks[1].text = 'Published again';
  return { ...page, _rev: 'p2' };
}
/** `page` as the first save should have stored it: these words in the paragraph, nothing else changed. */
export function withWords(/** @type {any} */ page, /** @type {string} */ text) {
  const next = copy(page);
  next.sections[0].blocks[1].text = text;
  return next;
}
/** A document without its own id, version and time. @param {any} doc */
export function contentOf(doc) {
  const { _id, _rev, _updatedAt, ...rest } = doc;
  return rest;
}
/** Every save names a draft, or the published page on /v1 and with its version.
 * @param {{ path: string, patch?: any }[]} posts @returns {string[]} what is wrong */
export function unsafe(posts) {
  return posts.flatMap(({ path, patch }) => {
    const wrong = [];
    if (patch.id !== 'drafts.story' && path !== FIRST) wrong.push(`${patch.id} on ${path}`);
    if (typeof patch.ifRevisionID !== 'string' || !patch.ifRevisionID) wrong.push(`no version on ${path}`);
    if ('fence' in patch) wrong.push('a fence lets an older version through');
    return wrong;
  });
}
