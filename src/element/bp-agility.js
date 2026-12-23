import {
  canFocusCanvas, deepActiveElement, drawingWaits, hasCanvasFocus, keepRoom, liveBlock, renderCanvas,
  selectionFocusTarget,
} from '../canvas/grid.js';
import { createPointer } from '../canvas/pointer.js';
import { CANVAS_WORDS } from '../canvas/prose.js';
import { STANDALONE_HISTORY } from '../history/stack.js';
import { createChromeBar } from '../chrome/bar.js';
import {
  bindCanvasKeys, createCanvas, isNode, isTextInput, previewPlaces, syncSelection,
} from './canvas-input.js';
import { createController } from './controller.js';
import { fitFrame } from './fit-frame.js';
import { afterStep, chromeState, revealBlock, publishBlock, settleFieldSteps } from './history-view.js';
import { rebind, replacePage, sayKey, stopLooking } from './key-note.js';
import { fenceReviews, locked, ReflectedAttrs, syncHostAttrs } from './host-attrs.js';
import { proofScope, requestPublish } from './proof.js';
/** @import { EditorOp } from './proof.js' */

export class BpAgility extends ReflectedAttrs {
  #mounted = false;
  #renderDepth = 0;
  #renderGen = 0;
  #restoreFocus = null;
  #focusGen = 0;
  #chrome = null;
  #canvas = null;
  #pointer = null;
  #ctrl;
  #fit = fitFrame(this, () => this.#ctrl.availableFrames());
  constructor() {
    super();
    this.#ctrl = fenceReviews(this, createController({
      getDocument: () => this.ownerDocument,
      getFrame: () => this.frame, getFields: () => this.fields, getValues: () => this.values,
      isReadOnly: () => locked(this),
      getContract: () => this.contract,
      requiresAccept: () => !!(this.docId || this.getAttribute('dataset')),
      hasFocus: () => hasCanvasFocus(this.#canvas),
      canFocus: () => this.#canFocus(),
      onRender: () => { if (this.#mounted) this.#render(); },
      onPreview: (section, frame, ids) => {
        this.#pointer?.cancel();
        previewPlaces(this.#canvas, section, frame, ids);
        if (this.#ctrl.proof.isClean(this.rev)) this.#syncChrome();
        revealBlock(this.#canvas);
      },
      onSyncChrome: () => { if (this.#mounted) this.#syncChrome(); },
      onSyncSelection: () => this.#syncSelection(),
      onFocusSelected: (reveal) => {
        this.#focusSelected();
        if (reveal) revealBlock(this.#canvas);
      },
      onSay: (text, how) => sayKey(this.#canvas, text, how),
      onEmit: (name, detail) => {
        if (name === 'ops') settleFieldSteps(this, detail);
        this.emit(name, detail);
        if (name === 'ops') afterStep(this.#canvas, this.#ctrl, detail, () => revealBlock(this.#canvas));
      },
    }));
  }

  refreshValues() { if (this.#mounted) this.#render(); }

  connectedCallback() {
    if (!this.#mounted) {
      const doc = this.ownerDocument;
      this.#canvas = createCanvas(doc, this.#ctrl);
      this.#canvas.setAttribute('style', CANVAS_WORDS);
      this.#pointer = createPointer(this.#canvas, {
        context: this.#ctrl.pointerContext,
        commit: this.#ctrl.drag,
        click: (id) => this.#ctrl.focusBlock(id),
      });
      this.#canvas.addEventListener('pointerdown', this.#onPointerDown);
      this.#canvas.addEventListener('focusin', this.#onFocusIn);
      this.#canvas.addEventListener('focusout', this.#onFocusOut);
      bindCanvasKeys(this, this.#canvas, this.#ctrl, () => this.#pointer?.cancel());
      this.#chrome = createChromeBar(doc, {
        frame: this.#ctrl.activeFrame(),
        onFrame: (next) => this.#fit.pick(next),
        onUndo: () => this.undo(),
        onRedo: () => this.redo(),
        onPublishRequest: () => requestPublish(this, this.emit),
        undoKeysTarget: this,
      });
      this.append(this.#chrome.bar, this.#canvas);
      this.#mounted = true;
    }
    this.#fit.observe();
    syncHostAttrs(this);
    this.#render();
    super.connectedCallback();
  }

  disconnectedCallback() {
    this.#pointer?.cancel();
    this.#ctrl.disconnectKeys();
    this.#fit.disconnect();
    stopLooking(this.#canvas);
    super.disconnectedCallback();
  }

  /** @param {string} name @param {string | null} oldVal @param {string | null} newVal */
  attributeChangedCallback(name, oldVal, newVal) {
    if (oldVal === newVal || (name === 'contract' && (oldVal ?? '0.1') === this.contract)) return;
    let rerender = name === 'frame';
    if (['doc-id', 'dataset', 'contract'].includes(name)) rerender = rebind(this.#canvas, this.#ctrl);
    else if (rerender || (name === 'readonly' && this.readOnly)) {
      if (rerender) this.#ctrl.finishKeyRun();
      else rerender = this.#ctrl.cancelKeyRun();
      rerender = this.#ctrl.cancelLift() || rerender;
    }
    syncHostAttrs(this);
    if (this.#mounted) rerender ? this.#render() : this.#syncChrome();
    if (name === 'contract') this.announceContract();
    if (/^readonly$|saving/.test(name) && !this.readOnly) this.#ctrl.resumeKeys(this.hasAttribute('draft-unsaved'));
  }
  get frame() { return this.getAttribute('frame') || this.#fit.frame; }
  set frame(v) { this.setAttribute('frame', v || 'wide'); }
  get rev() { return this.#ctrl.rev; }
  set rev(v) { this.#ctrl.rev = v; }
  get accept() { return this.#ctrl.accept; }
  set accept(fn) { this.#ctrl.accept = fn; }
  /** @type {import('./commit.js').CoreAcceptor | null} */
  get acceptor() { return this.accept; }
  set acceptor(fn) { this.accept = fn; }
  get fieldRevs() { return this.#ctrl.fieldRevs; }
  set fieldRevs(v) { this.#ctrl.fieldRevs = v; }
  get selected() { return this.#ctrl.selected; }
  select(/** @type {string[]} */ ids) { this.#ctrl.select(ids); }

  get section() { return this.#ctrl.section; }
  set section(value) { replacePage(this.#canvas, this.#ctrl, value); }
  checkpoint() { return this.#ctrl.checkpoint(); }
  [STANDALONE_HISTORY]() { return this.#ctrl.history(); }
  get proofBundle() { return this.#ctrl.proof.proofBundle; }
  get proofProvider() { return this.#ctrl.proof.proofProvider; }
  set proofProvider(fn) { this.#ctrl.proof.proofProvider = fn; }
  setProof(/** @type {import('./proof.js').ProofBundle|null} */ bundle) { this.#ctrl.proof.setProof(bundle); }
  isProofClean() { return !publishBlock(this, this.#ctrl); }
  async proof() { return this.#ctrl.rawSection ? this.#ctrl.proof.run(proofScope(this)) : null; }
  apply(/** @type {EditorOp|EditorOp[]} */ ops, label, quote = '', from) {
    if (quote && this.#canvas) return this.#canvas.insertQuote(ops, label, quote, from);
    return this.#ctrl.apply(ops, label);
  }
  deleteBlock(panel = false) { return this.#canvas?.deleteBlock(panel) ?? false; }
  undo() { return this.#canvas?.step('undo') ?? this.#ctrl.undo(); }
  redo() { return this.#canvas?.step('redo') ?? this.#ctrl.redo(); }
  canRedo() { return this.#ctrl.canRedo(); }
  redoTitle() { return this.#ctrl.redoTitle(); }
  focusBlock(/** @type {string} */ id) {
    if (!this.#ctrl.hasBlock(id)) return false;
    this.#focusGen += 1;
    return this.#ctrl.focusBlock(id);
  }

  #syncChrome() {
    this.#pointer?.check();
    this.#chrome?.sync(chromeState(this, this.#ctrl));
  }

  #syncSelection() {
    this.#pointer?.check();
    if (!this.#canvas) return;
    syncSelection(this.#canvas, {
      selected: this.#ctrl.selected,
      section: this.#ctrl.rawSection,
      lifted: this.#ctrl.lifted(),
      frameName: this.#ctrl.activeFrame(),
    });
  }

  #render() {
    const canvas = this.#canvas;
    if (!canvas || drawingWaits(canvas, this.#ctrl.epoch, () => this.#render())) return;
    this.#pointer?.cancel();
    const gen = ++this.#renderGen;
    const active = deepActiveElement(canvas);
    if (active && canvas.contains(active)) this.#restoreFocus = active;
    this.#renderDepth += 1;
    try {
      const painted = renderCanvas(canvas, this.#ctrl.rawSection, this.#ctrl.activeFrame(), {
        selected: this.#ctrl.selected,
        lifted: this.#ctrl.lifted(), fields: this.fields, values: this.values, fitContent: true,
      });
      if (!painted || gen !== this.#renderGen) return;
      keepRoom(canvas);
      this.#syncSelection();
      this.#syncChrome();
      if (gen !== this.#renderGen) return;
      const restore = this.#restoreFocus;
      this.#restoreFocus = null;
      if (restore && this.#canFocus()) this.#focusSelected(restore);
    } finally {
      this.#renderDepth -= 1;
      if (this.#renderDepth === 0) this.#restoreFocus = null;
    }
  }

  #canFocus() { return canFocusCanvas(this.#canvas); }

  #focusSelected(/** @type {Element | null} */ prev = null) {
    const ids = this.#ctrl.selected;
    if (!this.#canvas) return;
    const node = ids.length ? selectionFocusTarget(this.#canvas, ids[0], locked(this) ? null : prev) : this.#canvas;
    if (typeof node?.focus !== 'function') return;
    const beforeGen = this.#renderGen;
    node.focus({ preventScroll: true });
    if (beforeGen !== this.#renderGen) return;
    const liveId = this.#liveBlockId(deepActiveElement(this.#canvas));
    if (liveId && !this.#ctrl.selected.includes(liveId)) this.#ctrl.setSelection([liveId]);
  }

  /** @param {EventTarget|null} target @returns {string|null} */
  #liveBlockId(target) {
    const id = liveBlock(this.#canvas, target)?.dataset.blockId;
    return id && this.#ctrl.hasBlock(id) ? id : null;
  }

  #inCanvas(/** @type {EventTarget|null} */ node) {
    return isNode(node) && node.isConnected && this.#canvas?.contains(node);
  }

  #onFocusIn = (/** @type {Event} */ ev) => {
    if (this.#renderDepth || !this.#inCanvas(ev.target)) return;
    const ctrl = this.#ctrl;
    const id = this.#liveBlockId(deepActiveElement(this.#canvas));
    if (!id || ctrl.selected.includes(id)) { ctrl.finishKeyRun(); return; }
    if (ctrl.lifted() || ctrl.keyRunActive()) {
      const beforeEpoch = ctrl.epoch, beforeSel = ctrl.selGen, beforeFocus = this.#focusGen;
      ctrl.dropLift(false);
      if (ctrl.epoch !== beforeEpoch || ctrl.selGen !== beforeSel
        || this.#focusGen !== beforeFocus || !ctrl.hasBlock(id) || !this.#canFocus()) return;
      ctrl.setSelection([id]);
      if (ctrl.epoch === beforeEpoch && ctrl.selected[0] === id
        && this.#focusGen === beforeFocus && this.#canFocus()) this.#focusSelected();
      return;
    }
    ctrl.setSelection([id]);
  };

  #onFocusOut = (/** @type {FocusEvent} */ ev) => {
    if (this.#renderDepth || !this.#inCanvas(ev.target) || this.#inCanvas(ev.relatedTarget)) return;
    this.#ctrl.endKeys();
    this.#ctrl.dropLift(false);
  };

  #onPointerDown = (/** @type {PointerEvent} */ ev) => {
    if (this.#renderDepth || !ev.isPrimary) return;
    if (!this.#inCanvas(ev.target)) {
      ev.preventDefault();
      return;
    }
    if (isTextInput(ev)) return;
    this.#ctrl.endKeys();
    const ctrl = this.#ctrl, target = this.#liveBlockId(ev.target);
    const beforeActive = deepActiveElement(this.#canvas);
    const beforeEpoch = ctrl.epoch, beforeSel = ctrl.selGen, beforeFocus = this.#focusGen;
    if (ctrl.lifted() || ctrl.keyRunActive()) {
      ctrl.dropLift(false);
      if (ctrl.epoch !== beforeEpoch || ctrl.selGen !== beforeSel
        || this.#focusGen !== beforeFocus || !this.#canFocus()) {
        ev.preventDefault();
        return;
      }
    }
    if (!target || !ctrl.hasBlock(target)) { this.select([]); return; }
    const toggle = ev.button === 0 && ev.shiftKey && !/** @type {Element} */ (ev.target).closest('[data-resize]');
    const ids = ctrl.selected;
    if (!toggle && ids.length > 1 && this.#pointer?.start(ev, target)) {
      this.#focusSelected();
      if (!hasCanvasFocus(this.#canvas)) this.#pointer.cancel();
      return;
    }
    const expected = beforeSel + Number(toggle || ids.length !== 1 || ids[0] !== target);
    if (toggle) { ev.preventDefault(); ctrl.toggleBlock(target); }
    else ctrl.setSelection([target]);
    const movedOut = deepActiveElement(this.#canvas) !== beforeActive && !this.#canFocus();
    if (ctrl.epoch !== beforeEpoch || ctrl.selGen !== expected || this.#focusGen !== beforeFocus
      || movedOut) { ev.preventDefault(); return; }
    this.#focusSelected();
    if (!toggle && ctrl.epoch === beforeEpoch && this.#focusGen === beforeFocus && hasCanvasFocus(this.#canvas)) {
      this.#pointer?.start(ev, target);
    }
  };
}

if (typeof customElements !== 'undefined' && !customElements.get('bp-agility')) {
  customElements.define('bp-agility', BpAgility);
}
