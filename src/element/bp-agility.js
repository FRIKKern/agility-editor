import {
  canFocusCanvas, deepActiveElement, hasCanvasFocus, liveBlock, renderCanvas, selectionFocusTarget, syncSelection,
} from '../canvas/grid.js';
import { createPointer } from '../canvas/pointer.js';
import { createChromeBar } from '../chrome/bar.js';
import { createCanvas, handleCanvasKey, isTextInput } from './canvas-input.js';
import { createController } from './controller.js';
import { proofScope, requestPublish } from './proof.js';

/** @import {EditorOp} from './proof.js' */
const DEFAULTS = { contract: '0.1', frame: 'wide', skin: 'neutral', scheme: 'system' };
/** @param {unknown} v @returns {v is Node} */
const isNode = (v) => Boolean(v && typeof v === 'object' && typeof /** @type {any} */ (v).nodeType === 'number');

export class BpAgility extends HTMLElement {
  static observedAttributes = ['doc-id', 'dataset', 'frame', 'skin', 'scheme', 'contract', 'readonly'];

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

  constructor() {
    super();
    this.#ctrl = createController({
      getFrame: () => this.frame,
      isReadOnly: () => this.readOnly,
      requiresAccept: () => Boolean(this.getAttribute('doc-id') || this.getAttribute('dataset')),
      hasFocus: () => hasCanvasFocus(this.#canvas),
      canFocus: () => this.#canFocus(),
      onRender: () => { if (this.#mounted) this.#render(); },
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
        commit: (ops, label) => this.#ctrl.apply(ops, label),
        click: (id) => this.#ctrl.focusBlock(id),
      });
      this.#canvas.addEventListener('pointerdown', this.#onPointerDown);
      this.#canvas.addEventListener('focusin', this.#onFocusIn);
      this.#canvas.addEventListener('focusout', this.#onFocusOut);
      this.addEventListener('keydown', this.#onKeyDown);
      this.append(this.#chrome.bar, this.#canvas);
      this.#mounted = true;
    }
    this.#syncHostAttrs();
    this.#render();
    if (!this.#readySent) { this.#readySent = true; this.#emit('ready', { contract: this.contract }); }
  }

  disconnectedCallback() {
    this.#pointer?.cancel();
    this.#readySent = false;
  }

  /** @param {string} name @param {string | null} oldVal @param {string | null} newVal */
  attributeChangedCallback(name, oldVal, newVal) {
    if (oldVal === newVal) return;
    let rerender = name === 'frame';
    if (name === 'doc-id' || name === 'dataset') rerender = this.#ctrl.rebind();
    else if (rerender || (name === 'readonly' && this.readOnly)) {
      rerender = this.#ctrl.cancelLift() || rerender;
    }
    this.#syncHostAttrs();
    if (this.#mounted) rerender ? this.#render() : this.#syncChrome();
  }

  get docId() { return this.getAttribute('doc-id') ?? ''; }
  set docId(v) { v ? this.setAttribute('doc-id', v) : this.removeAttribute('doc-id'); }
  get frame() { return this.getAttribute('frame') || DEFAULTS.frame; }
  set frame(v) { this.setAttribute('frame', v || DEFAULTS.frame); }
  get skin() { return this.getAttribute('skin') || DEFAULTS.skin; }
  set skin(v) { this.setAttribute('skin', v || DEFAULTS.skin); }
  get scheme() { return this.getAttribute('scheme') || DEFAULTS.scheme; }
  set scheme(v) { this.setAttribute('scheme', v || DEFAULTS.scheme); }
  get contract() { return this.getAttribute('contract') || DEFAULTS.contract; }
  set contract(v) { this.setAttribute('contract', v || DEFAULTS.contract); }
  get readOnly() { return this.hasAttribute('readonly'); }
  set readOnly(v) { this.toggleAttribute('readonly', Boolean(v)); }
  get rev() { return this.#ctrl.rev; }
  set rev(v) { this.#ctrl.rev = v; }
  get accept() { return this.#ctrl.accept; }
  set accept(fn) { this.#ctrl.accept = fn; }
  get selected() { return this.#ctrl.selected; }
  select(/** @type {string[]} */ ids) { this.#ctrl.select(ids); }

  get section() { return this.#ctrl.section; }
  set section(value) { this.#ctrl.setSection(value); }
  checkpoint() { return this.#ctrl.checkpoint(); }

  get proofBundle() { return this.#ctrl.proof.proofBundle; }
  get proofProvider() { return this.#ctrl.proof.proofProvider; }
  set proofProvider(fn) { this.#ctrl.proof.proofProvider = fn; }
  setProof(/** @type {import('./proof.js').ProofBundle | null} */ bundle) { this.#ctrl.proof.setProof(bundle); }
  isProofClean() { return this.#ctrl.isProofClean(); }
  async proof() { return this.#ctrl.rawSection ? this.#ctrl.proof.run(proofScope(this)) : null; }
  apply(/** @type {EditorOp | EditorOp[]} */ ops, label) { return this.#ctrl.apply(ops, label); }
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

  #syncHostAttrs() {
    this.setAttribute('data-skin', this.skin);
    this.setAttribute('data-color-scheme', this.scheme);
    this.toggleAttribute('data-readonly', this.readOnly);
  }

  #syncChrome() {
    this.#pointer?.check();
    if (!this.#chrome) return;
    this.#chrome.sync({
      frame: this.#ctrl.activeFrame(),
      frames: this.#ctrl.availableFrames(),
      canUndo: this.#ctrl.canUndo(),
      undoTitle: this.#ctrl.undoTitle(), canRedo: this.canRedo(), redoTitle: this.redoTitle(),
      proofClean: this.isProofClean(),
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
    if (!this.#canvas) return;
    this.#pointer?.cancel();
    const gen = ++this.#renderGen;
    const active = deepActiveElement(this.#canvas);
    if (active && this.#canvas.contains(active)) this.#restoreFocus = active;
    this.#renderDepth += 1;
    try {
      const painted = renderCanvas(this.#canvas, this.#ctrl.rawSection, this.#ctrl.activeFrame(), {
        selected: this.#ctrl.selected,
        lifted: this.#ctrl.lifted(),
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
    if (!this.#canvas || !ids.length) return;
    const node = selectionFocusTarget(this.#canvas, ids[0], this.readOnly ? null : prev);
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
    const id = this.#liveBlockId(deepActiveElement(this.#canvas));
    if (!id || this.#ctrl.selected.includes(id)) return;
    if (this.#ctrl.lifted()) {
      const beforeEpoch = this.#ctrl.epoch, beforeSel = this.#ctrl.selGen, beforeFocus = this.#focusGen;
      this.#ctrl.dropLift(false);
      if (this.#ctrl.epoch !== beforeEpoch || this.#ctrl.selGen !== beforeSel
        || this.#focusGen !== beforeFocus || !this.#ctrl.hasBlock(id) || !this.#canFocus()) return;
      this.#ctrl.setSelection([id]);
      if (this.#ctrl.epoch === beforeEpoch && this.#ctrl.selected[0] === id
        && this.#focusGen === beforeFocus && this.#canFocus()) this.#focusSelected();
      return;
    }
    this.#ctrl.setSelection([id]);
  };

  #onFocusOut = (/** @type {FocusEvent} */ ev) => {
    if (this.#renderDepth || !this.#ctrl.lifted() || !this.#inCanvas(ev.target)) return;
    if (this.#inCanvas(ev.relatedTarget)) return;
    this.#ctrl.dropLift(false);
  };

  #onPointerDown = (/** @type {PointerEvent} */ ev) => {
    if (this.#renderDepth || !ev.isPrimary) return;
    if (!this.#inCanvas(ev.target)) {
      ev.preventDefault();
      return;
    }
    if (isTextInput(ev)) return;
    const target = this.#liveBlockId(ev.target);
    const beforeActive = deepActiveElement(this.#canvas);
    const beforeEpoch = this.#ctrl.epoch, beforeSel = this.#ctrl.selGen, beforeFocus = this.#focusGen;
    if (this.#ctrl.lifted()) {
      this.#ctrl.dropLift(false);
      if (this.#ctrl.epoch !== beforeEpoch || this.#ctrl.selGen !== beforeSel
        || this.#focusGen !== beforeFocus || !this.#canFocus()) {
        ev.preventDefault();
        return;
      }
    }
    if (!target || !this.#ctrl.hasBlock(target)) { this.select([]); return; }
    const toggle = ev.button === 0 && ev.shiftKey && !/** @type {Element} */ (ev.target).closest('[data-resize]');
    const ids = this.#ctrl.selected;
    if (!toggle && ids.length > 1 && this.#pointer?.start(ev, target)) {
      this.#focusSelected();
      if (!hasCanvasFocus(this.#canvas)) this.#pointer.cancel();
      return;
    }
    const expected = beforeSel + Number(toggle || ids.length !== 1 || ids[0] !== target);
    if (toggle) { ev.preventDefault(); this.#ctrl.toggleBlock(target); }
    else this.#ctrl.setSelection([target]);
    const movedOut = deepActiveElement(this.#canvas) !== beforeActive && !this.#canFocus();
    if (this.#ctrl.epoch !== beforeEpoch || this.#ctrl.selGen !== expected || this.#focusGen !== beforeFocus
      || movedOut) { ev.preventDefault(); return; }
    this.#focusSelected();
    if (!toggle && this.#ctrl.epoch === beforeEpoch && this.#focusGen === beforeFocus && hasCanvasFocus(this.#canvas)) {
      this.#pointer?.start(ev, target);
    }
  };

  #onKeyDown = (/** @type {KeyboardEvent} */ ev) => {
    if (ev.defaultPrevented || !isNode(ev.target) || !ev.target.isConnected || !this.contains(ev.target)) return;
    const target = /** @type {Element} */ (ev.target);
    if (target.closest?.('[data-slot="agility-bar"]')) return;
    if ((ev.target !== this && !this.#canvas?.contains(ev.target)) || isTextInput(ev)) return;
    if (ev.key === 'Escape' && this.#pointer?.cancel()) { ev.preventDefault(); return; }
    handleCanvasKey(ev, this, this.#ctrl.handleKey);
  };

  #emit = (/** @type {string} */ name, /** @type {object} */ detail) => {
    const EventCtor = this.ownerDocument?.defaultView?.CustomEvent ?? CustomEvent;
    this.dispatchEvent(new EventCtor(`bp-agility:${name}`, { bubbles: true, composed: true, detail }));
  };
}

if (typeof customElements !== 'undefined' && !customElements.get('bp-agility')) {
  customElements.define('bp-agility', BpAgility);
}
