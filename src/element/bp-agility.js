// <bp-agility>: the Agility Editor custom element (seam 4, the single renderer allowed by ratchet.json).
// Draws a section's blocks positioned by the active frame's places, selects blocks with BarkUI's knit outline,
// moves selected blocks with arrow keys (and Space lift/drop) via src/core/keys, src/ops and src/history, and
// renders chrome solely with BarkUI parts (ui-segmented-control frame switch, ui-button Undo).

import { validateSection } from '../model/place.js';
import { applyOp, OpRefused } from '../ops/place.js';
import { createStack } from '../history/stack.js';
import { createKeyLift } from '../core/keys/lift.js';
import { renderCanvas, resolvePlaces, syncSelection } from '../canvas/grid.js';
import { createChromeBar } from '../chrome/bar.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../ops/place.js').ArrangeOp} ArrangeOp */

const DEFAULTS = { contract: '0.1', frame: 'wide', skin: 'neutral', scheme: 'system' };

export class BpAgility extends HTMLElement {
  static observedAttributes = ['doc-id', 'dataset', 'frame', 'skin', 'scheme', 'contract', 'readonly'];

  /** @type {Section | null} */ #section = null;
  /** @type {string[]} */ #selected = [];
  /** @type {any[]} */ #liftedOps = [];
  /** @type {any[] | null} */ #capture = null;
  #mounted = false;
  #readySent = false;
  /** @type {ReturnType<typeof createChromeBar> | null} */ #chrome = null;
  /** @type {HTMLElement | null} */ #canvas = null;
  /** @type {ReturnType<typeof createStack>} */ #history;
  /** @type {ReturnType<typeof createKeyLift>} */ #keys;

  constructor() {
    super();
    this.#resetControllers();
  }

  #resetControllers() {
    /** @type {(sec: Section, op: ArrangeOp) => { section: Section, inverse: ArrangeOp }} */
    const apply = (sec, op) => {
      const res = applyOp(sec, op);
      if (this.#capture) this.#capture.push(op.section === undefined ? { ...op, section: sec.id } : op);
      return res;
    };
    this.#history = createStack({ apply });
    this.#keys = createKeyLift({
      history: this.#history,
      apply,
      boxes: (sec, frame) => resolvePlaces(sec, frame),
    });
    this.#liftedOps = [];
  }

  connectedCallback() {
    if (!this.#mounted) {
      const doc = this.ownerDocument;
      this.#chrome = createChromeBar(doc, {
        frame: this.frame,
        onFrame: (next) => this.#setFrame(next),
        onUndo: () => { this.undo(); },
      });
      this.#canvas = doc.createElement('div');
      this.#canvas.dataset.slot = 'agility-canvas';
      this.#canvas.addEventListener('pointerdown', this.#onPointerDown);
      this.addEventListener('keydown', this.#onKeyDown);
      this.append(this.#chrome.bar, this.#canvas);
      this.#mounted = true;
    }
    this.#syncHostAttrs();
    this.#render();
    if (!this.#readySent) {
      this.#readySent = true;
      this.#emit('ready', { contract: this.contract });
    }
  }

  disconnectedCallback() { this.#readySent = false; }

  attributeChangedCallback(
    /** @type {string} */ name,
    /** @type {string | null} */ oldVal,
    /** @type {string | null} */ newVal,
  ) {
    if (oldVal === newVal) return;
    if ((name === 'readonly' && this.readOnly) || name === 'frame') this.#dropLift();
    this.#syncHostAttrs();
    if (!this.#mounted) return;
    if (name === 'frame') this.#render();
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
  get selected() { return [...this.#selected]; }

  /** @returns {Section | null} */
  get section() { return this.#section ? structuredClone(this.#section) : null; }

  /** @param {Section | null} value */
  set section(value) {
    if (value === null || value === undefined) {
      this.#section = null;
      this.#selected = [];
      this.#resetControllers();
      if (this.#mounted) this.#render();
      return;
    }
    const findings = validateSection(value);
    if (findings.length) {
      this.#emit('error', { code: 'invalid-section', message: findings[0].message });
      return;
    }
    this.#section = structuredClone(value);
    this.#selected = [];
    this.#resetControllers();
    if (this.#mounted) this.#render();
  }

  /** @param {ArrangeOp | ArrangeOp[]} ops @returns {boolean} */
  apply(ops) {
    if (!this.#section) return false;
    if (this.readOnly) {
      this.#emit('error', { code: 'readonly', message: 'Editor is readonly' });
      return false;
    }
    const list = Array.isArray(ops) ? ops : [ops];
    if (!list.length) return false;
    this.#dropLift();
    const sel = this.#selectionObj();
    const captured = [];
    this.#capture = captured;
    try {
      this.#section = this.#history.gesture(this.#section, 'Edit', list, { before: sel, after: sel }).section;
    } catch (err) {
      const code = err instanceof OpRefused ? err.code : 'apply-failed';
      this.#emit('error', { code, message: err instanceof Error ? err.message : String(err) });
      return false;
    } finally {
      this.#capture = null;
    }
    this.#render();
    this.#emit('ops', { ops: captured });
    return true;
  }

  undo() { return this.#takeHistory('undo'); }
  redo() { return this.#takeHistory('redo'); }

  focusBlock(/** @type {string} */ id) {
    if (!this.#section || !this.#section.blocks.some((b) => b.id === id)) return false;
    this.#setSelection([id]);
    this.#focusSelected();
    return true;
  }

  #takeHistory(/** @type {'undo' | 'redo'} */ side) {
    if (!this.#section || this.readOnly) return false;
    this.#dropLift();
    const captured = [];
    this.#capture = captured;
    let res;
    try {
      res = side === 'undo' ? this.#history.undo(this.#section) : this.#history.redo(this.#section);
    } finally {
      this.#capture = null;
    }
    if (!res) return false;
    this.#section = res.section;
    const prev = this.#selected.join(',');
    if (res.selection !== undefined) this.#selected = res.selection ? [...res.selection.ids] : [];
    this.#render();
    this.#focusSelected();
    if (this.#selected.join(',') !== prev) this.#emit('select', { ids: [...this.#selected] });
    if (captured.length) this.#emit('ops', { ops: captured });
    return true;
  }

  #setFrame(/** @type {string} */ next) {
    if (next && next !== this.frame) this.setAttribute('frame', next);
  }

  #syncHostAttrs() {
    this.setAttribute('data-skin', this.skin);
    this.setAttribute('data-color-scheme', this.scheme);
    this.toggleAttribute('data-readonly', this.readOnly);
  }

  #syncChrome() {
    if (!this.#chrome) return;
    this.#chrome.sync({
      frame: this.frame,
      canUndo: this.#history.steps('undo').length > 0,
      undoTitle: this.#history.title('undo'),
      readOnly: this.readOnly,
    });
  }

  #render() {
    if (!this.#canvas) return;
    renderCanvas(this.#canvas, this.#section, this.frame, { selected: this.#selected, lifted: this.#keys.lifted() });
    this.#syncChrome();
  }

  #selectionObj() {
    return this.#section && this.#selected.length ? { section: this.#section.id, ids: [...this.#selected] } : null;
  }

  #setSelection(/** @type {string[]} */ ids) {
    const changed = ids.length !== this.#selected.length || ids.some((id, i) => id !== this.#selected[i]);
    this.#selected = [...ids];
    this.#history.select(this.#selectionObj());
    if (this.#canvas) {
      syncSelection(this.#canvas, { selected: this.#selected, lifted: this.#keys.lifted(), frameName: this.frame });
    }
    if (changed) this.#emit('select', { ids: [...this.#selected] });
  }

  #focusSelected() {
    if (!this.#canvas || !this.#selected.length) return;
    const node = this.#canvas.querySelector(`[data-block-id="${CSS.escape(this.#selected[0])}"]`);
    if (node instanceof HTMLElement) node.focus({ preventScroll: true });
  }

  #dropLift() {
    const step = this.#keys.drop();
    const ops = this.#collapseLiftOps();
    if (step && ops.length) this.#emit('ops', { ops });
    if (step) this.#syncChrome();
  }

  #collapseLiftOps() {
    if (!this.#liftedOps.length) return [];
    const first = this.#liftedOps[0];
    const last = this.#liftedOps[this.#liftedOps.length - 1];
    this.#liftedOps = [];
    return [first.derived ? { ...last, derived: first.derived } : last];
  }

  #onPointerDown = (/** @type {Event} */ ev) => {
    const target = ev.target instanceof Element ? ev.target.closest('[data-slot="agility-block"]') : null;
    this.#dropLift();
    const id = target?.getAttribute('data-block-id');
    if (id) {
      this.#setSelection([id]);
      if (target instanceof HTMLElement) target.focus({ preventScroll: true });
    } else this.#setSelection([]);
  };

  #onKeyDown = (/** @type {KeyboardEvent} */ ev) => {
    if (ev.target instanceof Element && ev.target.closest('[data-slot="agility-bar"]')) return;
    if ((ev.metaKey || ev.ctrlKey) && !ev.altKey && ev.key.toLowerCase() === 'z') {
      ev.preventDefault();
      if (ev.shiftKey) this.redo();
      else this.undo();
      return;
    }
    if (!this.#section || this.readOnly || !this.#selected.length) return;
    const res = this.#keys.press(this.#section, { frame: this.frame, id: this.#selected[0] }, ev);
    if (!res.handled) return;
    ev.preventDefault();
    this.#section = res.section;
    const op = res.op ? { ...res.op, section: this.#section.id } : null;
    if (res.signal === 'lift') {
      this.#liftedOps = [];
      if (this.#canvas) {
        syncSelection(this.#canvas, { selected: this.#selected, lifted: this.#keys.lifted(), frameName: this.frame });
      }
      return;
    }
    if (res.signal === 'cancel') { this.#liftedOps = []; this.#render(); this.#focusSelected(); return; }
    if (this.#keys.lifted()) {
      if (op) this.#liftedOps.push(op);
      this.#render();
      this.#focusSelected();
      return;
    }
    const emitted = res.signal === 'drop' ? this.#collapseLiftOps() : (op ? [op] : []);
    this.#render();
    this.#focusSelected();
    if (emitted.length) this.#emit('ops', { ops: emitted });
  };

  #emit(/** @type {string} */ name, /** @type {object} */ detail) {
    this.dispatchEvent(new CustomEvent(`bp-agility:${name}`, { bubbles: true, composed: true, detail }));
  }
}

if (typeof customElements !== 'undefined' && !customElements.get('bp-agility')) {
  customElements.define('bp-agility', BpAgility);
}
