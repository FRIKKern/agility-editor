import { validateSection } from '../model/place.js';
import { createStack } from '../history/stack.js';
import { toggleSelection } from '../core/selection.js';
import { availableFrames, effectiveFrame } from '../canvas/grid.js';
import { closeGestureRows, errorDetail, tagOps } from './commit.js';
import { createSubmission } from './host-local.js';
import { createKeyboardLift, createKeyRun, handleMoveKey, keyChord } from './keyboard.js';
import { applyEditorOp, checkEditorOps, createProofState, editorRev } from './proof.js';
import { stepLabel } from './step-label.js';

/** @import { Section } from '../model/types.js' */
/** @import { EditorOp } from './proof.js' */

/** @param {import('./host-local.js').ControllerHost} host */
export function createController(host) {
  /** @type {Section | null} */ let section = null;
  /** @type {string[]} */ let selected = [];
  let capture = null;
  /** @type {((ops: any[], rev: string) => any) | null} */ let accept = null;
  let rev = editorRev();
  let epoch = 0, selGen = 0, lastEmittedSel = '';
  const emitHost = (/** @type {string} */ name, /** @type {any} */ detail) => {
    if (name === 'select' && Array.isArray(detail?.ids)) lastEmittedSel = detail.ids.join('\0');
    host.onEmit(name, detail);
  };
  const request = createSubmission({
    epoch: () => epoch, rev: () => rev, accept: () => accept, requiresAccept: host.requiresAccept,
    sync: () => host.onSyncChrome(), emit: emitHost,
  });
  const { busy, settle, submit } = request;
  const proof = createProofState(host.onSyncChrome, host.onEmit);
  const apply = (sec, op) => {
    const res = applyEditorOp(sec, op, !accept && !host.requiresAccept?.(), capture !== null);
    capture?.push(op);
    return res;
  };
  let history = createStack({ apply });
  let keys = createKeyboardLift(host);
  const run = createKeyRun(finishKeyRun);

  function reset() {
    epoch += 1; selGen += 1; lastEmittedSel = '';
    proof.clear();
    history = createStack({ apply });
    keys = createKeyboardLift(host);
    request.clear(); run.clear();
  }

  const activeFrame = () => effectiveFrame(section, host.getFrame());
  const selObj = (ids = selected) => (section && ids.length ? { section: section.id, ids: [...ids] } : null);
  const postSelect = (post, at, compare = true) => {
    const ids = [...selected];
    const want = () => selGen === at && (!compare || ids.join('\0') !== lastEmittedSel);
    if (want()) post('select', { ids }, want);
  };

  function syncView(reqEpoch, refocus, force = false) {
    const gen = selGen;
    const focus = force || (refocus && (host.hasFocus?.() ?? true));
    host.onRender();
    if (reqEpoch !== epoch) return false;
    if (focus && selGen === gen && (force || host.canFocus?.() !== false)) host.onFocusSelected(refocus === 'key');
    return reqEpoch === epoch;
  }

  function setSelection(/** @type {string[]} */ ids) {
    const at = epoch, gen = selGen;
    const changed = ids.length !== selected.length || ids.some((id, i) => id !== selected[i]);
    if (changed) finishKeyRun();
    if (epoch !== at || selGen !== gen) return;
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
  function commitForward(base, label, rawOps, refocus, arrange, deletion = null, rollback = null) {
    if (busy()) return false;
    let plan = structuredClone(rawOps);
    const reject = (emit, err, code) => {
      if (deletion) deletion.report(errorDetail(err, code));
      else emit('error', errorDetail(err, code));
    };
    try {
      if (arrange && plan.every((op) => op.op === 'place')) plan = closeGestureRows(base, plan);
      checkEditorOps(base, plan, !accept && !host.requiresAccept?.());
    } catch (err) {
      rollback?.();
      reject(host.onEmit, err, 'apply-failed');
      return false;
    }
    const at = epoch, reqSel = selGen, sel = selObj();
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
    }, rollback);
  }

  function dropLift(focus = false) {
    if (run.preview) return finishKeyRun();
    if (!keys.lifted() || !section) return;
    const at = epoch, writable = !host.isReadOnly();
    const { base, ops, label } = keys.finish(section, writable);
    section = base;
    if (!ops.length) { syncView(at, focus && 'key'); return; }
    commitForward(base, label, ops, focus && 'key', true);
  }

  function finishKeyRun() {
    const batch = run.take(section);
    if (!batch) return;
    if (!batch.ops.length) { host.onSyncChrome(); return; }
    if (host.isReadOnly()) host.onRender();
    else commitForward(section, batch.label, batch.ops, 'key', true, null, () => host.onRender());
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
        run.clear(); restore();
        this.select(selected);
        return syncView(at, false);
      };
    },
    get section() { return structuredClone(section); },
    get rawSection() { return section; },
    history: () => history,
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
      if (next === rev) return;
      rev = next; proof.clear();
      if (run.clear()) host.onRender(); else host.onSyncChrome();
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
    historySteps: (/** @type {'undo' | 'redo'} */ side) => history.steps(side),
    canUndo: () => !busy() && history.steps('undo').length > 0,
    undoTitle: () => history.title('undo'),
    canRedo: () => !busy() && history.steps('redo').length > 0,
    redoTitle: () => history.title('redo'),
    proofBlock: () => proof.blocker(rev, !!section && !busy() && !keys.lifted() && !run.preview),
    keyRunActive: () => !!run.preview, releaseKey: run.release, finishKeyRun, cancelKeyRun: run.clear,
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
      epoch += 1; proof.clear(); request.clear(true);
      return run.clear() || cancelLift();
    },
    setSection(/** @type {Section | null} */ value) {
      const fault = value == null ? null : validateSection(value)[0];
      if (fault) { host.onEmit('error', { code: 'invalid-section', message: fault.message }); return; }
      section = structuredClone(value ?? null); selected = []; rev = editorRev(value?._rev);
      reset(); host.onRender();
    },
    /** @param {EditorOp | EditorOp[]} ops @param {import('./commit.js').Deletion} deletion */
    apply(ops, label, deletion = null, arrange = false) {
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
      const at = epoch, gen = selGen;
      if (run.interrupts(ev)) finishKeyRun();
      if (epoch !== at || selGen !== gen || host.isReadOnly() || busy()) return false;
      return handleMoveKey(keys, ev, {
        section: run.preview ?? section, ids: selected, frame: activeFrame, fields: host.getFields,
        drop: () => dropLift(true),
        cancel: () => { cancelLift(); syncView(epoch, 'key'); },
        nudge: (next) => { section = next; syncView(epoch, 'key'); },
        move(ops, label) {
          const chord = keyChord(ev);
          if (!chord) { commitForward(section, label, ops, 'key', true); return; }
          try { run.push(section, ops, label, chord); }
          catch (err) { host.onEmit('error', errorDetail(err, 'apply-failed')); return; }
          if (ops.length) host.onPreview?.(run.preview, activeFrame(), selected);
        },
        begin: () => {
          host.onSyncSelection();
          if (proof.isClean(rev)) host.onSyncChrome();
        },
      });
    },
  };
}
