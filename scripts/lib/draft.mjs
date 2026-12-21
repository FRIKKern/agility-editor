// The standalone draft, shared by local saves, resets and Barkpark document operations.
import { isDeepStrictEqual } from 'node:util';
import { fromCoreOp } from '../../src/element/core-ops.js';
import { PERSON } from '../../src/history/stack.js';
import { bindingFinding } from '../../src/model/binding.js';
import { docFields, fieldsError, MAX_DOC_FIELDS, TOO_MANY_FIELDS } from '../../src/model/doc-fields.js';
import { DRAFT_TOO_LARGE, MAX_DRAFT_BYTES, draftPayload, draftTooLarge } from '../../src/model/draft-size.js';
import { PAGE_QUERY, pageSection } from '../../src/core/page-shape.js';
import { validateSection } from '../../src/model/place.js';
import { applyBlockPatch, patchBlockOp } from '../../src/ops/patch-block.js';
import { OpRefused } from '../../src/ops/place.js';
import { queryRoute, runQuery } from './dev-query.mjs';

export { QUERY_PATH } from './dev-query.mjs';

const MAX_DRAIN_BYTES = 2 * MAX_DRAFT_BYTES;
const BODY_TOO_LARGE = { status: 413, error: DRAFT_TOO_LARGE };

/**
 * Reads one bounded JSON body, including when its length is unknown. With `emptyOk`, no body reads as undefined.
 * @param {import('node:http').IncomingMessage} req
 */
export async function readDraftJson(req, emptyOk = false) {
  let oversized = Number(req.headers['content-length']) > MAX_DRAFT_BYTES;
  try {
    const chunks = [];
    let bytes = 0;
    // Let modestly oversized uploads finish so closing the socket does not reset Chrome's response.
    for await (const chunk of req.iterator({ destroyOnReturn: false })) {
      bytes += chunk.length;
      if (bytes > MAX_DRAIN_BYTES) return BODY_TOO_LARGE;
      if (bytes > MAX_DRAFT_BYTES) oversized = true;
      if (oversized) chunks.length = 0;
      else chunks.push(chunk);
    }
    if (oversized) return BODY_TOO_LARGE;
    if (emptyOk && !bytes) return { body: undefined };
    return { body: JSON.parse(Buffer.concat(chunks).toString()) };
  } catch {
    return { status: 400, error: 'Invalid JSON.' };
  }
}

const JSON_TYPE = /^application\/json\s*(?:;\s*charset="?[\w-]+"?\s*)?$/i;

/** Why a write (any method but GET and HEAD) is refused before the draft is read, or undefined when it may go on.
 * A browser always sends Origin on a write, so one that does must come from this server's own page and say JSON:
 * another site open in the same browser can do neither. Without Origin it is not a browser's but a script's (node,
 * curl, the tests), which could write the draft's files anyway, and it goes on as before.
 * @param {import('node:http').IncomingMessage} req @param {string} origin this server's, http://127.0.0.1:<port> */
export function writeRefusal({ headers }, origin) {
  const from = headers.origin;
  if (from === undefined) return undefined;
  if (from !== origin && from !== origin.replace('//127.0.0.1:', '//localhost:')) {
    return 'Only this editor’s own page may change the draft.';
  }
  return JSON_TYPE.test(headers['content-type'] ?? '') ? undefined : 'A change to the draft must be sent as JSON.';
}

/** A save or reset body fenced on a revision other than the stored one: another tab saved since, so it is refused
 * (409) rather than written over that newer version. A body without `rev` is not fenced.
 * @param {any} body @param {string} rev */
export const staleRev = (body, rev) => body?.rev !== undefined && body.rev !== rev;

/** Why a section cannot be the draft's, or undefined when it can. */
export function sectionError(section) {
  const validId = (id) => typeof id === 'string' && id.trim() && !Object.hasOwn(Object.prototype, id);
  if (!validId(section?.id)) return 'The section needs an ID.';
  if (!Array.isArray(section.blocks)) return 'Blocks must be a list.';
  const ids = section.blocks.map((block) => block?.id);
  if (!ids.every(validId) || new Set(ids).size !== ids.length) return 'Blocks need unique IDs.';
  return validateSection(section)[0]?.message;
}

/**
 * The section and fields a PUT body asks to store, or the error that refuses it. The body is `{ section, fields?,
 * rev? }` or a bare section; one without `fields` keeps the stored list. Safe missing fields are recovered, and a
 * binding that does not fit the resulting list refuses the whole save. A sent list that drops a field the stored
 * draft had, listed or bound, or names in `missing`, keeps it out: the editor names it as missing and offers it back.
 * @param {any} body @param {import('../../src/model/doc-fields.js').DocField[]} stored
 * @param {{ blocks?: unknown }} [before] the stored section
 * @returns {{ error?: string, section?: any, fields?: import('../../src/model/doc-fields.js').DocField[],
 *   values?: Record<string, unknown> }}
 */
export function readDraftBody(body, stored, before) {
  const section = body?.section ?? body;
  const sent = body?.section && body.fields !== undefined;
  const input = sent ? body.fields : stored;
  const error = sectionError(section) || fieldsError(input);
  if (error) return { error };
  const listed = new Set(docFields(input, null).map(({ name }) => name));
  // `missing`: bound fields the list leaves out on purpose, as an Undo of Stop filling one the draft had lost.
  const kept = sent && Array.isArray(body.missing) ? body.missing : [];
  const had = new Set(sent ? [...docFields(stored, before).map(({ name }) => name), ...kept] : []);
  const fields = docFields(input, section).filter(({ name }) => listed.has(name) || !had.has(name));
  if (fields.length > MAX_DOC_FIELDS) return { error: TOO_MANY_FIELDS };
  const byName = new Map(fields.map((field) => [field.name, field]));
  for (const block of section.blocks) {
    if (block.binding === undefined) continue;
    const field = byName.get(block.binding?.field);
    if (!field && had.has(block.binding?.field)) continue;
    const finding = bindingFinding(block, { type: 'document', fields: field ? [field] : [] }, 'binding');
    if (finding) return { error: `Block "${block.id}" has an invalid binding (${finding.message}).` };
  }
  const values = body?.section ? body.values : undefined;
  if (values !== undefined && (!values || typeof values !== 'object' || Array.isArray(values)))
    return { error: 'Values must be a field map.' };
  return { section, fields, ...(values && { values }) };
}

// What the dev server tells an author when it fails on its own side (a 500). The error itself is written for whoever
// runs the server ("ENOSPC: no space left on device, write"), so it goes to the server's log; the author gets plain
// words for what happened and what to do. Words for a refusal the author can fix (400, 409, 413, 503) stay as they are.
const FULL = new Set(['ENOSPC', 'EDQUOT']);
const LOCKED = new Set(['EROFS', 'EACCES', 'EPERM']);

export const SERVER_FULL = 'The editor’s server has no disk space left. Free some space on it, then try again.';
export const SERVER_LOCKED = 'The editor’s server can’t write its files. Try again, or ask whoever runs it.';
export const SERVER_FAILED = 'The editor’s server ran into a problem. Try again in a moment.';

/** @param {unknown} error */
export function serverErrorWords(error) {
  const code = /** @type {{ code?: unknown }} */ (error)?.code;
  if (typeof code !== 'string') return SERVER_FAILED;
  return FULL.has(code) ? SERVER_FULL : LOCKED.has(code) ? SERVER_LOCKED : SERVER_FAILED;
}

// One local page, shared with /api/draft. Core reads the raw draft and posts { op, ifRev } to its /ops route.
// The server names each revision from the configured bearer. Only accepted changes reach open editors.
const ID = 'drafts.m1-page';
const PUBLISHED_ID = ID.slice('drafts.'.length);
export const DATASET = 'verification';
export const DOC = `/v1/data/doc/${DATASET}/page/${ID}`;

/** @param {{ name: string, token: string } | undefined} agent */
export function devDocument(agent, initial) {
  const actor = agent?.name?.trim();
  if (agent && (!actor || actor === PERSON || !/^\S+$/.test(agent.token ?? ''))) {
    throw new Error('Set both AGILITY_AGENT_NAME and AGILITY_AGENT_TOKEN for a named write token.');
  }
  const clients = new Set();
  const changes = [];
  const feed = agent ? { watch: true } : {};
  const created = new Date().toISOString();
  let updated = created;
  /** @type {any} */ let draft = { ...feed, section: initial, fields: [], rev: '1', start: true };
  // An editor save or reset starts a new run of consecutive agent revisions.
  function update(section, fields = [], agentEdit = false, values = undefined) {
    if (!agentEdit) changes.length = 0;
    updated = new Date().toISOString();
    const start = !fields.length && !Object.keys(values ?? {}).length
      && JSON.stringify(section) === JSON.stringify(initial);
    return draft = { ...feed, section, fields, ...(values && { values }),
      rev: String(Number(draft.rev) + 1), start };
  }

  async function route(req, json) {
    const fail = (status, code, message, details = undefined) => json(status, { error: { code, message, details } });
    if (!agent || req.headers.authorization !== `Bearer ${agent.token}`)
      return fail(401, 'unauthorized', 'A named write token is required.');
    if (req.method === 'GET') return json(200, { result: stored() });
    const { body, status, error } = await readDraftJson(req);
    if (error) return fail(status, 'invalid_request', error);
    const { op, ifRev } = body ?? {};
    if (typeof ifRev !== 'string' || !ifRev) return fail(400, 'invalid_request', 'ifRev is required.');
    // Read after the last await. A competing PUT, reset or op must advance this same fence.
    if (ifRev !== draft.rev)
      return fail(412, 'precondition_failed', 'Draft changed.', { expected: ifRev, actual: draft.rev });
    if (op?.op !== 'patch-block' || !Object.hasOwn(op, 'patch'))
      return fail(422, 'invalid_op', 'Expected a patch-block with a patch.');
    let patch, section;
    try {
      patch = patchBlockOp(fromCoreOp(op));
      section = applyBlockPatch(draft.section, patch).section;
    } catch (err) {
      if (err instanceof OpRefused) return fail(422, 'invalid_op', err.message);
      throw err;
    }
    const receipt = { op_kind: op.op, block_id: op.id, written_doc_id: ID };
    if (isDeepStrictEqual(section, draft.section))
      return json(200, { result: { ...receipt, rev: ifRev, no_op: true } });
    if (draftTooLarge(draftPayload(section, draft.fields, ifRev, undefined, draft.values)))
      return fail(413, 'too_large', DRAFT_TOO_LARGE);
    const { rev, start } = update(section, draft.fields, true, draft.values);
    const change = { prevRev: ifRev, rev, actor, patch, start };
    changes.push(change);
    if (changes.length > 50) changes.shift();
    for (const client of clients) send(client, change);
    return json(200, { result: { ...receipt, rev } });
  }

  // The draft as Barkpark stores it: the one document GROQ reads, on the query route and for /live.
  function stored() {
    const { rev, section, fields } = draft;
    return { _id: ID, _type: 'page', _rev: rev, _draft: true, _publishedId: PUBLISHED_ID, _createdAt: created,
      _updatedAt: updated, sections: [section], fields, ...(draft.values && { values: draft.values }) };
  }

  function send(res, change) {
    res.write(`id: ${change.rev}\ndata: ${JSON.stringify(change)}\n\n`);
  }

  return {
    get draft() { return draft; },
    update,
    route,
    query: queryRoute(() => [stored()]),
    // What a site reads: PAGE_QUERY over the draft (the dev server never publishes), as the reader renders it.
    reader: async () => pageSection(await runQuery([stored()], PAGE_QUERY, { id: PUBLISHED_ID }, 'drafts')),
    // Replay the gap between loading the draft and subscribing, including EventSource reconnects.
    listen(res, after) {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
      res.flushHeaders();
      clients.add(res);
      res.on('close', () => clients.delete(res));
      for (const change of changes) if (Number(change.rev) > Number(after)) send(res, change);
    },
    close() { for (const res of clients) res.end(); },
  };
}
