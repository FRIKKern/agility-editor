import {
  canFocusCanvas, deepActiveElement, hasCanvasFocus, liveBlock, renderCanvas, selectionFocusTarget,
} from '../canvas/grid.js';
import { createPointer } from '../canvas/pointer.js';
import { STANDALONE_HISTORY } from '../history/stack.js';
import { createChromeBar } from '../chrome/bar.js';
import {
  bindCanvasKeys, createCanvas, deleteFromCanvas, isNode, isTextInput, previewPlaces, syncSelection,
} from './canvas-input.js';
import { createController } from './controller.js';
import { proofScope, requestPublish } from './proof.js';
/** @import { EditorOp } from './proof.js' */

export class BpAgility extends HTMLElement {
  static observedAttributes = ['doc-id', 'dataset', 'frame', 'skin', 'scheme', 'contract', 'readonly', 'draft-unsaved'];

  #mounted = false;
  #readySent = false;
  #renderDepth = 0;
  #renderGen = 0;
  #restoreFocus = null;
  #focusGen = 0;
  #chrome = null;
  #canvas = null;
  #pointer = null;
  #ctrl;
  /** @type {import('../model/bound-display.js').FieldTitles} */ fields;
  constructor() {
    super();
    this.#ctrl = createController({
      getFrame: () => this.frame, getFields: () => this.fields,
      isReadOnly: () => this.readOnly,
      requiresAccept: () => Boolean(this.getAttribute('doc-id') || this.getAttribute('dataset')),
      hasFocus: () => hasCanvasFocus(this.#canvas),
      canFocus: () => this.#canFocus(),
      onRender: () => { if (this.#mounted) this.#render(); },
      onPreview: (section, frame, ids) => {
        this.#pointer?.cancel();
        previewPlaces(this.#canvas, section, frame, ids);
        if (this.#ctrl.proof.isClean(this.rev)) this.#syncChrome();
      },
      onSyncChrome: () => { if (this.#mounted) this.#syncChrome(); },
      onSyncSelection: () => this.#syncSelection(),
      onFocusSelected: () => this.#focusSelected(),
      onEmit: this.#emit,
    });
  }

  connectedCallback() {
    if (!this.#mounted) {
      const doc = this.ownerDocument;
      this.#chrome = createChromeBar(doc, {
        frame: this.#ctrl.activeFrame(),
        onFrame: (next) => this.#setFrame(next),
        onUndo: () => this.undo(),
        onRedo: () => this.redo(),
        onPublishRequest: () => requestPublish(this, this.#emit),
      });
      this.#canvas = createCanvas(doc, this.#ctrl);
      this.#pointer = createPointer(this.#canvas, {
        context: this.#ctrl.pointerContext,
        commit: (ops, label) => this.#ctrl.apply(ops, label, null, true),
        click: (id) => this.#ctrl.focusBlock(id),
      });
      this.#canvas.addEventListener('pointerdown', this.#onPointerDown);
      this.#canvas.addEventListener('focusin', this.#onFocusIn);
      this.#canvas.addEventListener('focusout', this.#onFocusOut);
      bindCanvasKeys(this, this.#canvas, this.#ctrl, () => this.#pointer?.cancel());
      this.append(this.#chrome.bar, this.#canvas);
      this.#mounted = true;
    }
    this.#syncHostAttrs();
    this.#render();
    if (!this.#readySent) { this.#readySent = true; this.#emit('ready', { contract: this.contract }); }
  }

  disconnectedCallback() {
    this.#pointer?.cancel();
    this.#ctrl.cancelKeyRun();
    this.#readySent = false;
  }

  /** @param {string} name @param {string | null} oldVal @param {string | null} newVal */
  attributeChangedCallback(name, oldVal, newVal) {
    if (oldVal === newVal) return;
    let rerender = name === 'frame';
    if (name === 'doc-id' || name === 'dataset') rerender = this.#ctrl.rebind();
    else if (rerender || (name === 'readonly' && this.readOnly)) {
      if (rerender) this.#ctrl.finishKeyRun();
      else rerender = this.#ctrl.cancelKeyRun();
      rerender = this.#ctrl.cancelLift() || rerender;
    }
    this.#syncHostAttrs();
    if (this.#mounted) rerender ? this.#render() : this.#syncChrome();
  }
  get docId() { return this.getAttribute('doc-id') ?? ''; }
  set docId(v) { v ? this.setAttribute('doc-id', v) : this.removeAttribute('doc-id'); }
  get frame() { return this.getAttribute('frame') || 'wide'; }
  set frame(v) { this.setAttribute('frame', v || 'wide'); }
  get skin() { return this.getAttribute('skin') || 'neutral'; }
  set skin(v) { this.setAttribute('skin', v || 'neutral'); }
  get scheme() { return this.getAttribute('scheme') || 'system'; }
  set scheme(v) { this.setAttribute('scheme', v || 'system'); }
  get contract() { return this.getAttribute('contract') || '0.1'; }
  set contract(v) { this.setAttribute('contract', v || '0.1'); }
  get readOnly() { return this.hasAttribute('readonly'); }
  set readOnly(v) { this.toggleAttribute('readonly', !!v); }
  get rev() { return this.#ctrl.rev; }
  set rev(v) { this.#ctrl.rev = v; }
  get accept() { return this.#ctrl.accept; }
  set accept(fn) { this.#ctrl.accept = fn; }
  get selected() { return this.#ctrl.selected; }
  select(/** @type {string[]} */ ids) { this.#ctrl.select(ids); }

  get section() { return this.#ctrl.section; }
  set section(value) { this.#ctrl.setSection(value); }
  checkpoint() { return this.#ctrl.checkpoint(); }
  [STANDALONE_HISTORY]() { return this.#ctrl.history(); }
  get proofBundle() { return this.#ctrl.proof.proofBundle; }
  get proofProvider() { return this.#ctrl.proof.proofProvider; }
  set proofProvider(fn) { this.#ctrl.proof.proofProvider = fn; }
  setProof(/** @type {import('./proof.js').ProofBundle | null} */ bundle) { this.#ctrl.proof.setProof(bundle); }
  isProofClean() { return !this.#publishBlock(); }
  async proof() { return this.#ctrl.rawSection ? this.#ctrl.proof.run(proofScope(this)) : null; }
  apply(/** @type {EditorOp | EditorOp[]} */ ops, label) { return this.#ctrl.apply(ops, label); }
  deleteBlock(focusFromPanel = false) {
    return !!this.#canvas && deleteFromCanvas(this.#canvas, this.#ctrl, focusFromPanel);
  }
  undo() { return this.#ctrl.undo(); }
  redo() { return this.#ctrl.redo(); }
  canRedo() { return this.#ctrl.canRedo(); }
  redoTitle() { return this.#ctrl.redoTitle(); }
  focusBlock(/** @type {string} */ id) {
    if (!this.#ctrl.hasBlock(id)) return false;
    this.#focusGen += 1;
    return this.#ctrl.focusBlock(id);
  }

  #setFrame(/** @type {string} */ next) {
    const avail = this.#ctrl.availableFrames();
    if (next && next !== this.frame && (!avail.length || avail.includes(next))) this.frame = next;
  }

  #publishBlock() { return this.hasAttribute('draft-unsaved') ? 'Save the draft first' : this.#ctrl.proofBlock(); }

  #syncHostAttrs() {
    this.setAttribute('data-skin', this.skin);
    this.setAttribute('data-color-scheme', this.scheme);
    this.toggleAttribute('data-readonly', this.readOnly);
  }

  #syncChrome() {
    this.#pointer?.check();
    this.#chrome?.sync({
      frame: this.#ctrl.activeFrame(),
      frames: this.#ctrl.availableFrames(),
      canUndo: this.#ctrl.canUndo(),
      undoTitle: this.#ctrl.undoTitle(), canRedo: this.canRedo(), redoTitle: this.redoTitle(),
      proofBlock: this.#publishBlock(),
      readOnly: this.readOnly,
    });
  }

  #syncSelection() {
    this.#pointer?.check();
    if (!this.#canvas) return;
    syncSelection(this.#canvas, {
      selected: this.#ctrl.selected,
      lifted: this.#ctrl.lifted(),
      frameName: this.#ctrl.activeFrame(),
    });
  }

  #render() {
    const canvas = this.#canvas;
    if (!canvas) return;
    this.#pointer?.cancel();
    const gen = ++this.#renderGen;
    const active = deepActiveElement(canvas);
    if (active && canvas.contains(active)) this.#restoreFocus = active;
    this.#renderDepth += 1;
    try {
      const painted = renderCanvas(canvas, this.#ctrl.rawSection, this.#ctrl.activeFrame(), {
        selected: this.#ctrl.selected,
        lifted: this.#ctrl.lifted(), fields: this.fields,
      });
      if (!painted || gen !== this.#renderGen) return;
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
    const node = ids.length ? selectionFocusTarget(this.#canvas, ids[0], this.readOnly ? null : prev) : this.#canvas;
    if (typeof node?.focus !== 'function') return;
    const beforeGen = this.#renderGen;
    node.focus({ preventScroll: true });
    if (beforeGen !== this.#renderGen) return;
    const liveId = this.#liveBlockId(deepActiveElement(this.#canvas));
    if (liveId && !this.#ctrl.selected.includes(liveId)) this.#ctrl.setSelection([liveId]);
  }

  /** @param {EventTarget | null} target @returns {string | null} */
  #liveBlockId(target) {
    const id = liveBlock(this.#canvas, target)?.dataset.blockId;
    return id && this.#ctrl.hasBlock(id) ? id : null;
  }

  #inCanvas(/** @type {EventTarget | null} */ node) {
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
    this.#ctrl.dropLift(false);
  };

  #onPointerDown = (/** @type {PointerEvent} */ ev) => {
    if (this.#renderDepth || !ev.isPrimary) return;
    if (!this.#inCanvas(ev.target)) {
      ev.preventDefault();
      return;
    }
    if (isTextInput(ev)) return;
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

  #emit = (/** @type {string} */ name, /** @type {object} */ detail) => {
    const EventCtor = this.ownerDocument?.defaultView?.CustomEvent ?? CustomEvent;
    this.dispatchEvent(new EventCtor(`bp-agility:${name}`, { bubbles: true, composed: true, detail }));
  };
}

if (typeof customElements !== 'undefined' && !customElements.get('bp-agility')) {
  customElements.define('bp-agility', BpAgility);
}
