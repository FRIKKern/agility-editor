import { blockLabel, liveBlock } from '../canvas/grid.js';
import { boundNote, cleanText, editText, textField } from '../canvas/text-edit.js';

/** @typedef {ReturnType<typeof import('./controller.js').createController>} Controller */

/** @param {Event} ev */
export function isTextInput(ev) {
  return ev.composedPath().some((target) =>
    ['bp-paper-editor', 'input', 'textarea'].includes(/** @type {Element} */ (target).localName));
}

const HIDDEN = 'position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap';
const WHY = { gone: 'the block was removed', readonly: 'the editor is read-only', busy: 'a save is still in progress' };
let statuses = 0;

/**
 * Makes the canvas. Enter on, or a double-click in, the one selected heading or paragraph edits its stored words in
 * place; they land as one patch-block op through the editor's own apply, so they are one undo step, and unchanged
 * words land nothing. A block with a field binding stays read-only here: its words belong to the field (the note on
 * the block says so). What the box has to say (a refused commit, a blank heading) goes to one live region.
 * @param {Document} doc @param {Controller} ctrl
 */
export function createCanvas(doc, ctrl) {
  const canvas = doc.createElement('div');
  canvas.dataset.slot = 'agility-canvas';
  /** @type {HTMLElement | null} */ let status = null;
  const say = (/** @type {string} */ text) => {
    if (!status) {
      status = doc.createElement('div');
      status.dataset.slot = 'agility-status';
      status.id = `agility-status-${++statuses}`;
      status.setAttribute('role', 'alert');
      status.style.cssText = HIDDEN;
    }
    if (status.parentNode !== canvas.parentNode) canvas.parentElement?.append(status);
    status.textContent = text;
    return status.id;
  };
  // A press on the canvas holds back a blur commit until it ends, after the press's own drag has landed.
  /** @type {(() => void) | null} */ let held = null;
  let pressing = false;
  const release = () => { pressing = false; const run = held; held = null; run?.(); };
  const end = () => setTimeout(release);
  canvas.addEventListener('pointerdown', () => {
    pressing = true;
    for (const type of ['pointerup', 'pointercancel']) doc.addEventListener?.(type, end, { once: true, capture: true });
  });
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  const start = (/** @type {Event} */ ev) => {
    const node = liveBlock(canvas, ev.target), id = node?.dataset.blockId ?? '';
    if (!node || (ev.type === 'keydown' && ev.target !== node) || ctrl.pointerContext(id)?.ids.length !== 1)
      return false;
    const block = ctrl.rawSection?.blocks.find((b) => b.id === id), field = textField(block);
    if (!block || !field || boundNote(block)) return false;
    const epoch = ctrl.epoch, label = blockLabel(block), multiline = field === 'text';
    const words = typeof block[field] === 'string' ? block[field] : '';
    const commit = (/** @type {string} */ value) => {
      if (value === words || value === cleanText(words, multiline)) return '';
      if (epoch !== ctrl.epoch) return 'the document was replaced';
      const why = WHY[ctrl.refusal(id)];
      if (why) return why;
      const set = { [field]: value };
      return ctrl.apply({ op: 'patch-block', id, set }, `Edited ${label}`) ? '' : 'the editor refused the edit';
    };
    const wait = (/** @type {() => void} */ run) => pressing && Boolean(held = run);
    return Boolean(editText(node, { multiline, label, words, say, commit, wait }));
  };
  canvas.addEventListener('keydown', (ev) => {
    const plain = !ev.shiftKey && !ev.metaKey && !ev.ctrlKey && !ev.altKey;
    const typing = ev.isComposing || ev.keyCode === 229;
    if (!ev.defaultPrevented && plain && ev.key === 'Enter' && !typing && start(ev)) ev.preventDefault();
  });
  canvas.addEventListener('dblclick', (ev) => {
    const handle = /** @type {Element} */ (ev.target).closest?.('[data-resize]');
    if (!handle && !isTextInput(ev) && start(ev)) ev.preventDefault();
  });
  return canvas;
}

/** @param {KeyboardEvent} ev @param {{ undo: () => boolean, redo: () => boolean }} editor
 * @param {(ev: KeyboardEvent) => boolean} handleKey */
export function handleCanvasKey(ev, editor, handleKey) {
  if ((ev.metaKey || ev.ctrlKey) && !ev.altKey && ev.key.toLowerCase() === 'z') {
    ev.preventDefault();
    if (ev.shiftKey) editor.redo();
    else editor.undo();
    return;
  }
  const target = /** @type {Element} */ (ev.target);
  if (ev.key === ' ' && !ev.shiftKey && !ev.metaKey && !ev.ctrlKey && !ev.altKey
    && target.closest?.('[data-resize]')) { ev.preventDefault(); return; }
  if (handleKey(ev)) ev.preventDefault();
}
