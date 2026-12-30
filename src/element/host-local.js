import { fieldsSaid } from '../chrome/fields-said.js';
import { NEVER, NO } from '../canvas/refused-text.js';
import { acceptBatch, copyFieldRevs, createOutbox, errorDetail } from './commit.js';

/** `section`: the one that advice in `text` was worked out from, when it holds for that layout only.
 * @typedef {(text: string, how?: import('../chrome/said-fit.js').Fewer & {
 *   section?: import('../model/types.js').Section, stale?: boolean, quiet?: boolean, over?: string }) => void} SayNote
 * `stale`: it stands until the page is drawn again (key-note.js, `sayStale`). `quiet`: it isn't read out. `over`: a
 * late answer. It takes the place of just these words. Where others stand by then, or none, it is only read out. The
 * same words again are put back where none stand. */
/** @typedef {{ getFrame: () => string, isReadOnly: () => boolean, requiresAccept?: () => boolean,
 *   editor?: HTMLElement & { rev: string },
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
  /** @typedef {{ move: boolean, abort?: () => void, text?: (reason: string) => void }} Pending */
  /** @type {Pending | null} */ let pending = null;
  let cancellingMove = false;
  /** @type {Parameters<typeof acceptBatch>[0]} */ let accept = null;
  // Enter opens the next draft immediately. Its commit can wait for the standalone write
  // that saved the preceding words, using that write's new revision.
  /** @type {{ promise: Promise<boolean>, finish: (ok: boolean) => void } | null} */
  let writing = null;
  function finishWriting(failed) {
    writing?.finish(!failed);
    writing = null;
  }
  const settle = createOutbox(emit, epoch);
  const core = () => host.getContract?.() === '0.2';
  let fields = copyFieldRevs({});
  /** Whether the last refusal is for good (core-ops.js, checkValue). */ let never = false;
  return {
    get accept() { return accept; },
    set accept(fn) { accept = typeof fn === 'function' ? fn : null; },
    get fieldRevs() { return structuredClone(fields); },
    set fieldRevs(value) {
      const next = copyFieldRevs(value);
      const replacing = core() && pending !== null;
      if (replacing) this.clear(true);
      fields = next;
      if (replacing) host.onSyncChrome();
    },
    local: () => !core() && !accept && !host.requiresAccept?.(),
    busy: () => pending !== null || cancellingMove,
    core, settle,
    moving: () => !!pending?.move,
    rejectFor(target) {
      const app = !this.local();
      return (post, err, code) => {
        const detail = this.error(err, code);
        target?.report(detail);
        if (!target?.after || app) post('error', detail);
      };
    },
    error(err, code) {
      const detail = errorDetail(err, code, core());
      never = 'technical' in detail;
      return detail;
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
    revise(saved) {
      // The move can outlast our save, but the old field revisions cannot.
      if (saved && pending?.move) fields = {};
      else this.clear(true);
    },
    clear(abort = false, keepFields = false) {
      finishWriting(true);
      const req = pending;
      pending = null;
      if (!keepFields) fields = {};
      req?.text?.('the document was replaced');
      // Replacement empties the bar. Tell it afterwards, without naming anything from the old page.
      const editor = host.editor;
      if (req?.move && editor) queueMicrotask(() => fieldsSaid(editor).gone('Could not move the block.', 'move'));
      if (abort && req) {
        // Redrawing the old position can fire blur before the new revision is in place.
        cancellingMove = req.move;
        try { req.abort?.(); settled(true); } finally { cancellingMove = false; }
      }
    },
    /** @param {any[]} ops @param {string} rev
     * @param {(post: import('./commit.js').PostEvent, rev: string) => void} onAccepted
     * @param {(post: import('./commit.js').PostEvent, err: unknown) => void} onRejected */
    submit(ops, rev, onAccepted, onRejected, abort = null, move = false) {
      const at = epoch();
      never = false;
      /** @type {Pending} */ const req = { abort, move: move && core() };
      pending = req;
      const live = () => at === epoch() && pending === req;
      const run = (body, failed = false) => {
        if (!live()) return;
        pending = null;
        settle(at, body);
        if (at === epoch()) settled(failed);
      };
      const opts = { requireAccept: host.requiresAccept?.(), ifFieldRev: core() ? fields : undefined };
      const st = acceptBatch(accept, ops, rev, opts, (next, nextFields) => run((post) => {
        if (nextFields) fields = nextFields;
        req.text?.('');
        onAccepted(post, next);
      }), (err) => run((post) => {
        req.text?.(NO);
        onRejected(post, err);
      }, true));
      if (live()) host.onSyncChrome();
      return st.ok;
    },
  };
}
