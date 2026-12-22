// Publishing a page, in two presses that the author makes.
//
// 1. A review: Barkpark says what readers have now and what it would publish, and stores nothing. It must be about the
//    very version on the screen, and what would be published must be what the author sees. Barkpark gives the review a
//    code, which stays in here.
// 2. The publish: one request with that code and that version. Barkpark refuses it when the draft or the published page
//    has changed since, and when the author has no right to publish.
//
// Without a review nothing is ever sent, so a server that can't give one can't be published to from here. A review is
// good for one publish. After a publish without an answer, both rows are read before anything is sent again.
//
// `standing` is the one place that decides what is known about the last publish, and every sentence starts with it.
import {
  NO_DRAFTS, NOTHING, publishError, reviewError, said, SAY, starterRefusal, stopped, UNKNOWN,
} from './barkpark-publish-answer.js';
import { publishWrite } from './barkpark-publish-write.js';
import { isRecord, isText, reviewIn, sameAsStored, samePublished, shownOf } from './barkpark-published.js';
import { asSent } from './barkpark-write.js';

/** @typedef {import('./barkpark-draft.js').Draft} Draft */
/** @typedef {import('../core/save-findings.js').SentPage} SentPage */
/** @typedef {import('./barkpark-published.js').Version} Version */
/** What readers have and what they would get. `first`: readers can't see the page now. `replaced`: someone else
 * published since this page was opened here, so theirs is what would be replaced.
 * @typedef {{ first: boolean, replaced: boolean, before: Version | null, after: Version }} Review */
/** `unsure`: sent, and not known to have been refused. `lost`: the page has changed since, so it will never be known.
 * `over`: can't be published any more. `done`: the published page.
 * @typedef {{ draft: Draft, sent: SentPage, code: string, base: string | null, after: Version, unsure?: boolean,
 *   over?: boolean, lost?: boolean, done?: Draft, sending?: Promise<Draft> }} Record_ */

/** @param {{ routes: import('./barkpark-publish-write.js').PublishRoutes, contentOf: (draft: Draft) => SentPage,
 *   read: (signal?: AbortSignal) => Promise<Draft>, check: () => void, opened: (page: Draft) => void,
 *   reach: (url: string, signal: AbortSignal | undefined, body: string | undefined, change: boolean)
 *     => Promise<{ response: Response, data: any }> }} store */
export function publishing({ routes, contentOf, read, check, opened, reach }) {
  /** @type {WeakMap<object, Record_>} */ const records = new WeakMap();
  /** The newest review. An older one can't be published. @type {Record_ | undefined} */ let latest;
  /** The published version this editor last saw. Undefined when it opened a draft and hasn't asked.
   * @type {string | null | undefined} */
  let base;
  let noDrafts = false;

  /** What is known about publishing this version. Not known: it was sent and nobody has answered, or the page has
   * changed since, so that nobody can say whether it was there in between.
   * @param {Draft} draft @returns {import('./barkpark-publish-answer.js').Standing} */
  function standing(draft) {
    if (!latest || ![latest.draft.rev, latest.done?.rev].includes(draft.rev)) return 'not published';
    return latest.done ? 'published' : latest.unsure || latest.lost ? 'unknown' : 'not published';
  }
  /** The error for the author: what is known, and what to do.
   * @param {Draft} draft @param {import('./barkpark-publish-answer.js').Refusal} refusal */
  const refuse = (draft, { reason, what, more }) => stopped(reason, said(standing(draft), what), more);
  /** @param {Draft} draft @param {any} [error] */
  const unanswered = (draft, error) =>
    refuse(draft, { ...UNKNOWN, more: { ...UNKNOWN.more, cause: error?.cause } });
  /** The page has changed since a publish without an answer. @param {Draft} draft */
  const lost = (draft) => latest?.draft.rev === draft.rev && Boolean(latest.lost);

  /** @param {Draft} draft @param {AbortSignal} [signal] @returns {Promise<Review>} */
  async function review(draft, signal) {
    check();
    if ((await settle(draft, signal)).draft === false) {
      throw stopped('nothing', noDrafts ? NO_DRAFTS : NOTHING);
    }
    const no = (/** @type {import('./barkpark-publish-answer.js').Reason} */ reason, /** @type {string} */ what,
      /** @type {object} */ more = undefined) => refuse(draft, { reason, what, more });
    if (lost(draft)) throw no('changed', SAY.reload);
    // Never sent anywhere, or the answer couldn't be had. What the host itself says is left as it is.
    const away = (/** @type {any} */ error) =>
      'unconfirmed' in error ? no('failed', error.message, { cause: error.cause }) : error;
    const sent = asSent(contentOf(draft));
    const { response, data } = await reach(routes.reviewUrl, signal, publishWrite(routes, routes.reviewUrl), false)
      .catch((error) => { throw away(error); });
    if (response.status === 404) {
      // The same answer from a server without reviews and for a page without a draft.
      const now = await read(signal).catch((error) => { throw no('failed', error.message, { cause: error.cause }); });
      throw now.draft && now.rev === draft.rev ? no('unsupported', SAY.unsupported)
        : no('changed', SAY.changed, { rev: now.rev });
    }
    const refused = reviewError(response, data);
    if (refused) throw refuse(draft, refused);
    const answer = reviewIn(data, routes.id);
    if (!answer) throw no('failed', SAY.unread);
    const { before, result, code, draftRevision, publishedRevision } = answer;
    if (draftRevision !== draft.rev) throw no('changed', SAY.changed, { rev: draftRevision });
    if (!samePublished(sent, shownOf(result))) throw no('changed', SAY.different);
    if (before && before.title === result.title && samePublished(before.content, result.content)) {
      throw stopped('nothing', NOTHING);
    }
    const replaced = before !== null && base !== undefined && base !== publishedRevision;
    const seen = Object.freeze({ first: before === null, replaced, before, after: result });
    if (base === undefined) base = publishedRevision;
    // A publish of this version that had no answer may still arrive, whatever has been reviewed since.
    const unsure = latest?.draft.rev === draft.rev && latest.unsure;
    latest = { draft, sent, code, base: publishedRevision, after: structuredClone(result), unsure };
    records.set(seen, latest);
    return seen;
  }

  /** The page once `record` is published as `rev`. @param {Record_} record @param {string} rev */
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
    const { response, data } = await reach(routes.rowsUrl, signal, undefined, false)
      .catch((error) => { throw unanswered(record.draft, error); });
    const rows = response.ok ? data?.result : undefined;
    if (!Array.isArray(rows) || !rows.every(isRecord)) throw unanswered(record.draft);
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
  /** Whether this version was sent. @param {Draft} draft */
  const unsettled = (draft) => latest !== undefined && draft.draft !== false && latest.draft.rev === draft.rev
    && Boolean(latest.unsure || latest.sending || latest.done);
  /** The page `draft` has become, when an unanswered publish of it worked; else `draft`.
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
    const { draft } = record, before = record.unsure;
    const gone = () => refuse(draft, { reason: 'changed', what: SAY.reload });
    if (before) {
      const found = await ask(record, signal);
      if (found === 'landed') return record.done;
      if (found === 'changed') throw gone();
    }
    signal?.throwIfAborted();
    const body = publishWrite(routes, routes.publishUrl, draft.rev, record.code);
    // From here it may have worked, also when the caller has gone, until Barkpark says no.
    record.unsure = true;
    const { response, data } = await reach(routes.publishUrl, signal, body, true).catch((error) => {
      if (error.unconfirmed) throw unanswered(draft, error);
      record.unsure = before;
      throw error;
    });
    const [stored, ...more] = response.ok && Array.isArray(data?.results) ? data.results : [];
    const rev = stored?.document?._rev ?? stored?.rev;
    if (!more.length && stored?.id === routes.id && stored.operation === 'publish' && isText(rev)) {
      return landed(record, rev);
    }
    const refused = publishError(response, data, record.sent) ?? UNKNOWN;
    if (refused.reason === 'unconfirmed') throw refuse(draft, refused);
    // This one was refused. One before it, without an answer, may have arrived after it was asked about.
    record.unsure = before;
    const found = before ? await ask(record, signal) : undefined;
    if (found === 'landed') return record.done;
    if (found === 'changed') throw gone();
    if (refused.reason === 'outdated') {
      // Both carried the same review, so neither can be taken any more.
      record.unsure = false;
      record.over = true;
    }
    throw refuse(draft, refused);
  }

  /** Publishes what `seen` showed, once. The same review twice at a time is one publish, and both get its answer.
   * @param {Draft} draft the page on the screen @param {unknown} seen @param {AbortSignal} [signal]
   * @returns {Promise<Draft>} the published page, as the page to go on from */
  async function publish(draft, seen, signal) {
    check();
    const record = seen !== null && typeof seen === 'object' ? records.get(seen) : undefined;
    if (!record) throw refuse(draft, { reason: 'outdated', what: SAY.notReviewed });
    if (record.lost) throw refuse(draft, { reason: 'changed', what: SAY.reload });
    if (record.sending) return record.sending;
    if (record.done && [record.done.rev, record.draft.rev].includes(draft.rev)) return record.done;
    const same = record === latest && !record.over && draft.rev === record.draft.rev && draft.draft !== false;
    if (!same || !samePublished(asSent(contentOf(draft)), record.sent)) {
      throw refuse(draft, { reason: 'outdated', what: SAY.outdated });
    }
    const starters = starterRefusal(contentOf(draft));
    if (starters) throw refuse(draft, starters);
    record.sending = send(record, signal).finally(() => { record.sending = undefined; });
    return record.sending;
  }

  return { review, publish, settle, unsettled, standing, lost, refuse,
    get noDrafts() { return noDrafts; },
    /** A save showed that this type has no drafts. */
    live() { noDrafts = true; },
    /** Before a load: what became of the last publish. @param {AbortSignal} [signal] */
    async asked(signal) { if (latest) await settle(latest.draft, signal).catch(() => {}); },
    /** The page was loaded, so what it holds is known again. @param {Draft} page */
    loaded(page) {
      if (page.draft === false) base = page.rev;
      if (latest?.lost) latest = undefined;
    } };
}
