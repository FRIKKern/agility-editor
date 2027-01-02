import { NEVER, NO } from '../canvas/refused-text.js';
import { acceptBatch, copyFieldRevs, createOutbox, errorDetail } from './commit.js';
import { lateAnswers, OWN_BOX } from './late-answer.js';
import { refusedSaid, unansweredSaid } from './move-said.js';
import { createSettling } from './settling.js';

/** `section`: the one that advice in `text` was worked out from, when it holds for that layout only.
 * @typedef {(text: string, how?: import('../chrome/said-fit.js').Fewer & {
 *   section?: import('../model/types.js').Section, stale?: boolean, quiet?: boolean, over?: string,
 *   aside?: boolean }) => void} SayNote
 * `stale`: it stands until the page is drawn again (key-note.js, `sayStale`). `quiet`: it isn't read out. `over`: a
 * late answer. It takes the place of just these words. Where others stand by then, or none, it is only read out. The
 * same words again are put back where none stand. `aside`: it takes no words away that still wait. */
/** @typedef {{ getFrame: () => string, isReadOnly: () => boolean, requiresAccept?: () => boolean,
 *   editor?: HTMLElement,
 *   getContract?: () => string, getFields?: () => import('../model/bound-display.js').FieldTitles,
 *   getValues?: () => Record<string, unknown> | undefined,
 *   onPreview?: (section: import('../model/types.js').Section, frame: string, ids: string[]) => void,
 *   hasFocus?: () => boolean, canFocus?: () => boolean, onRender: () => void, onSyncChrome: () => void,
 *   onSyncSelection: () => void, onFocusSelected: (reveal?: boolean) => void, onSay?: SayNote,
 *   onStep?: (done: boolean) => void,
 *   onEmit: (name: string, detail: object) => void }} ControllerHost
 * `onStep`: an Undo, a Redo or somebody else's step is about to be drawn, or one that was on its way isn't coming. */

/** Said when the page can't be drawn. It promises nothing of the words: only an app knows if it has saved them. */
export const STALE = 'Something went wrong. What you see here may be out of date.';

/** The page couldn't be drawn. That must not stop the step it was drawn for, so the error goes where uncaught ones do,
 * and each of `tell` is tried by itself. @param {unknown} error @param {(() => void)[]} tell */
export function drawFailed(error, ...tell) {
  if (typeof reportError === 'function') reportError(error);
  else console.error(error);
  for (const each of tell) {
    try { each(); } catch (another) { console.error(another); }
  }
}

/** How long a move may wait for its answer once a save has ended, or the app has given a new revision, in ms. */
const HELD = 10_000;

/** Draws the page. If it can't be drawn, the author is told, and the step goes on to whoever saves it.
 * @param {ControllerHost} host */
export function draw(host) {
  try { host.onRender(); } catch (error) {
    drawFailed(error, () => host.onSyncChrome(), () => host.onSay?.(STALE, { stale: true }));
  }
}

/** @param {ControllerHost} host @param {() => number} epoch @param {ControllerHost['onEmit']} emit
 * @param {(failed: boolean) => void} settled */
export function createSubmission(host, epoch, emit, settled) {
  /** `move`: the name of a move or a new size. While it waited, a save ended (`over`: tells of it) or the app gave new
   * revisions: `held`, which `set` takes, and `fields`. `take`: takes them, `timer`: gives the move up. `missed`: it is
   * given up, but its answer is still heard. What `turns` was then. `late`: puts it in after that.
   * @typedef {{ abort?: (() => any) | null, text?: (reason: string) => void, move?: string, held?: string,
   *   take?: () => void, over?: () => void, set?: (rev: string) => void, fields?: ReturnType<typeof copyFieldRevs>,
   *   timer?: ReturnType<typeof setTimeout>, missed?: number, told?: string, ids?: string[],
   *   late?: import('./late-answer.js').Late | null }} Pending */
  /** @type {Pending | null} */ let pending = null;
  /** @type {Parameters<typeof acceptBatch>[0]} */ let accept = null;
  // Enter opens the next draft immediately. Its commit can wait for the standalone write
  // that saved the preceding words, using that write's new revision.
  /** @type {{ promise: Promise<boolean>, finish: (ok: boolean) => void } | null} */
  let writing = null;
  function finishWriting(failed) {
    writing?.finish(!failed);
    writing = null;
  }
  const steps = createSettling(), tell = createOutbox(emit, epoch);
  /** @type {typeof tell} */ const settle = (at, body) => steps.during(() => tell(at, body));
  const core = () => host.getContract?.() === '0.2';
  let fields = copyFieldRevs({});
  /** How many times the revisions have been new. */ let turns = 0;
  /** A move is lost: it is said, whatever else happens. @param {string} label @param {string} [more] what went with it
   * @param {typeof refusedSaid} [said] */
  function lost(label, more = '', said = refusedSaid) {
    const [no, short] = said(label).map((words) => [words, more].filter(Boolean).join(' '));
    host.onSay?.(no, { short, beside: true, aside: true });
    return no;
  }
  /** The move that waits is given up. The block is shown where it is. @param {Pending} req
   * @param {boolean} [silent] the app hasn't answered. It still can. @param {typeof refusedSaid} [said] */
  function giveUp(req, silent = false, said = silent ? unansweredSaid : refusedSaid) {
    const more = request.clear(true);
    if (!req.move) return;
    if (silent) req.missed = turns;
    req.told = lost(req.move, more, said);
  }
  /** A move that waits keeps the revisions it was sent with. What the app gives meanwhile is taken when it ends without
   * going in. Whether `req` is one. @param {Pending | null} req @returns {req is Pending} */
  function hold(req) {
    if (!req?.move || !core()) return false;
    req.timer ??= setTimeout(() => { if (pending === req) giveUp(req, true); }, HELD);
    req.take ??= () => {
      if (req.held !== undefined) req.set?.(req.held);
      if (req.fields) fields = req.fields;
      if (req.over) queueMicrotask(req.over);
    };
    return true;
  }
  const answers = lateAnswers(host, epoch, settle, {
    get busy() { return pending !== null; }, get turns() { return turns; }, set turns(n) { turns = n; },
    get fields() { return fields; }, set fields(next) { fields = next; },
    get saves() { return request.saves; }, lost,
  });
  /** Whether the last refusal is for good (core-ops.js, checkValue). */ let never = false;
  const request = {
    /** Whether the app saves the page itself (save-turns.js). */ saves: false,
    get accept() { return accept; },
    set accept(fn) { accept = typeof fn === 'function' ? fn : null; },
    get fieldRevs() { return structuredClone(fields); },
    set fieldRevs(value) {
      const next = copyFieldRevs(value);
      if (hold(pending)) { pending.fields = next; return; }
      turns += 1;
      const replacing = core() && pending !== null;
      if (replacing) this.clear(true);
      fields = next;
      if (replacing) host.onSyncChrome();
    },
    local: () => !core() && !accept && !host.requiresAccept?.(),
    busy: () => pending !== null,
    /** What moves and waits for an answer, or ''. */ get moving() { return pending?.move ?? ''; },
    /** The revision that waits with it. */ get held() { return pending?.over && pending.held; },
    lost,
    /** Whether the revision becomes `rev` now. `over`: a save or a publish ended with it. Without that the app gave it,
     * as when somebody else has saved. A move that still waits for the app then keeps the one it was sent with, and
     * `set` takes `rev` when the move ends without going in. An app that never answers holds nothing up for long.
     * @param {string} rev @param {(() => void) | undefined} over @param {(rev: string) => void} set */
    turn(rev, over, set) {
      const req = pending;
      if (req && req.held === rev) return false;
      if (hold(req)) {
        Object.assign(req, { held: rev, set, over: over ?? req.over, fields: undefined });
        return false;
      }
      turns += 1;
      if (core()) request.clear(true);
      return true;
    },
    core, settle, steps,
    error(err, code) {
      const detail = errorDetail(err, code, core());
      never = 'technical' in detail;
      return detail;
    },
    /** Tells `target` and the app of a step that isn't taken. @param {import('./commit.js').FocusPlan | null} target
     * @returns {(emit: import('./commit.js').PostEvent, err: unknown, code: string) => void} */
    rejects(target) {
      const app = !request.local();
      return (emit, err, code) => {
        const detail = request.error(err, code);
        target?.report(detail);
        if (!target?.after || app) emit('error', detail);
      };
    },
    /** Why a text that was just refused wasn't taken. */
    refusal() {
      const why = never ? NEVER : NO;
      never = false;
      return why;
    },
    seed(value) {
      let next;
      try { next = copyFieldRevs(core() ? value ?? {} : {}); }
      catch (err) { emit('error', errorDetail(err, 'invalid-section', true)); return false; }
      this.clear();
      fields = next;
      return true;
    },
    // A pending inline edit keeps its box until the server decides. Rejection leaves the draft editable.
    finishWriting,
    get writing() { return writing?.promise; },
    textResult(insert = false) {
      const req = pending;
      if (!req && insert && this.local() && host.isReadOnly()) {
        let finish;
        const promise = new Promise(resolve => { finish = resolve; });
        writing = { promise, finish };
      }
      if (!req) return '';
      return new Promise(/** @param {(reason: string) => void} resolve */ (resolve) => { req.text = resolve; });
    },
    clear(abort = false) {
      finishWriting(true);
      const req = pending;
      pending = null;
      fields = {};
      clearTimeout(req?.timer);
      req?.take?.();
      req?.text?.('the document was replaced');
      steps.end(false);
      queueMicrotask(answers.next);
      if (abort && req) {
        const more = req.abort?.() ?? '';
        // A block in the hand is let go (when-answered.js).
        host.editor?.dispatchEvent(new Event('bp-agility:given-up'));
        settled(true);
        return more;
      }
      return '';
    },
    /** @param {any[]} ops @param {string} rev
     * @param {(post: import('./commit.js').PostEvent, rev: string) => void} onAccepted
     * @param {(post: import('./commit.js').PostEvent, err: unknown) => void} onRejected
     * @param {Pending['abort']} [abort] what went with it, in words @param {string} [move] its name, if it is a move or
     * a new size @param {Pending['late']} [putLate] */
    submit(ops, rev, onAccepted, onRejected, abort = null, move = '', putLate = null) {
      const at = epoch();
      never = false;
      /** @type {Pending} */ const req = { abort, move, late: putLate, ids: ops.map((o) => o.id ?? o.afterId) };
      pending = req;
      const live = () => at === epoch() && pending === req;
      const run = (body, failed = false) => {
        if (!live()) return;
        // A late answer isn't drawn over an app's own editor.
        if (req.take && host.editor?.querySelector(OWN_BOX))
          return giveUp(req, false, failed ? refusedSaid : answers.unseen(req));
        pending = null;
        clearTimeout(req.timer);
        steps.during(() => {
          // Before a drawing: that can send words, and they go by the new revision.
          if (failed) req.take?.();
          if (at !== epoch()) return;
          settle(at, body);
          answers.next();
          if (at === epoch()) settled(failed);
        }, !failed);
      };
      const opts = { requireAccept: host.requiresAccept?.(), ifFieldRev: core() ? fields : undefined };
      const st = acceptBatch(accept, ops, rev, opts, (next, nextFields = {}) => {
        if (req.missed !== undefined) answers.add(req, at, next, nextFields);
        else run((post) => {
          if (core()) fields = nextFields;
          turns += 1;
          answers.laid(ops);
          req.text?.('');
          onAccepted(post, next);
        });
      }, (err) => run((post) => {
        req.text?.(NO);
        onRejected(post, err);
      }, true));
      if (live()) host.onSyncChrome();
      return st.ok;
    },
  };
  return request;
}
