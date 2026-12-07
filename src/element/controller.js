// Pure state controller for <bp-agility>: manages section, effective frame, selection, keyboard lift,
// history (src/history), arrangement ops (src/ops), and seam 4 acceptance/revision tracking.

import { validateSection } from '../model/place.js';
import { applyOp } from '../ops/place.js';
import { createStack } from '../history/stack.js';
import { createKeyLift, isArrow, placeOpFor } from '../core/keys/lift.js';
import { availableFrames, effectiveFrame, resolvePlaces } from '../canvas/grid.js';
import { acceptBatch, collapseLiftOps, createOutbox, dryRunOps, errorDetail, tagOps } from './commit.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../ops/place.js').ArrangeOp} ArrangeOp */

const DEFAULT_REV = '0';
const MODS = new Set(['Shift', 'Meta', 'Control', 'Alt']);

/**
 * Creates the editor state controller.
 * @param {{ getFrame: () => string, isReadOnly: () => boolean, requiresAccept?: () => boolean,
 *   onRender: () => void, onSyncChrome: () => void, onSyncSelection: () => void,
 *   onFocusSelected: () => void, onEmit: (name: string, detail: object) => void }} host
 */
export function createController(host) {
  /** @type {Section | null} */ let section = null;
  /** @type {Section | null} */ let liftBefore = null;
  /** @type {string[]} */ let selected = [];
  /** @type {any[]} */ let liftedOps = [];
  /** @type {any[] | null} */ let capture = null;
  /** @type {((ops: any[], ifRev: string) => any) | null} */ let accept = null;
  let rev = DEFAULT_REV;
  // One in-flight acceptance request by identity: only its owner may clear it.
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

  /** @type {(sec: Section, op: ArrangeOp) => { section: Section, inverse: ArrangeOp }} */
  const apply = (sec, op) => {
    const res = applyOp(sec, op);
    if (capture) capture.push(op.section === undefined ? { ...op, section: sec.id } : op);
    return res;
  };
  let history = createStack({ apply });
  let keys = createKeyLift({ history, apply, boxes: (sec, f) => resolvePlaces(sec, f) });

  const reset = () => {
    epoch += 1; selGen += 1; lastEmittedSel = '';
    history = createStack({ apply });
    keys = createKeyLift({ history, apply, boxes: (sec, f) => resolvePlaces(sec, f) });
    liftedOps = []; liftBefore = null; pendingReq = null; onAbortPending = null;
  };

  const activeFrame = () => effectiveFrame(section, host.getFrame());
  const selObj = () => (section && selected.length ? { section: section.id, ids: [...selected] } : null);
  const needsAccept = () => Boolean(host.requiresAccept?.());

  /** Renders and optionally focuses the selected block; returns false if a host listener changed section. */
  function syncView(/** @type {number} */ reqEpoch, /** @type {boolean} */ refocus) {
    const startSelGen = selGen;
    host.onRender();
    if (reqEpoch !== epoch) return false;
    if (refocus && selGen === startSelGen) {
      host.onFocusSelected();
      if (reqEpoch !== epoch) return false;
    }
    return true;
  }

  /**
   * Submits `ops` fenced on the current rev as the one pending request. Each callback runs only while this request
   * still owns the token in the same epoch, inside an outbox settlement whose events it posts via `post`.
   * @param {any[]} ops @param {(post: (n: string, d: object) => void, nextRev: string) => void} onAccepted
   * @param {(post: (n: string, d: object) => void, err: unknown) => void} onRejected
   */
  function submit(ops, onAccepted, onRejected, onAbort = null) {
    const reqEpoch = epoch, req = {};
    pendingReq = req; onAbortPending = onAbort;
    const live = () => reqEpoch === epoch && pendingReq === req;
    const run = (/** @type {(post: any, arg: any) => void} */ body) => (/** @type {any} */ arg) => {
      if (!live()) return;
      pendingReq = null; onAbortPending = null;
      settle(reqEpoch, (post) => body(post, arg));
    };
    const st = acceptBatch(accept, ops, rev, { requireAccept: needsAccept() }, run(onAccepted), run(onRejected));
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
    if (changed && reqEpoch === epoch) emitHost('select', { ids: [...selected] });
  }

  function cancelLift() {
    const lifted = keys.lifted();
    if (!lifted || !section) return false;
    section = keys.press(section, lifted, { key: 'Escape' }).section;
    liftedOps = []; liftBefore = null;
    return true;
  }

  function commitForward(
    /** @type {Section} */ base,
    /** @type {string} */ label,
    /** @type {ArrangeOp[]} */ rawOps,
    /** @type {boolean} */ refocus,
  ) {
    if (busy()) return false; // one request in flight at a time: never overwrite a live token
    const snapshotOps = structuredClone(rawOps);
    try { dryRunOps(base, snapshotOps); } catch (err) {
      host.onEmit('error', errorDetail(err, 'apply-failed'));
      return false;
    }
    const reqEpoch = epoch;
    const sel = selObj();
    const ops = tagOps(snapshotOps, base.id, rev);
    return submit(ops, (post, nextRev) => {
      section = history.gesture(base, label, snapshotOps, { before: sel, after: sel }).section;
      rev = nextRev;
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
    const startEpoch = epoch;
    dropLift();
    if (busy() || !section || epoch !== startEpoch || host.isReadOnly()) return false;
    const reqEpoch = epoch;
    const prev = section, captured = [];
    capture = captured;
    let res;
    try {
      res = side === 'undo' ? history.undo(prev) : history.redo(prev);
    } finally { capture = null; }
    if (!res) return false;
    const ops = tagOps(captured, prev.id, rev);
    const restoreHistory = () => {
      if (side === 'undo') history.redo(res.section);
      else history.undo(res.section);
      history.select(selObj());
    };
    return submit(ops, (post, nextRev) => {
      section = res.section;
      rev = nextRev;
      if (res.selection !== undefined) {
        selected = res.selection ? [...res.selection.ids] : [];
        selGen += 1;
      }
      const nextSel = [...selected], mySelGen = selGen;
      if (!syncView(reqEpoch, true)) return;
      if (selGen === mySelGen && selKey(nextSel) !== lastEmittedSel) post('select', { ids: nextSel });
      if (ops.length) post('ops', { ops: structuredClone(ops), rev: nextRev });
    }, (post, err) => {
      restoreHistory();
      section = prev;
      if (syncView(reqEpoch, false)) post('error', errorDetail(err, 'rejected'));
    }, restoreHistory);
  }

  return {
    get section() { return section ? structuredClone(section) : null; },
    get rawSection() { return section; },
    get selected() { return [...selected]; },
    get rev() { return rev; },
    set rev(v) { rev = typeof v === 'string' && v ? v : DEFAULT_REV; },
    get accept() { return accept; },
    set accept(fn) { accept = typeof fn === 'function' ? fn : null; },
    get epoch() { return epoch; },
    hasBlock: (/** @type {string} */ id) => Boolean(section?.blocks?.some((b) => b.id === id)),
    activeFrame,
    availableFrames: () => availableFrames(section),
    lifted: () => keys.lifted(),
    canUndo: () => !busy() && history.steps('undo').length > 0,
    undoTitle: () => history.title('undo'),
    setSelection,
    cancelLift,
    dropLift,
    rebind() {
      epoch += 1; pendingReq = null;
      const abort = onAbortPending; onAbortPending = null;
      abort?.();
      return cancelLift();
    },
    setSection(/** @type {Section | null} */ value) {
      if (value === null || value === undefined) {
        section = null; selected = []; rev = DEFAULT_REV; reset(); host.onRender();
        return;
      }
      const findings = validateSection(value);
      if (findings.length) { host.onEmit('error', { code: 'invalid-section', message: findings[0].message }); return; }
      section = structuredClone(value); selected = [];
      rev = typeof value._rev === 'string' && value._rev ? value._rev : DEFAULT_REV;
      reset(); host.onRender();
    },
    apply(/** @type {ArrangeOp | ArrangeOp[]} */ ops) {
      if (!section || busy()) return false;
      const refuseRo = () => (host.onEmit('error', { code: 'readonly', message: 'Editor is readonly' }), false);
      if (host.isReadOnly()) return refuseRo();
      const list = Array.isArray(ops) ? ops : [ops];
      if (!list.length) return false;
      const startEpoch = epoch;
      dropLift();
      if (busy() || !section || epoch !== startEpoch) return false;
      if (host.isReadOnly()) return refuseRo();
      return commitForward(section, 'Edit', list, false);
    },
    undo: () => takeHistory('undo'),
    redo: () => takeHistory('redo'),
    focusBlock(/** @type {string} */ id) {
      if (!section || !section.blocks.some((b) => b.id === id)) return false;
      const startEpoch = epoch;
      setSelection([id]);
      if (epoch === startEpoch) host.onFocusSelected();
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
        const op = /** @type {ArrangeOp | null} */ (placeOpFor(section, target, ev, (sec, f) => resolvePlaces(sec, f)));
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
        return true;
      }
      return false;
    },
  };
}
