// Publishing a page, in two presses that the author makes.
//
// 1. A review: Barkpark says what readers have now and what they would get, and stores nothing. It must be about the
//    very version on the screen, and what would be published must be what the author sees. Barkpark gives the review a
//    code, which stays in here.
// 2. The publish: one request with that code and that version. Barkpark refuses it when the draft or the published page
//    has changed since, and when the author has no right to publish.
//
// Without a review nothing is ever sent, so a server that can't give one can't be published to from here. A review is
// good for one publish. After a publish without an answer, both rows are read before anything is sent again.
import { changed, publishError, reviewError, SAY, stopped, unclear } from './barkpark-publish-answer.js';
import { publishWrite } from './barkpark-publish-write.js';
import { isRecord, isVersion, sameAsStored, samePublished, shownOf } from './barkpark-published.js';
import { asSent } from './barkpark-write.js';
import { publishChanges } from './publish-changes.js';

/** @typedef {import('./barkpark-draft.js').Draft} Draft */
/** @typedef {import('../core/save-findings.js').SentPage} SentPage */
/** @typedef {import('./barkpark-published.js').Version} Version */
/** What readers have and what they would get. `first`: readers can't see the page now. `replaced`: someone else
 * published since this page was opened here, so theirs is what would be replaced. `changes` leaves nothing out.
 * @typedef {{ first: boolean, replaced: boolean, changes: import('./publish-changes.js').Change[],
 *   before: Version | null, after: Version }} Review */
/** @typedef {{ draft: Draft, sent: SentPage, code: string, base: string | null, after: Version, unsure?: boolean,
 *   over?: boolean, lost?: boolean, done?: Draft, sending?: Promise<Draft> }} Record_ */

const isText = (/** @type {unknown} */ value) => typeof value === 'string' && value !== '';

/** @param {{ routes: import('./barkpark-publish-write.js').PublishRoutes, contentOf: (draft: Draft) => SentPage,
 *   load: (signal?: AbortSignal) => Promise<Draft>, check: () => void, opened: (page: Draft) => void,
 *   reach: (url: string, signal: AbortSignal | undefined, body: string | undefined, change: boolean)
 *     => Promise<{ response: Response, data: any }> }} store */
export function publishing({ routes, contentOf, load, check, opened, reach }) {
  /** @type {WeakMap<object, Record_>} */ const records = new WeakMap();
  /** The newest review. An older one can't be published. @type {Record_ | undefined} */ let latest;
  /** The published version this editor last saw. Undefined when it opened a draft and hasn't asked.
   * @type {string | null | undefined} */
  let base;
  let noDrafts = false;

  /** @param {Draft} draft @param {AbortSignal} [signal] @returns {Promise<Review>} */
  async function review(draft, signal) {
    check();
    if ((await settle(draft, signal)).draft === false) {
      throw stopped('nothing', noDrafts ? SAY.noDrafts : SAY.nothing);
    }
    if (latest?.lost && latest.draft.rev === draft.rev) throw unclear();
    const sent = asSent(contentOf(draft));
    const { response, data } = await reach(routes.reviewUrl, signal, publishWrite(routes, routes.reviewUrl), false)
      .catch((error) => { throw failedToReach(error); });
    if (response.status === 404) {
      // The same answer from a server without reviews and for a page without a draft.
      const now = await load(signal).catch((error) => {
        throw stopped('failed', `${error.message} Nothing was published.`, { cause: error.cause });
      });
      throw now.draft && now.rev === draft.rev ? stopped('unsupported', SAY.unsupported) : changed(now.rev);
    }
    const refused = reviewError(response, data);
    if (refused) throw refused;
    const { before, result, review: code, draftRevision, publishedRevision = null } = data ?? {};
    const known = isRecord(data) && data.id === routes.id && data.type === 'page' && isText(draftRevision)
      && isText(code) && isVersion(result) && (before === null ? publishedRevision === null
        : isVersion(before) && isText(publishedRevision));
    if (!known || (data.publicId ?? routes.id) !== routes.id) throw stopped('failed', SAY.unread);
    if (draftRevision !== draft.rev) throw changed(draftRevision);
    if (!samePublished(sent, shownOf(result))) throw stopped('changed', SAY.different);
    const changes = publishChanges(before, result);
    if (!changes) throw stopped('failed', SAY.undrawn);
    if (!changes.length) throw stopped('nothing', SAY.nothing);
    const replaced = before !== null && base !== undefined && base !== publishedRevision;
    const seen = Object.freeze({ first: before === null, replaced, changes, before, after: result });
    if (base === undefined) base = publishedRevision;
    // A publish of this version that had no answer may still arrive, whatever has been reviewed since.
    const unsure = latest?.draft.rev === draft.rev && latest.unsure;
    latest = { draft, sent, code, base: publishedRevision, after: structuredClone(result), unsure };
    records.set(seen, latest);
    return seen;
  }

  /** @param {any} error */
  function failedToReach(error) {
    if (!('unconfirmed' in error)) return error;
    return stopped('failed', `${error.message} Nothing was published.`, { cause: error.cause });
  }
  /** The page as it is when `record` has been published as `rev`. @param {Record_} record @param {string} rev */
  function landed(record, rev) {
    const page = { ...record.draft, draft: false, rev, toFix: undefined };
    opened(page);
    base = rev;
    record.unsure = false;
    record.done = page;
    return page;
  }
  /** What became of a publish that had no answer. Reads once and sends nothing.
   * @param {Record_} record @param {AbortSignal} [signal] @returns {Promise<'landed' | 'waiting' | 'changed'>} */
  async function ask(record, signal) {
    const unsure = (/** @type {any} */ error) =>
      stopped('unconfirmed', SAY.unconfirmed, { cause: error?.cause, unconfirmed: true });
    const { response, data } = await reach(routes.rowsUrl, signal, undefined, false)
      .catch((error) => { throw unsure(error); });
    const rows = response.ok ? data?.result : undefined;
    if (!Array.isArray(rows) || !rows.every(isRecord)) throw unsure(undefined);
    const [page, draft] = [routes.id, routes.draftId].map((id) => rows.find((row) => row._id === id));
    if (page && page._rev !== record.base && isText(page._rev)) {
      if (sameAsStored(page, record.after)) {
        landed(record, page._rev);
        return 'landed';
      }
    }
    if (draft?._rev === record.draft.rev && (page?._rev ?? null) === record.base) return 'waiting';
    record.unsure = false;
    record.over = record.lost = true;
    return 'changed';
  }
  /** Whether this version was sent to be published, or is on its way. @param {Draft} draft */
  const unsettled = (draft) => latest !== undefined && draft.draft !== false && latest.draft.rev === draft.rev
    && Boolean(latest.unsure || latest.sending || latest.done);
  /** The page `draft` has become, when a publish of it without an answer turns out to have worked; else `draft`.
   * @param {Draft} draft @param {AbortSignal} [signal] @returns {Promise<Draft>} */
  async function settle(draft, signal) {
    const record = latest;
    if (!unsettled(draft)) return draft;
    if (record.sending) await record.sending.catch(() => {});
    if (record.unsure) await ask(record, signal);
    return record.done ? { ...draft, draft: false, rev: record.done.rev } : draft;
  }

  /** @param {Record_} record @param {AbortSignal} [signal] @returns {Promise<Draft>} */
  async function send(record, signal) {
    const again = record.unsure;
    if (again) {
      const found = await ask(record, signal);
      if (found === 'landed') return record.done;
      if (found === 'changed') throw unclear();
    }
    signal?.throwIfAborted();
    const body = publishWrite(routes, routes.publishUrl, record.draft.rev, record.code);
    // Until there is an answer it may have worked, also for a caller that has stopped listening.
    const { response, data } = await reach(routes.publishUrl, signal, body, true).catch((error) => {
      if (!error.unconfirmed) throw error;
      record.unsure = true;
      throw stopped('unconfirmed', SAY.unconfirmed, { cause: error.cause, unconfirmed: true });
    });
    const refused = publishError(response, data, record.sent);
    const [stored, ...more] = !refused && Array.isArray(data?.results) ? data.results : [];
    const rev = stored?.document?._rev ?? stored?.rev;
    if (!refused && !more.length && stored?.id === routes.id && stored.operation === 'publish' && isText(rev)) {
      return landed(record, rev);
    }
    if (!refused || refused.unconfirmed) {
      record.unsure = true;
      throw refused ?? stopped('unconfirmed', SAY.unconfirmed, { unconfirmed: true });
    }
    // The one before this may have arrived after it was asked about. Then the refusal is about a page that is public.
    const found = again ? await ask(record, signal) : undefined;
    if (found === 'landed') return record.done;
    if (found === 'changed') throw unclear();
    if (refused.reason === 'outdated') { record.unsure = false; record.over = true; }
    throw refused;
  }

  /** Publishes what `seen` showed, once. The same review twice at a time is one publish, and both get its answer.
   * @param {Draft} draft the page on the screen @param {unknown} seen @param {AbortSignal} [signal]
   * @returns {Promise<Draft>} the published page, as the page to go on from */
  async function publish(draft, seen, signal) {
    check();
    const record = seen !== null && typeof seen === 'object' ? records.get(seen) : undefined;
    if (!record) throw stopped('outdated', SAY.notReviewed);
    if (record.lost) throw unclear();
    if (record.sending) return record.sending;
    if (record.done && [record.done.rev, record.draft.rev].includes(draft.rev)) return record.done;
    const same = record === latest && !record.over && draft.rev === record.draft.rev && draft.draft !== false;
    if (!same || !samePublished(asSent(contentOf(draft)), record.sent)) throw stopped('outdated', SAY.outdated);
    record.sending = send(record, signal).finally(() => { record.sending = undefined; });
    return record.sending;
  }

  return { review, publish, settle, unsettled,
    get noDrafts() { return noDrafts; },
    /** Whether the page has changed since a publish that nobody confirmed. @param {Draft} draft */
    lost: (draft) => latest !== undefined && latest.draft.rev === draft.rev && Boolean(latest.lost),
    /** Whether what this review showed has been published. @param {object} seen */
    settled: (seen) => Boolean(records.get(seen)?.done),
    /** Whether nobody knows if this version was published. @param {Draft} draft */
    unsure: (draft) => latest !== undefined && latest.draft.rev === draft.rev && Boolean(latest.unsure),
    /** A save showed that this type has no drafts. */
    live() { noDrafts = true; },
    /** A published page that was read. @param {Draft} page */
    saw(page) { base = page.rev; } };
}
