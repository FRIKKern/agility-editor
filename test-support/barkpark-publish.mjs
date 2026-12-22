// Barkpark as a publish meets it, over the rows in barkpark-rows.mjs: the review, the publish and a read of both rows.
// The rules are read from Barkpark's code (api/lib/barkpark/content/publish_approval.ex, lifecycle.ex and
// mutations.ex, and docs/contracts/publish-approval.md). `version: 'in-use'` is a server from before there were
// reviews: it has no such route, and it publishes for a key that may only save drafts.
import { evaluate, parse } from 'groq-js';
import { barkpark, fullPage, read } from './barkpark-rows.mjs';

const BASE = '/w/w/p/p';
export const REVIEW = `${BASE}/v1/data/publish-review/test`;
export const PUBLISH = `${BASE}/v1/data/mutate/test`;
/** The review code the stand-in signs. It must never be seen outside a request. */
export const CODE = 'SECRET-REVIEW-CODE';
export const KEY = 'SECRET-KEY';
const copy = (/** @type {any} */ value) => structuredClone(value);
const json = (/** @type {any} */ body, status = 200) => Response.json(body, { status });
const refused = (/** @type {number} */ status, /** @type {string} */ code, more = {}) =>
  json({ error: { code, message: 'Barkpark’s own words', ...more } }, status);

/** The page saved as a draft, with these words. */
export function savedDraft(text = 'New words') {
  const page = fullPage();
  page.sections[0].blocks[1].text = text;
  return { ...page, _id: 'drafts.story', _rev: 'd1' };
}
/** What is stored apart from Barkpark's own keys. @param {any} doc */
export function stored(doc) {
  if (!doc) return null;
  const { title = null, ...rest } = copy(doc);
  return { title, content: Object.fromEntries(Object.entries(rest).filter(([key]) => !key.startsWith('_'))) };
}

/** @param {Parameters<typeof barkpark>[0] & { version?: 'next' | 'in-use', mayPublish?: boolean,
 *   findings?: any[] | null, result?: (version: any) => any }} [setup] `result` changes what a publish would store */
export function publisher({ version = 'next', mayPublish = true, findings = null, result = (same) => same,
  ...rows } = {}) {
  const server = barkpark({ draft: savedDraft(), ...rows });
  const { log } = server;
  const state = { version, mayPublish, findings, result, minutes: 0 };
  /** @type {Map<string, any>} what each code was signed for */ const signed = new Map();
  let count = 0;
  const claims = () => JSON.stringify([server.rows.draft?._rev, stored(server.rows.draft), server.rows.published?._rev,
    stored(server.rows.published), state.result(stored(server.rows.draft))]);

  /** @param {any} body */
  function review(body) {
    if (state.version === 'in-use') return refused(404, 'not_found');
    if (!state.mayPublish) return refused(403, 'forbidden', { reason: 'publish_not_permitted' });
    const { draft, published } = server.rows;
    if (!draft) return refused(404, 'not_found');
    const code = `${CODE}-${count += 1}`;
    signed.set(code, { claims: claims(), minutes: state.minutes });
    return json({ id: body.id, publicId: body.id, type: body.type, draftRevision: draft._rev, draftHash: 'AB',
      publishedRevision: published?._rev ?? null, diffDigest: 'CD', before: stored(published),
      result: state.result(stored(draft)), review: code });
  }
  /** @param {any} op */
  function publish(op) {
    const { draft, published } = server.rows, next = state.version === 'next';
    if (next && !state.mayPublish) return refused(403, 'forbidden', { reason: 'publish_not_permitted' });
    if (!draft && rows.liveEdit) return json({ transactionId: 't', results: [{ id: 'story', operation: 'noop',
      document: read(published) }] });
    if (op.ifRevisionID ? op.ifRevisionID !== draft?._rev : !draft) {
      return op.ifRevisionID ? refused(412, 'precondition_failed') : refused(404, 'not_found');
    }
    const { confirm, review: code } = op.publishApproval ?? {};
    if (next && !(confirm === true && typeof code === 'string')) return refused(428, 'publish_approval_required');
    const made = signed.get(code);
    if (next && (made?.claims !== claims() || state.minutes - made.minutes > 30)) {
      return refused(409, 'publish_review_stale');
    }
    if (state.findings) return refused(422, 'validation_failed', { findings: state.findings });
    const { title, content } = state.result(stored(draft));
    const { _createdAt } = published ?? draft;
    server.rows.published = { _id: 'story', _type: 'page', _rev: `pub${count += 1}`, _createdAt, title, ...content };
    server.rows.draft = null;
    return json({ transactionId: 't', results: [{ id: 'story', operation: 'publish',
      document: read(server.rows.published) }] });
  }
  /** @param {URL} url */
  async function both(url) {
    const params = Object.fromEntries([...url.searchParams].filter(([key]) => key.startsWith('$'))
      .map(([key, value]) => [key.slice(1), JSON.parse(value)]));
    const dataset = [server.rows.published, server.rows.draft].filter(Boolean).map(read);
    const tree = parse(/** @type {string} */ (url.searchParams.get('query')), { params });
    return json({ result: await (await evaluate(tree, { dataset, params })).get(), ms: 1 });
  }

  const request = async (/** @type {any} */ address, /** @type {any} */ init = {}) => {
    const url = new URL(String(address)), body = init.body ? JSON.parse(String(init.body)) : undefined;
    const op = body?.mutations?.[0]?.publish;
    const kind = url.pathname === REVIEW ? 'review' : op ? 'publish'
      : url.searchParams.get('perspective') === 'raw' ? 'rows' : undefined;
    if (!kind) return server.request(address, init);
    const call = { method: init.method ?? 'GET', path: url.pathname, dry: false, kind, body, op };
    log.push(call);
    await server.hooks.before?.(call);
    const run = async () => kind === 'review' ? review(body) : kind === 'publish' ? publish(op) : both(url);
    return server.hooks.answer ? server.hooks.answer(call, run) : run();
  };
  const kinds = () => log.map((call) => /** @type {any} */ (call).kind ?? (call.method === 'GET' ? 'read' : 'save'));
  return { rows: server.rows, log, hooks: server.hooks, state, request, kinds,
    /** The publishes that were sent. */
    sent: () => /** @type {any[]} */ (log).filter(({ kind }) => kind === 'publish'),
    options: { ...server.options, token: () => KEY, request: /** @type {any} */ (request) } };
}
