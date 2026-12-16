// GROQ over the dev server's documents, on Barkpark's query URL, so a site pointed at the dev server reads its page
// as it will from Barkpark (docs/PAGE-SHAPE.md). groq-js evaluates; Barkpark's own engine passes the same suite.
import { evaluate, parse } from 'groq-js';

/** `/v1/...` or a dated `/v2025-02-19/...` API version, as Sanity's clients send it. */
export const QUERY_PATH = /^\/v(?:1|\d{4}-\d{2}-\d{2})\/data\/query\/([\w-]+)$/;

export class QueryError extends Error {
  /** @param {number} status @param {string} type @param {string} message */
  constructor(status, type, message) {
    super(message);
    this.status = status;
    this.type = type;
  }
}

const DRAFT = 'drafts.';
const PERSPECTIVES = { published: 'published', drafts: 'drafts', previewDrafts: 'drafts', raw: 'raw' };

/**
 * The documents a perspective sees, as Barkpark lays them out: `published` (the default) leaves drafts out, `drafts`
 * lays each draft over its published twin (`_id` published, `_originalId` the one read), `raw` is every document.
 * @param {{ _id: string }[]} docs @param {string | null | undefined} perspective
 */
export function perspectiveDocs(docs, perspective) {
  const view = PERSPECTIVES[perspective ?? 'published'];
  if (!Object.hasOwn(PERSPECTIVES, perspective ?? 'published'))
    throw new QueryError(400, 'invalidPerspective', 'perspective is published, drafts or raw.');
  if (view === 'raw') return docs;
  const published = docs.filter(({ _id }) => !_id.startsWith(DRAFT));
  if (view === 'published') return published;
  const byId = new Map(published.map((doc) => [doc._id, { ...doc, _originalId: doc._id }]));
  for (const doc of docs) {
    if (!doc._id.startsWith(DRAFT)) continue;
    const id = doc._id.slice(DRAFT.length);
    byId.set(id, { ...doc, _id: id, _originalId: doc._id });
  }
  return [...byId.values()];
}

/**
 * Runs one GROQ query over the documents a perspective sees. A query that does not parse is a 400
 * (`queryParseError`); one that fails while it runs is a 422 (`queryEvaluationError`).
 * @param {{ _id: string }[]} docs @param {string} query @param {Record<string, unknown>} [params]
 * @param {string | null} [perspective]
 */
export async function runQuery(docs, query, params = {}, perspective = undefined) {
  const dataset = perspectiveDocs(docs, perspective);
  if (typeof query !== 'string' || !query.trim()) throw new QueryError(400, 'queryParseError', 'query is missing.');
  let tree;
  try { tree = parse(query, { params }); } catch (error) {
    throw new QueryError(400, 'queryParseError', String(error?.message ?? error));
  }
  try { return await (await evaluate(tree, { dataset, params })).get(); } catch (error) {
    throw new QueryError(422, 'queryEvaluationError', String(error?.message ?? error));
  }
}

/** The query and its parameters from a GET (`?query=…&$name=<JSON>`) or a POST body (`{ query, params }`).
 * @param {URLSearchParams} search @param {any} [body] */
export function readQuery(search, body = undefined) {
  if (body !== undefined) {
    const params = body?.params ?? {};
    if (params === null || typeof params !== 'object' || Array.isArray(params))
      throw new QueryError(400, 'queryParseError', 'params is an object.');
    return { query: body?.query, params };
  }
  /** @type {Record<string, unknown>} */
  const params = {};
  for (const [key, value] of search) {
    if (!key.startsWith('$')) continue;
    try { params[key.slice(1)] = JSON.parse(value); } catch {
      throw new QueryError(400, 'queryParseError', `${key} is not JSON.`);
    }
  }
  return { query: search.get('query'), params };
}

/** The response Barkpark sends for a query: `{ query, result, ms }`, or its error fields.
 * @param {() => { _id: string }[]} docs read at each request, so a query sees the latest save */
export function queryRoute(docs) {
  return async (/** @type {URLSearchParams} */ search, body, json) => {
    const started = performance.now();
    try {
      const { query, params } = readQuery(search, body);
      const result = await runQuery(docs(), query, params, search.get('perspective'));
      return json(200, { query, result, ms: Math.round(performance.now() - started) });
    } catch (error) {
      if (!(error instanceof QueryError)) throw error;
      const { status, type, message } = error;
      return json(status, { error: { code: type, message }, statusCode: status, type, message, description: message });
    }
  };
}
