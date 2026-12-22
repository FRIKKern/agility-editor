import { acceptBatch, copyFieldRevs, createOutbox, errorDetail } from './commit.js';

/** `section`: the one that advice in `text` was worked out from, when it holds for that layout only.
 * @typedef {(text: string, how?: import('../chrome/said-fit.js').Fewer & {
 *   section?: import('../model/types.js').Section }) => void} SayNote */
/** @typedef {{ getFrame: () => string, isReadOnly: () => boolean, requiresAccept?: () => boolean,
 *   getDocument?: () => Document,
 *   getContract?: () => string, getFields?: () => import('../model/bound-display.js').FieldTitles,
 *   onPreview?: (section: import('../model/types.js').Section, frame: string, ids: string[]) => void,
 *   hasFocus?: () => boolean, canFocus?: () => boolean, onRender: () => void, onSyncChrome: () => void,
 *   onSyncSelection: () => void, onFocusSelected: (reveal?: boolean) => void, onSay?: SayNote,
 *   onEmit: (name: string, detail: object) => void,
 *   onAnswer?: (run: (texts?: boolean) => void) => void }} ControllerHost */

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
    error: (err, code) => errorDetail(err, code, core()),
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
      /** @type {Pending} */ const req = { abort };
      pending = req;
      const live = () => at === epoch() && pending === req;
      // An answer that comes later finds the author writing on: their boxes stay (../canvas/text-wait.js).
      let late = false;
      const run = (body, failed = false) => {
        const answer = (texts = false) => {
          if (!live()) return;
          pending = null;
          settle(at, body);
          const done = () => { if (at === epoch()) settled(failed); };
          // A text that was finished meanwhile goes before an Undo that was asked for after it.
          if (texts && !failed) setTimeout(done); else done();
        };
        if (live()) late && host.onAnswer ? host.onAnswer(answer) : answer();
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
      late = st.pending;
      if (live()) host.onSyncChrome();
      return st.ok;
    },
  };
}
