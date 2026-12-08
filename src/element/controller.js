import { validateSection } from '../model/place.js';
import { createStack } from '../history/stack.js';
import { createKeyLift, isArrow, placeOpFor } from '../core/keys/lift.js';
import { availableFrames, effectiveFrame, resolvePlaces } from '../canvas/grid.js';
import { acceptBatch, collapseLiftOps, createOutbox, errorDetail, tagOps } from './commit.js';
import { applyEditorOp, checkEditorOps, createProofState, editorRev } from './proof.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('./proof.js').EditorOp} EditorOp */
/** @typedef {import('./commit.js').PostEvent} PostEvent */

const MODS = new Set(['Shift', 'Meta', 'Control', 'Alt']);

/** @param {{ getFrame: () => string, isReadOnly: () => boolean, requiresAccept?: () => boolean,
 *   hasFocus?: () => boolean, canFocus?: () => boolean, onRender: () => void, onSyncChrome: () => void,
 *   onSyncSelection: () => void, onFocusSelected: () => void, onEmit: (name: string, detail: object) => void }} host */
export function createController(host) {
  /** @type {Section | null} */ let section = null;
  /** @type {Section | null} */ let liftBefore = null;
  /** @type {string[]} */ let selected = [];
  let liftedOps = [];
  /** @type {any[] | null} */ let capture = null;
  /** @type {((ops: any[], ifRev: string) => any) | null} */ let accept = null;
  let rev = editorRev();
  /** @type {object | null} */ let pendingReq = null;
  /** @type {(() => void) | null} */ let onAbortPending = null;
  let epoch = 0, selGen = 0, lastEmittedSel = '';
  const selKey = (/** @type {string[]} */ ids) => ids.join('\0');
  const busy = () => pendingReq !== null;
  const emitHost = (/** @type {string} */ name, /** @type {any} */ detail) => {
    if (name === 'select' && Array.isArray(detail?.ids)) lastEmittedSel = selKey(detail.ids);
    host.onEmit(name, detail);
  };
  const settle = createOutbox(emitHost, () => epoch);
  const proof = createProofState(host.onSyncChrome, host.onEmit);
  /** @type {typeof applyEditorOp} */
  const apply = (sec, op) => {
    const res = applyEditorOp(sec, op);
    capture?.push(op);
    return res;
  };
  let history = createStack({ apply });
  const makeKeys = () => createKeyLift({ history, apply, boxes: resolvePlaces });
  let keys = makeKeys();

  function reset() {
    epoch += 1; selGen += 1; lastEmittedSel = '';
    proof.clear();
    history = createStack({ apply });
    keys = makeKeys();
    liftedOps = []; liftBefore = null; pendingReq = null; onAbortPending = null;
  }

  const activeFrame = () => effectiveFrame(section, host.getFrame());
  const selObj = () => (section && selected.length ? { section: section.id, ids: [...selected] } : null);

  function syncView(/** @type {number} */ reqEpoch, /** @type {boolean} */ refocus) {
    const startSelGen = selGen;
    const wantFocus = refocus && (host.hasFocus?.() ?? true);
    host.onRender();
    if (reqEpoch !== epoch) return false;
    if (wantFocus && selGen === startSelGen && (host.canFocus?.() ?? true)) host.onFocusSelected();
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
      pendingReq = null; onAbortPending = null;
      settle(reqEpoch, (post) => body(post, arg));
    };
    const opts = { requireAccept: host.requiresAccept?.() };
    const st = acceptBatch(accept, ops, rev, opts, run(onAccepted), run(onRejected));
    if (!st.pending && pendingReq === req) { pendingReq = null; onAbortPending = null; }
    else if (live()) host.onSyncChrome();
    return st.ok;
  }

  function setSelection(/** @type {string[]} */ ids) {
    const reqEpoch = epoch;
    const changed = ids.length !== selected.length || ids.some((id, i) => id !== selected[i]);
    if (changed) selGen += 1;
    selected = [...ids];
    history.select(selObj());
    host.onSyncSelection();
    if (!changed || reqEpoch !== epoch) return;
    const nextSel = [...selected], mySelGen = selGen;
    settle(reqEpoch, (post) => { post('select', { ids: nextSel }, () => selGen === mySelGen); });
  }

  function cancelLift() {
    const lifted = keys.lifted();
    if (!lifted || !section) return false;
    section = keys.press(section, lifted, { key: 'Escape' }).section;
    liftedOps = []; liftBefore = null;
    return true;
  }

  /** @param {Section} base @param {string} label @param {EditorOp[]} rawOps @param {boolean} refocus */
  function commitForward(base, label, rawOps, refocus) {
    if (busy()) return false;
    const snapshotOps = structuredClone(rawOps);
    try { checkEditorOps(base, snapshotOps); } catch (err) {
      host.onEmit('error', errorDetail(err, 'apply-failed'));
      return false;
    }
    const reqEpoch = epoch;
    const sel = selObj();
    const ops = tagOps(snapshotOps, base.id, rev);
    return submit(ops, (post, nextRev) => {
      section = history.gesture(base, label, snapshotOps, { before: sel, after: sel }).section;
      rev = nextRev;
      proof.clear();
      if (syncView(reqEpoch, refocus)) post('ops', { ops: structuredClone(ops), rev: nextRev });
    }, (post, err) => {
      section = base;
      if (syncView(reqEpoch, refocus)) post('error', errorDetail(err, 'rejected'));
    });
  }

  function dropLift(refocus = false) {
    const lifted = keys.lifted();
    if (!lifted || !section) return;
    const reqEpoch = epoch;
    const before = liftBefore ?? section;
    const ops = collapseLiftOps(liftedOps);
    cancelLift();
    if (!ops.length || host.isReadOnly()) { syncView(reqEpoch, refocus); return; }
    commitForward(before, `Moved ${lifted.id} by keyboard`, ops, refocus);
  }

  function takeHistory(/** @type {'undo' | 'redo'} */ side) {
    if (!section || host.isReadOnly() || busy()) return false;
    const reqEpoch = epoch;
    dropLift();
    if (busy() || !section || epoch !== reqEpoch || host.isReadOnly()) return false;
    const prev = section, captured = [];
    capture = captured;
    let res;
    try { res = history[side](prev); } finally { capture = null; }
    if (!res) return false;
    const ops = tagOps(captured, prev.id, rev);
    const restoreHistory = () => {
      history[side === 'undo' ? 'redo' : 'undo'](res.section);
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
      const nextSel = [...selected], mySelGen = selGen;
      if (!syncView(reqEpoch, true)) return;
      const wantSelect = () => selGen === mySelGen && selKey(nextSel) !== lastEmittedSel;
      if (wantSelect()) post('select', { ids: nextSel }, wantSelect);
      if (ops.length) post('ops', { ops: structuredClone(ops), rev: nextRev });
    }, (post, err) => {
      restoreHistory();
      section = prev;
      if (syncView(reqEpoch, false)) post('error', errorDetail(err, 'rejected'));
    }, restoreHistory);
  }

  return {
    get section() { return structuredClone(section); },
    get rawSection() { return section; },
    pointerContext(/** @type {string} */ id) {
      if (!section || selected[0] !== id || busy() || keys.lifted() || host.isReadOnly()) return null;
      return { section, frame: activeFrame(), epoch };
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
    activeFrame,
    availableFrames: () => availableFrames(section),
    lifted: () => keys.lifted(),
    canUndo: () => !busy() && history.steps('undo').length > 0,
    undoTitle: () => history.title('undo'),
    canRedo: () => !busy() && history.steps('redo').length > 0,
    redoTitle: () => history.title('redo'),
    isProofClean: () => Boolean(section && !busy() && !keys.lifted() && proof.isClean(rev)),
    proof,
    setSelection,
    cancelLift,
    dropLift,
    rebind() {
      epoch += 1; pendingReq = null; proof.clear();
      const abort = onAbortPending; onAbortPending = null;
      abort?.();
      return cancelLift();
    },
    setSection(/** @type {Section | null} */ value) {
      const fault = value == null ? null : validateSection(value)[0];
      if (fault) { host.onEmit('error', { code: 'invalid-section', message: fault.message }); return; }
      section = structuredClone(value ?? null); selected = []; rev = editorRev(value?._rev);
      reset(); host.onRender();
    },
    apply(/** @type {EditorOp | EditorOp[]} */ ops, label = 'Edit') {
      if (!section || busy()) return false;
      const refuseRo = () => (host.onEmit('error', { code: 'readonly', message: 'Editor is readonly' }), false);
      if (host.isReadOnly()) return refuseRo();
      const list = Array.isArray(ops) ? ops : [ops];
      if (!list.length) return false;
      const startEpoch = epoch;
      dropLift();
      if (busy() || !section || epoch !== startEpoch) return false;
      if (host.isReadOnly()) return refuseRo();
      return commitForward(section, label, list, false);
    },
    undo: () => takeHistory('undo'),
    redo: () => takeHistory('redo'),
    focusBlock(/** @type {string} */ id) {
      if (!section || !section.blocks.some((b) => b.id === id)) return false;
      const startEpoch = epoch;
      setSelection([id]);
      if (epoch === startEpoch && selected[0] === id) host.onFocusSelected();
      return true;
    },
    handleKey(
      /** @type {{ key: string, shiftKey?: boolean, metaKey?: boolean, ctrlKey?: boolean, altKey?: boolean }} */ ev,
    ) {
      if (!section || host.isReadOnly() || busy() || !selected.length) return false;
      const target = { frame: activeFrame(), id: selected[0] };
      const lifted = keys.lifted();
      const plain = !ev.shiftKey && !ev.metaKey && !ev.ctrlKey && !ev.altKey;
      const arrow = isArrow(ev.key) && !ev.metaKey && !ev.ctrlKey && !ev.altKey;
      if (lifted) {
        if (ev.key === 'Tab' || MODS.has(ev.key)) return false;
        if (plain && (ev.key === ' ' || ev.key === 'Enter')) { dropLift(true); return true; }
        if (plain && ev.key === 'Escape') {
          const reqEpoch = epoch;
          cancelLift();
          syncView(reqEpoch, true);
          return true;
        }
        if (arrow) {
          const reqEpoch = epoch;
          const res = keys.press(section, target, ev);
          if (!res.handled) return false;
          section = res.section;
          if (res.op) liftedOps.push(structuredClone(res.op));
          syncView(reqEpoch, true);
          return true;
        }
        dropLift(true);
        return false;
      }
      if (arrow) {
        const op = /** @type {EditorOp} */ (placeOpFor(section, target, ev, resolvePlaces));
        if (op) commitForward(section, `${ev.shiftKey ? 'Resized' : 'Moved'} ${target.id}`, [op], true);
        return true;
      }
      if (plain && ev.key === ' ') {
        const before = section;
        const res = keys.press(section, target, ev);
        if (!res.handled) return false;
        liftBefore = before;
        liftedOps = [];
        host.onSyncSelection();
        if (proof.isClean(rev)) host.onSyncChrome();
        return true;
      }
      return false;
    },
  };
}
