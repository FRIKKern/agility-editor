import { NEVER } from '../canvas/refused-text.js';
import { acceptBatch, copyFieldRevs, createOutbox, errorDetail } from './commit.js';

/** `section`: the one that advice in `text` was worked out from, when it holds for that layout only.
 * @typedef {(text: string, how?: import('../chrome/said-fit.js').Fewer & {
 *   section?: import('../model/types.js').Section }) => void} SayNote */
/** @typedef {{ getFrame: () => string, isReadOnly: () => boolean, requiresAccept?: () => boolean,
 *   getDocument?: () => Document,
 *   getContract?: () => string, getFields?: () => import('../model/bound-display.js').FieldTitles,
 *   getValues?: () => Record<string, unknown> | undefined,
 *   onPreview?: (section: import('../model/types.js').Section, frame: string, ids: string[]) => void,
 *   hasFocus?: () => boolean, canFocus?: () => boolean, onRender: () => void, onSyncChrome: () => void,
 *   onSyncSelection: () => void, onFocusSelected: (reveal?: boolean) => void, onSay?: SayNote,
 *   onStep?: (done: boolean) => void,
 *   onEmit: (name: string, detail: object) => void }} ControllerHost
 * `onStep`: an Undo, a Redo or somebody else's step is about to be drawn, or one that was on its way isn't coming. */

/** @param {ControllerHost} host @param {() => number} epoch @param {ControllerHost['onEmit']} emit
 * @param {(failed: boolean) => void} settled */
export function createSubmission(host, epoch, emit, settled) {
  /** @typedef {{ abort?: () => void, text?: (reason: string) => void }} Pending */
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
    busy: () => pending !== null,
    core, settle,
    error(err, code) {
      const detail = errorDetail(err, code, core());
      never = 'technical' in detail;
      return detail;
    },
    /** Why a text that was just refused wasn't taken. */
    refusal() {
      const why = never ? NEVER : 'the editor refused the edit';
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
      req?.text?.('the document was replaced');
      if (abort && req) {
        req.abort?.();
        settled(true);
      }
    },
    /** @param {any[]} ops @param {string} rev
     * @param {(post: import('./commit.js').PostEvent, rev: string) => void} onAccepted
     * @param {(post: import('./commit.js').PostEvent, err: unknown) => void} onRejected */
    submit(ops, rev, onAccepted, onRejected, abort = null) {
      const at = epoch();
      never = false;
      /** @type {Pending} */ const req = { abort };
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
        req.text?.('the editor refused the edit');
        onRejected(post, err);
      }, true));
      if (live()) host.onSyncChrome();
      return st.ok;
    },
  };
}
