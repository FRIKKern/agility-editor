// <bp-agility>: Agility Editor custom element (seam 4, single renderer). Renders blocks by frame places, selects on
// pointer/Tab with BarkUI knit outline, moves via keys/ops/history, emits bp-agility:ops, and uses BarkUI chrome.

import { deepActiveElement, renderCanvas, syncSelection } from '../canvas/grid.js';
import { createChromeBar } from '../chrome/bar.js';
import { createController } from './controller.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../ops/place.js').ArrangeOp} ArrangeOp */

const DEFAULTS = { contract: '0.1', frame: 'wide', skin: 'neutral', scheme: 'system' };
/** @param {unknown} v @returns {v is Node} */
const isNode = (v) => Boolean(v && typeof v === 'object' && typeof /** @type {any} */ (v).nodeType === 'number');
/** @param {unknown} v @returns {v is Element} */
const isElem = (v) => Boolean(v && typeof v === 'object' && /** @type {any} */ (v).nodeType === 1);

export class BpAgility extends HTMLElement {
  static observedAttributes = ['doc-id', 'dataset', 'frame', 'skin', 'scheme', 'contract', 'readonly'];

  #mounted = false;
  #readySent = false;
  #renderDepth = 0;
  #renderGen = 0;
  #restoreFocus = false;
  #focusGen = 0;
  /** @type {ReturnType<typeof createChromeBar> | null} */ #chrome = null;
  /** @type {HTMLElement | null} */ #canvas = null;
  /** @type {ReturnType<typeof createController>} */ #ctrl;

  constructor() {
    super();
    this.#ctrl = createController({
      getFrame: () => this.frame,
      isReadOnly: () => this.readOnly,
      requiresAccept: () => Boolean(this.getAttribute('doc-id') || this.getAttribute('dataset')),
      hasFocus: () => this.#hasCanvasFocus(),
      canFocus: () => this.#canFocus(),
      onRender: () => { if (this.#mounted) this.#render(); },
      onSyncChrome: () => { if (this.#mounted) this.#syncChrome(); },
      onSyncSelection: () => this.#syncSelection(),
      onFocusSelected: () => this.#focusSelected(),
      onEmit: (name, detail) => this.#emit(name, detail),
    });
  }

  connectedCallback() {
    if (!this.#mounted) {
      const doc = this.ownerDocument;
      this.#chrome = createChromeBar(doc, {
        frame: this.#ctrl.activeFrame(),
        onFrame: (next) => this.#setFrame(next),
        onUndo: () => { this.undo(); },
      });
      this.#canvas = doc.createElement('div');
      this.#canvas.dataset.slot = 'agility-canvas';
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

  disconnectedCallback() { this.#readySent = false; }

  attributeChangedCallback(
    /** @type {string} */ name,
    /** @type {string | null} */ oldVal,
    /** @type {string | null} */ newVal,
  ) {
    if (oldVal === newVal) return;
    let rerender = name === 'frame';
    if (name === 'doc-id' || name === 'dataset') rerender = this.#ctrl.rebind() || rerender;
    else if ((name === 'readonly' && this.readOnly) || name === 'frame') {
      rerender = this.#ctrl.cancelLift() || rerender;
    }
    this.#syncHostAttrs();
    if (!this.#mounted) return;
    if (rerender) this.#render();
    else this.#syncChrome();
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

  /** @returns {Section | null} */
  get section() { return this.#ctrl.section; }
  /** @param {Section | null} value */
  set section(value) { this.#ctrl.setSection(value); }

  /** @param {ArrangeOp | ArrangeOp[]} ops @returns {boolean} */
  apply(ops) { return this.#ctrl.apply(ops); }
  undo() { return this.#ctrl.undo(); }
  redo() { return this.#ctrl.redo(); }
  focusBlock(/** @type {string} */ id) {
    if (!this.#ctrl.hasBlock(id)) return false;
    this.#focusGen += 1;
    return this.#ctrl.focusBlock(id);
  }

  #setFrame(/** @type {string} */ next) {
    if (!next || next === this.frame) return;
    const avail = this.#ctrl.availableFrames();
    if (avail.length && !avail.includes(next)) return;
    this.setAttribute('frame', next);
  }

  #syncHostAttrs() {
    this.setAttribute('data-skin', this.skin);
    this.setAttribute('data-color-scheme', this.scheme);
    this.toggleAttribute('data-readonly', this.readOnly);
  }

  #syncChrome() {
    if (!this.#chrome) return;
    this.#chrome.sync({
      frame: this.#ctrl.activeFrame(),
      frames: this.#ctrl.availableFrames(),
      canUndo: this.#ctrl.canUndo(),
      undoTitle: this.#ctrl.undoTitle(),
      readOnly: this.readOnly,
    });
  }

  #syncSelection() {
    if (!this.#canvas) return;
    syncSelection(this.#canvas, {
      selected: this.#ctrl.selected,
      lifted: this.#ctrl.lifted(),
      frameName: this.#ctrl.activeFrame(),
    });
  }

  #render() {
    if (!this.#canvas) return;
    const gen = ++this.#renderGen;
    const active = deepActiveElement(this.#canvas);
    if (active && this.#canvas.contains(active)) this.#restoreFocus = true;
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
      if (this.#restoreFocus) {
        this.#restoreFocus = false;
        if (this.#canFocus()) this.#focusSelected();
      }
    } finally {
      this.#renderDepth -= 1;
      if (this.#renderDepth === 0) this.#restoreFocus = false;
    }
  }

  #hasCanvasFocus() {
    if (!this.isConnected || !this.#canvas) return false;
    const active = deepActiveElement(this.#canvas);
    return Boolean(active && this.#canvas.contains(active));
  }

  #canFocus() {
    if (!this.isConnected || !this.#canvas) return false;
    const cur = deepActiveElement(this.#canvas);
    return !cur || cur === this.ownerDocument.body
      || cur === this.ownerDocument.documentElement || this.#canvas.contains(cur);
  }

  #focusSelected() {
    const ids = this.#ctrl.selected;
    if (!this.#canvas || !ids.length) return;
    const node = this.#canvas.querySelector(`[data-block-id="${CSS.escape(ids[0])}"]`);
    if (!isElem(node) || typeof /** @type {any} */ (node).focus !== 'function') return;
    const beforeGen = this.#renderGen;
    /** @type {HTMLElement} */ (node).focus({ preventScroll: true });
    if (beforeGen !== this.#renderGen) return;
    const liveId = this.#liveBlockId(deepActiveElement(this.#canvas));
    if (liveId && this.#ctrl.selected[0] !== liveId) this.#ctrl.setSelection([liveId]);
  }

  /**
   * The block id for an event target only when the target sits in a block that is currently rendered: connected,
   * inside this canvas, and present in the active section. A block detached by a nested render yields null.
   * @param {EventTarget | null} target @returns {string | null}
   */
  #liveBlockId(target) {
    const block = isElem(target) ? target.closest('[data-slot="agility-block"]') : null;
    if (!block || !block.isConnected || !this.#canvas?.contains(block)) return null;
    const id = block.getAttribute('data-block-id');
    return id && this.#ctrl.hasBlock(id) ? id : null;
  }

  #onFocusIn = (/** @type {Event} */ ev) => {
    if (this.#renderDepth) return;
    if (!isNode(ev.target) || !ev.target.isConnected || !this.#canvas?.contains(ev.target)) return;
    const active = deepActiveElement(this.#canvas);
    const id = active && this.#canvas.contains(active) ? this.#liveBlockId(active) : null;
    if (!id) return;
    const lifted = this.#ctrl.lifted();
    if (lifted && lifted.id !== id) {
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
    if (this.#renderDepth || !this.#ctrl.lifted()) return;
    if (!isNode(ev.target) || !ev.target.isConnected || !this.#canvas?.contains(ev.target)) return;
    const next = isNode(ev.relatedTarget) ? ev.relatedTarget : null;
    if (next && this.#canvas?.contains(next)) return;
    this.#ctrl.dropLift(false);
  };

  #onPointerDown = (/** @type {Event} */ ev) => {
    if (this.#renderDepth) return;
    if (!isNode(ev.target) || !ev.target.isConnected || !this.#canvas?.contains(ev.target)) {
      ev.preventDefault();
      return;
    }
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
    if (target && this.#ctrl.hasBlock(target)) {
      this.#ctrl.setSelection([target]);
      const cur = deepActiveElement(this.#canvas);
      const movedOut = cur !== beforeActive && !this.#canFocus();
      if (this.#ctrl.epoch === beforeEpoch && this.#ctrl.selected[0] === target
        && this.#focusGen === beforeFocus && !movedOut) this.#focusSelected();
      else if (this.#ctrl.selected[0] !== target || movedOut) ev.preventDefault();
    } else this.#ctrl.setSelection([]);
  };

  #onKeyDown = (/** @type {KeyboardEvent} */ ev) => {
    if (!isNode(ev.target) || !ev.target.isConnected || !this.contains(ev.target)) return;
    if (isElem(ev.target) && ev.target.closest('[data-slot="agility-bar"]')) return;
    if (ev.target !== this && !this.#canvas?.contains(ev.target)) return;
    if ((ev.metaKey || ev.ctrlKey) && !ev.altKey && ev.key.toLowerCase() === 'z') {
      ev.preventDefault();
      if (ev.shiftKey) this.redo();
      else this.undo();
      return;
    }
    if (this.#ctrl.handleKey(ev)) ev.preventDefault();
  };

  #emit(/** @type {string} */ name, /** @type {object} */ detail) {
    const EventCtor = this.ownerDocument?.defaultView?.CustomEvent ?? CustomEvent;
    this.dispatchEvent(new EventCtor(`bp-agility:${name}`, { bubbles: true, composed: true, detail }));
  }
}

if (typeof customElements !== 'undefined' && !customElements.get('bp-agility')) {
  customElements.define('bp-agility', BpAgility);
}
