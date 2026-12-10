import { validateSection } from '../model/place.js';
import { createStack } from '../history/stack.js';
import { toggleSelection } from '../core/selection.js';
import { availableFrames, effectiveFrame } from '../canvas/grid.js';
import { closeGestureRows, createOutbox, errorDetail, tagOps } from './commit.js';
import { acceptHostBatch } from './host-local.js';
import { createKeyboardLift, handleMoveKey } from './keyboard.js';
import { applyEditorOp, checkEditorOps, createProofState, editorRev } from './proof.js';
import { stepLabel } from './step-label.js';

/** @import { Section } from '../model/types.js' */
/** @import { EditorOp } from './proof.js' */
/** @import { Deletion, PostEvent } from './commit.js' */

/** @param {{ getFrame: () => string, isReadOnly: () => boolean, requiresAccept?: () => boolean,
 *   getFields?: Parameters<typeof createKeyboardLift>[0],
 *   hasFocus?: () => boolean, canFocus?: () => boolean, onRender: () => void, onSyncChrome: () => void,
 *   onSyncSelection: () => void, onFocusSelected: () => void, onEmit: (name: string, detail: object) => void }} host */
export function createController(host) {
  /** @type {Section | null} */ let section = null;
  /** @type {string[]} */ let selected = [];
  /** @type {any[] | null} */ let capture = null;
  /** @type {((ops: any[], rev: string) => any) | null} */ let accept = null;
  let rev = editorRev();
  let pendingReq = null;
  /** @type {(() => void) | null} */ let onAbortPending = null;
  let epoch = 0, selGen = 0, lastEmittedSel = '';
  const selKey = (/** @type {string[]} */ ids) => ids.join('\0');
  const busy = () => pendingReq !== null;
  const clearRequest = () => { pendingReq = null; onAbortPending = null; };
  const emitHost = (/** @type {string} */ name, /** @type {any} */ detail) => {
    if (name === 'select' && Array.isArray(detail?.ids)) lastEmittedSel = selKey(detail.ids);
    host.onEmit(name, detail);
  };
  const settle = createOutbox(emitHost, () => epoch);
  const proof = createProofState(host.onSyncChrome, host.onEmit);
  const local = () => !accept && !host.requiresAccept?.();
  const apply = (sec, op) => {
    const res = applyEditorOp(sec, op, local(), capture !== null);
    capture?.push(op);
    return res;
  };
  let history = createStack({ apply });
  let keys = createKeyboardLift(host.getFields);

  function reset() {
    epoch += 1; selGen += 1; lastEmittedSel = '';
    proof.clear();
    history = createStack({ apply });
    keys = createKeyboardLift(host.getFields);
    clearRequest();
  }

  const activeFrame = () => effectiveFrame(section, host.getFrame());
  const selObj = (ids = selected) => (section && ids.length ? { section: section.id, ids: [...ids] } : null);
  const postSelect = (post, at, compare = true) => {
    const ids = [...selected];
    const want = () => selGen === at && (!compare || selKey(ids) !== lastEmittedSel);
    if (want()) post('select', { ids }, want);
  };

  function syncView(reqEpoch, refocus, force = false) {
    const gen = selGen;
    const focus = force || (refocus && (host.hasFocus?.() ?? true));
    host.onRender();
    if (reqEpoch !== epoch) return false;
    if (focus && selGen === gen && (force || host.canFocus?.() !== false)) host.onFocusSelected();
    return reqEpoch === epoch;
  }

  /** @param {any[]} ops @param {(post: PostEvent, rev: string) => void} onAccepted
   * @param {(post: PostEvent, err: unknown) => void} onRejected */
  function submit(ops, onAccepted, onRejected, onAbort = null) {
    const reqEpoch = epoch, req = {};
    pendingReq = req; onAbortPending = onAbort;
    const live = () => reqEpoch === epoch && pendingReq === req;
    const run = (/** @type {(post: any, arg: any) => void} */ body) => (/** @type {any} */ arg) => {
      if (!live()) return;
      clearRequest();
      settle(reqEpoch, (post) => body(post, arg));
    };
    const opts = { requireAccept: host.requiresAccept?.() };
    const st = acceptHostBatch(accept, ops, rev, opts, run(onAccepted), run(onRejected));
    if (!st.pending && pendingReq === req) clearRequest();
    else if (live()) host.onSyncChrome();
    return st.ok;
  }

  function setSelection(/** @type {string[]} */ ids) {
    const at = epoch;
    const changed = ids.length !== selected.length || ids.some((id, i) => id !== selected[i]);
    if (changed) selGen += 1;
    const mySelGen = selGen;
    selected = [...ids];
    history.select(selObj());
    if (changed && cancelLift()) host.onRender();
    else host.onSyncSelection();
    if (!changed || at !== epoch || mySelGen !== selGen) return;
    settle(at, (post) => postSelect(post, mySelGen, false));
  }

  function cancelLift() {
    if (!keys.lifted() || !section) return false;
    section = keys.finish(section, false).base;
    return true;
  }

  /** @param {Section} base @param {string} label @param {EditorOp[]} rawOps */
  function commitForward(base, label, rawOps, refocus, arrange, deletion = null) {
    if (busy()) return false;
    let plan = structuredClone(rawOps);
    const reject = (emit, err, code) => {
      if (deletion) deletion.report(errorDetail(err, code));
      else emit('error', errorDetail(err, code));
    };
    try {
      if (arrange && plan.every((op) => op.op === 'place')) plan = closeGestureRows(base, plan);
      checkEditorOps(base, plan, local());
    } catch (err) {
      reject(host.onEmit, err, 'apply-failed');
      return false;
    }
    const at = epoch, reqSel = selGen;
    const sel = selObj();
    const ops = tagOps(plan, base.id, rev);
    return submit(ops, (post, nextRev) => {
      const after = deletion ? selObj(deletion.after) : sel;
      section = history.gesture(base, label, plan, { before: sel, after }).section;
      const follow = deletion && selGen === reqSel;
      if (deletion) {
        selected = follow ? deletion.after : selected.filter((id) => id !== sel.ids[0]);
        selGen += 1;
      }
      history.select(selObj());
      rev = nextRev;
      proof.clear();
      const gen = selGen;
      if (!syncView(at, refocus, follow && deletion.focus)) return;
      if (deletion) {
        deletion.report();
        postSelect(post, gen);
      }
      post('ops', { ops: structuredClone(ops), rev: nextRev });
    }, (post, err) => {
      section = base;
      if (syncView(at, refocus)) reject(post, err, 'rejected');
    });
  }

  function dropLift(refocus = false) {
    if (!keys.lifted() || !section) return;
    const at = epoch;
    const writable = !host.isReadOnly();
    const { base, ops, label } = keys.finish(section, writable);
    section = base;
    if (!ops.length) { syncView(at, refocus); return; }
    commitForward(base, label, ops, refocus, true);
  }

  function takeHistory(/** @type {'undo' | 'redo'} */ side) {
    if (!section || host.isReadOnly() || busy()) return false;
    const at = epoch;
    dropLift();
    if (busy() || !section || epoch !== at || host.isReadOnly()) return false;
    const prev = section, captured = [], restore = history.checkpoint();
    capture = captured;
    let res;
    try { res = history[side](prev); } catch (err) {
      host.onEmit('error', errorDetail(err, 'apply-failed'));
      return false;
    } finally { capture = null; }
    if (!res) return false;
    const ops = tagOps(captured, prev.id, rev);
    const restoreHistory = () => {
      restore();
      history.select(selObj());
    };
    return submit(ops, (post, nextRev) => {
      section = res.section;
      rev = nextRev;
      proof.clear();
      if (res.selection !== undefined) {
        selected = res.selection ? [...res.selection.ids] : [];
        selGen += 1;
      }
      const gen = selGen;
      if (!syncView(at, true)) return;
      postSelect(post, gen);
      if (ops.length) post('ops', { ops: structuredClone(ops), rev: nextRev, history: side });
    }, (post, err) => {
      restoreHistory();
      section = prev;
      if (syncView(at, false)) post('error', errorDetail(err, 'rejected'));
    }, restoreHistory);
  }

  return {
    checkpoint() {
      const base = section, at = epoch, restore = history.checkpoint();
      return () => {
        if (at !== epoch || busy()) return false;
        section = base;
        restore();
        this.select(selected);
        return syncView(at, false);
      };
    },
    get section() { return structuredClone(section); },
    get rawSection() { return section; },
    pointerContext(/** @type {string} */ id) {
      if (!section || !selected.includes(id) || busy() || keys.lifted() || host.isReadOnly()) {
        return null;
      }
      return { section, frame: activeFrame(), epoch, ids: selected, selGen, fields: host.getFields?.() };
    },
    get selected() { return [...selected]; },
    get rev() { return rev; },
    set rev(v) {
      const next = editorRev(v);
      if (next !== rev) { rev = next; proof.clear(); host.onSyncChrome(); }
    },
    get accept() { return accept; },
    set accept(fn) { accept = typeof fn === 'function' ? fn : null; },
    get epoch() { return epoch; },
    get selGen() { return selGen; },
    hasBlock: (/** @type {string} */ id) => Boolean(section?.blocks?.some((b) => b.id === id)),
    busy,
    isReadOnly: () => host.isReadOnly(),
    activeFrame,
    availableFrames: () => availableFrames(section),
    lifted: () => keys.lifted(),
    canUndo: () => !busy() && history.steps('undo').length > 0,
    undoTitle: () => history.title('undo'),
    canRedo: () => !busy() && history.steps('redo').length > 0,
    redoTitle: () => history.title('redo'),
    proofBlock: () => proof.blocker(rev, !!section && !busy() && !keys.lifted()),
    proof,
    setSelection,
    select(/** @type {string[]} */ ids) {
      const wanted = new Set(ids);
      setSelection(section?.blocks.map((block) => block.id).filter((id) => wanted.has(id)) ?? []);
    },
    toggleBlock(/** @type {string} */ id) {
      if (section) setSelection(toggleSelection(section, selected, id));
    },
    cancelLift,
    dropLift,
    rebind() {
      const abort = onAbortPending;
      epoch += 1; clearRequest(); proof.clear();
      abort?.();
      return cancelLift();
    },
    setSection(/** @type {Section | null} */ value) {
      const fault = value == null ? null : validateSection(value)[0];
      if (fault) { host.onEmit('error', { code: 'invalid-section', message: fault.message }); return; }
      section = structuredClone(value ?? null); selected = []; rev = editorRev(value?._rev);
      reset(); host.onRender();
    },
    apply(/** @type {EditorOp | EditorOp[]} */ ops, label, /** @type {Deletion} */ deletion = null, arrange = false) {
      if (!section || busy()) return false;
      const refuseRo = () => (host.onEmit('error', { code: 'readonly', message: 'Editor is readonly' }), false);
      if (host.isReadOnly()) return refuseRo();
      const list = Array.isArray(ops) ? ops : [ops];
      if (!list.length) return false;
      const at = epoch;
      dropLift();
      if (busy() || !section || epoch !== at) return false;
      if (host.isReadOnly()) return refuseRo();
      return commitForward(section, stepLabel(label), list, !!deletion, arrange, deletion);
    },
    undo: () => takeHistory('undo'),
    redo: () => takeHistory('redo'),
    focusBlock(/** @type {string} */ id) {
      if (!this.hasBlock(id)) return false;
      const startEpoch = epoch, gen = selGen;
      if (selected.length !== 1 || selected[0] !== id) dropLift();
      if (epoch !== startEpoch || selGen !== gen) return true;
      setSelection([id]);
      if (epoch === startEpoch && selected[0] === id) host.onFocusSelected();
      return true;
    },
    handleKey(/** @type {import('./keyboard.js').Key} */ ev) {
      if (!section || host.isReadOnly() || busy() || !selected.length) return false;
      return handleMoveKey(keys, ev, {
        section, ids: selected, frame: activeFrame, fields: host.getFields,
        drop: () => dropLift(true),
        cancel: () => { cancelLift(); syncView(epoch, true); },
        nudge: (next) => { section = next; syncView(epoch, true); },
        move: (ops, label) => commitForward(section, label, ops, true, true),
        begin: () => {
          host.onSyncSelection();
          if (proof.isClean(rev)) host.onSyncChrome();
        },
      });
    },
  };
}
