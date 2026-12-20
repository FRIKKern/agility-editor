import { readStoredSection } from '../model/migrate-section.js';
import { editorHistory, historyControls } from './editor-history.js';
import { toggleSelection } from '../core/selection.js';
import { availableFrames, effectiveFrame } from '../canvas/grid.js';
import { closeGestureRows, selectionAfter, tagOps } from './commit.js';
import { createSubmission } from './host-local.js';
import { createKeyboardLift, createKeyRun, handleMoveKey, keyChord } from './keyboard.js';
import { createProofState, editorRev } from './proof.js';
import { stepLabel } from './step-label.js';

/** @import { Section } from '../model/types.js' */
/** @import { EditorOp } from './proof.js' */

/** @param {import('./host-local.js').ControllerHost} host */
export function createController(host) {
  /** @type {Section | null} */ let section = null;
  /** @type {string[]} */ let selected = [];
  let rev = editorRev();
  let epoch = 0, selGen = 0, lastSelection = '';
  const emitHost = (/** @type {string} */ name, /** @type {any} */ detail) => {
    if (name === 'select' && Array.isArray(detail?.ids)) lastSelection = detail.ids.join('\0');
    host.onEmit(name, detail);
  };
  const request = createSubmission(host, () => epoch, emitHost);
  const { busy, settle, submit, error } = request;
  const proof = createProofState(host.onSyncChrome, host.onEmit);
  let history = editorHistory(request);
  let keys = createKeyboardLift(host);
  const run = createKeyRun(finishKeyRun);

  function reset() {
    epoch += 1; selGen += 1; lastSelection = '';
    proof.clear();
    history = editorHistory(request);
    keys = createKeyboardLift(host);
    run.clear();
  }

  const locked = () => host.isReadOnly() || busy();
  const activeFrame = () => effectiveFrame(section, host.getFrame());
  const selObj = (ids = selected) => (section && ids.length ? { section: section.id, ids: [...ids] } : null);
  const postSelect = (post, at, compare = true) => {
    const ids = [...selected];
    const want = () => selGen === at && (!compare || ids.join('\0') !== lastSelection);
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
  function commit(base, label, rawOps, refocus, arrange, target = null, rollback = null) {
    if (busy()) return false;
    let plan, ops;
    const reject = (emit, err, code) => {
      const detail = error(err, code);
      target?.report(detail);
      if (!target || request.core()) emit('error', detail);
    };
    try {
      plan = history.copy(rawOps);
      if (arrange && plan.every((op) => op.op === 'place')) plan = closeGestureRows(base, plan);
      ops = tagOps(history.prepare(base, plan), base.id, rev);
    } catch (err) {
      rollback?.();
      reject(host.onEmit, err, 'apply-failed');
      return false;
    }
    const at = epoch, reqSel = selGen, sel = selObj();
    return submit(ops, rev, (post, nextRev) => {
      const ids = selectionAfter(plan, arrange, target);
      const after = ids ? selObj(ids) : sel;
      section = history.gesture(base, label, plan, { before: sel, after }).section;
      const follow = ids && selGen === reqSel;
      if (follow) selected = ids;
      else if (target) selected = selected.filter((id) => section.blocks.some((b) => b.id === id));
      if (follow || target) selGen++;
      history.select(selObj());
      rev = nextRev;
      proof.clear();
      const gen = selGen;
      if (!syncView(at, refocus || follow, follow && target?.focus)) return;
      target?.report();
      if (follow || target) postSelect(post, gen);
      post('ops', { ops: structuredClone(ops), rev: nextRev });
    }, (post, err) => {
      section = base;
      if (request.core() && !arrange) host.onSyncChrome();
      else if (!syncView(at, refocus)) return;
      reject(post, err, 'rejected');
    }, rollback);
  }

  function dropLift(focus = false) {
    if (run.preview) return finishKeyRun();
    if (!keys.lifted() || !section) return;
    const at = epoch, writable = !host.isReadOnly();
    const { base, ops, label } = keys.finish(section, writable);
    section = base;
    if (!ops.length) { syncView(at, focus && 'key'); return; }
    commit(base, label, ops, focus && 'key', true);
  }

  function finishKeyRun() {
    const batch = run.take(section);
    if (!batch) return;
    if (!batch.ops.length) { host.onSyncChrome(); return; }
    if (host.isReadOnly()) host.onRender();
    else commit(section, batch.label, batch.ops, 'key', true, null, () => host.onRender());
  }

  function takeHistory(/** @type {'undo' | 'redo'} */ side) {
    if (!section || locked()) return false;
    const at = epoch;
    dropLift();
    if (!section || epoch !== at || locked()) return false;
    let res;
    try { res = history.preview(side, section); } catch (err) {
      host.onEmit('error', error(err, 'apply-failed'));
      return false;
    }
    if (!res) return false;
    const ops = tagOps(res.ops, section.id, rev);
    return submit(ops, rev, (post, nextRev) => {
      res.commit();
      section = res.section;
      rev = nextRev;
      proof.clear();
      if (res.selection !== undefined) {
        selected = res.selection ? [...res.selection.ids] : [];
        selGen += 1;
      }
      history.select(selObj());
      const gen = selGen;
      if (!syncView(at, true)) return;
      postSelect(post, gen);
      if (ops.length) post('ops', { ops: structuredClone(ops), rev: nextRev, history: side });
    }, (post, err) => {
      if (syncView(at, false)) post('error', error(err, 'rejected'));
    });
  }

  // Already accepted on the server. Record its inverse without emitting a second write.
  function receive({ prevRev, rev: next, actor, patch }) {
    if (!request.local() || locked() || !section || rev !== prevRev) return false;
    run.clear();
    cancelLift();
    section = history.gesture(section, actor, [patch], { actor }).section;
    rev = next;
    proof.clear();
    return syncView(++epoch, true);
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
    history: () => ({ ...history, receive }),
    pointerContext(/** @type {string} */ id) {
      if (!section || !selected.includes(id) || locked() || keys.lifted()) return null;
      return { section, frame: activeFrame(), epoch, ids: selected, selGen,
        fields: host.getFields?.(), flow: history.canReorder() };
    },
    get selected() { return [...selected]; },
    get rev() { return rev; },
    set rev(v) {
      const next = editorRev(v);
      if (next === rev) return;
      if (request.core()) request.clear(true);
      rev = next; proof.clear();
      if (run.clear()) host.onRender(); else host.onSyncChrome();
    },
    get accept() { return request.accept; },
    set accept(fn) { request.accept = fn; },
    get fieldRevs() { return request.fieldRevs; },
    set fieldRevs(value) { request.fieldRevs = value; },
    get epoch() { return epoch; },
    get selGen() { return selGen; },
    hasBlock: (/** @type {string} */ id) => Boolean(section?.blocks?.some((b) => b.id === id)),
    busy,
    isReadOnly: () => host.isReadOnly(),
    activeFrame,
    availableFrames: () => availableFrames(section),
    lifted: () => keys.lifted(),
    ...historyControls(() => history, busy),
    proofBlock: () => proof.blocker(rev, !busy() && !keys.lifted() && !run.preview, section),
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
    setSection(/** @type {unknown} */ value) {
      const { section: loaded = null, fault } = readStoredSection(value);
      if (fault) { host.onEmit('error', error({ message: fault }, 'invalid-section')); return; }
      if (!request.seed(loaded?.field_revs)) return;
      section = loaded; selected = []; rev = editorRev(loaded?._rev);
      reset(); host.onRender();
    },
    /** @param {EditorOp | EditorOp[]} ops @param {import('./commit.js').FocusPlan} target */
    apply(ops, label, target = null, arrange = false) {
      if (!section || busy()) return false;
      const refuseRo = () => (host.onEmit('error', error('Editor is readonly', 'readonly')), false);
      if (host.isReadOnly()) return refuseRo();
      const list = Array.isArray(ops) ? ops : [ops];
      if (!list.length) return false;
      const at = epoch;
      dropLift();
      if (busy() || !section || epoch !== at) return false;
      if (host.isReadOnly()) return refuseRo();
      return commit(section, stepLabel(label), list, !!target, arrange, target);
    },
    applyText(op, label, follow = null) {
      return this.apply(op, label, follow) ? request.textResult() : 'the editor refused the edit';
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
      if (!section || locked() || !selected.length) return false;
      const at = epoch, gen = selGen;
      if (run.interrupts(ev)) finishKeyRun();
      if (epoch !== at || selGen !== gen || locked()) return false;
      if (!run.preview && history.canReorder() && keys.reorder(section, selected, ev, commit)) return true;
      return handleMoveKey(keys, ev, {
        section: run.preview ?? section, ids: selected, frame: activeFrame, fields: host.getFields,
        drop: () => dropLift(true),
        cancel: () => { cancelLift(); syncView(epoch, 'key'); },
        nudge: (next) => { section = next; syncView(epoch, 'key'); },
        move(ops, label) {
          const chord = keyChord(ev);
          if (!chord) { commit(section, label, ops, 'key', true); return; }
          try { run.push(section, ops, label, chord); }
          catch (err) { host.onEmit('error', error(err, 'apply-failed')); return; }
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
