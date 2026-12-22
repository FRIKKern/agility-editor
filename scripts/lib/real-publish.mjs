// The editor's handle, the pages and the comparisons that scripts/real-publish.mjs uses on a real Barkpark.
import assert from 'node:assert/strict';
import { barkparkDraft } from '../../src/chrome/barkpark-draft.js';
import { dataset, edited, editor, page, publisher, refusal, row } from './real-barkpark.mjs';

const { BARKPARK_API: api = '', BARKPARK_VERSION = '' } = process.env;
export const version = BARKPARK_VERSION;
if (!['next', 'in-use'].includes(version)) {
  console.error('Set BARKPARK_VERSION to next or in-use.');
  process.exit(2);
}
const [, workspace, project] = /^\/w\/([^/]+)\/p\/([^/]+)\/v1\/?$/.exec(new URL(api).pathname) ?? [];
/** @type {Map<string, any>} one answer of each kind, for the record */ export const answers = new Map();
/** @type {string[]} */ export const codes = [];
/** How many refusals had the published page compared. */ export const compared = { count: 0 };

/** The editor's handle on a page, with a record of what it sends. `wire.on` may step in at a publish.
 * @param {string} id */
export function handle(id, key = publisher, type = 'page') {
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
export async function refused(id, run, type = 'page') {
  const before = JSON.stringify(await row(id, type)), error = await refusal(run());
  assert.equal(JSON.stringify(await row(id, type)), before, 'refused, but the published page is not the same');
  compared.count += 1;
  return error;
}
/** A published page with a saved draft of it, opened with this key. */
export async function drafted(text = 'New words', key = publisher) {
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

/** Text without the keys and the review codes. @param {any} value */
export function clean(value) {
  let text = String(value);
  for (const secret of [editor, publisher, ...codes]) text = text.replaceAll(secret, '***');
  return text;
}
