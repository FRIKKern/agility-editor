import { validateSection } from '../model/place.js';
import { createStack } from '../history/stack.js';
import { toggleSelection } from '../core/selection.js';
import { availableFrames, effectiveFrame } from '../canvas/grid.js';
import { createOutbox, errorDetail, tagOps } from './commit.js';
import { acceptHostBatch } from './host-local.js';
import { createKeyboardLift, keyFlags, moveByKey } from './keyboard.js';
import { applyEditorOp, checkEditorOps, createProofState, editorRev } from './proof.js';
import { stepLabel } from './step-label.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('./proof.js').EditorOp} EditorOp */
/** @typedef {import('./commit.js').PostEvent} PostEvent */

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
  let keys = createKeyboardLift(host.getFields);

  function reset() {
    epoch += 1; selGen += 1; lastEmittedSel = '';
    proof.clear();
    history = createStack({ apply });
    keys = createKeyboardLift(host.getFields);
    pendingReq = null; onAbortPending = null;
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
    const st = acceptHostBatch(accept, ops, rev, opts, run(onAccepted), run(onRejected));
    if (!st.pending && pendingReq === req) { pendingReq = null; onAbortPending = null; }
    else if (live()) host.onSyncChrome();
    return st.ok;
  }

  function setSelection(/** @type {string[]} */ ids) {
    const reqEpoch = epoch;
    const changed = ids.length !== selected.length || ids.some((id, i) => id !== selected[i]);
    if (changed) selGen += 1;
    const mySelGen = selGen;
    selected = [...ids];
    history.select(selObj());
    if (changed && cancelLift()) host.onRender();
    else host.onSyncSelection();
    if (!changed || reqEpoch !== epoch || mySelGen !== selGen) return;
    const nextSel = [...selected];
    settle(reqEpoch, (post) => { post('select', { ids: nextSel }, () => selGen === mySelGen); });
  }

  function cancelLift() {
    if (!keys.lifted() || !section) return false;
    section = keys.finish(section, false).base;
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
      history.select(selObj());
      rev = nextRev;
      proof.clear();
      if (syncView(reqEpoch, refocus)) post('ops', { ops: structuredClone(ops), rev: nextRev });
    }, (post, err) => {
      section = base;
      if (syncView(reqEpoch, refocus)) post('error', errorDetail(err, 'rejected'));
    });
  }

  function dropLift(refocus = false) {
    if (!keys.lifted() || !section) return;
    const reqEpoch = epoch;
    const writable = !host.isReadOnly();
    const { base, ops, label } = keys.finish(section, writable);
    section = base;
    if (!ops.length) { syncView(reqEpoch, refocus); return; }
    commitForward(base, label, ops, refocus);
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
    isProofClean: () => Boolean(section && !busy() && !keys.lifted() && proof.isClean(rev)),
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
    apply(/** @type {EditorOp | EditorOp[]} */ ops, label) {
      if (!section || busy()) return false;
      const refuseRo = () => (host.onEmit('error', { code: 'readonly', message: 'Editor is readonly' }), false);
      if (host.isReadOnly()) return refuseRo();
      const list = Array.isArray(ops) ? ops : [ops];
      if (!list.length) return false;
      const startEpoch = epoch;
      dropLift();
      if (busy() || !section || epoch !== startEpoch) return false;
      if (host.isReadOnly()) return refuseRo();
      return commitForward(section, stepLabel(label), list, false);
    },
    undo: () => takeHistory('undo'),
    redo: () => takeHistory('redo'),
    focusBlock(/** @type {string} */ id) {
      if (!section || !section.blocks.some((b) => b.id === id)) return false;
      const startEpoch = epoch, startSelGen = selGen;
      if (selected.length !== 1 || selected[0] !== id) dropLift();
      if (epoch !== startEpoch || selGen !== startSelGen) return true;
      setSelection([id]);
      if (epoch === startEpoch && selected[0] === id) host.onFocusSelected();
      return true;
    },
    handleKey(/** @type {import('./keyboard.js').Key} */ ev) {
      if (!section || host.isReadOnly() || busy() || !selected.length) return false;
      const lifted = keys.lifted();
      const { plain, arrow, modifier } = keyFlags(ev);
      if (lifted) {
        if (ev.key === 'Tab' || modifier) return false;
        if (plain && (ev.key === ' ' || ev.key === 'Enter')) { dropLift(true); return true; }
        if (plain && ev.key === 'Escape') {
          const reqEpoch = epoch;
          cancelLift();
          syncView(reqEpoch, true);
          return true;
        }
        if (arrow) {
          const reqEpoch = epoch;
          const next = keys.nudge(section, ev);
          if (next !== section) { section = next; syncView(reqEpoch, true); }
          return true;
        }
        dropLift(true);
        return false;
      }
      if (arrow) {
        const { ops, label } = moveByKey(section, activeFrame(), selected, ev, host.getFields?.());
        if (ops.length) commitForward(section, label, ops, true);
        return true;
      }
      if (plain && ev.key === ' ' && keys.begin(section, activeFrame(), selected, ev)) {
        host.onSyncSelection();
        if (proof.isClean(rev)) host.onSyncChrome();
        return true;
      }
      return false;
    },
  };
}
