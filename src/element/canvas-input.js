import {
  deepActiveElement, liveBlock, paintArea, resolvePlaces, selectionFocusTarget, syncSelection as syncBlocks,
} from '../canvas/grid.js';
import { CANVAS_KEYS, canvasBlocks, isRovingKey, rovingTarget, syncRoving } from '../canvas/roving.js';
import { blockDeleteLock } from '../core/block-content.js';
import { VISUALLY_HIDDEN } from '../chrome/visually-hidden.js';
import { stepName } from '../model/block-said.js';
import { frameAt } from '../model/place.js';
import { canvasWriter } from './canvas-writing.js';
import { syncKeyNote } from './key-note.js';
import { isDeleteKey } from './keyboard.js';

/** @import { Section } from '../model/types.js' */

/** @typedef {ReturnType<typeof import('./controller.js').createController>} Controller */

/** @param {unknown} v @returns {v is Node} */
export const isNode = (v) => Boolean(v && typeof v === 'object' && typeof /** @type {any} */ (v).nodeType === 'number');

/** @param {Event} ev */
export function isTextInput(ev) {
  return ev.composedPath().some((target) => {
    const node = /** @type {HTMLElement} */ (target);
    return ['bp-paper-editor', 'input', 'textarea'].includes(node.localName) || node.matches?.(':read-write');
  });
}

const statuses = new WeakMap();
let statusId = 0;

/** @param {HTMLElement} canvas @param {string} text */
function announce(canvas, text) {
  let status = statuses.get(canvas);
  if (!status) {
    status = canvas.ownerDocument.createElement('div');
    status.dataset.slot = 'agility-status';
    status.id = `agility-status-${++statusId}`;
    status.setAttribute('role', 'alert');
    status.style.cssText = `position:absolute;${VISUALLY_HIDDEN}`;
    statuses.set(canvas, status);
  }
  if (status.parentNode !== canvas.parentNode) canvas.parentElement?.append(status);
  status.textContent = text;
  return status.id;
}

/** @param {HTMLElement} canvas @param {Controller} ctrl */
export function deleteFromCanvas(canvas, ctrl, focusFromPanel = false) {
  const [id, other] = ctrl.selected;
  if (!id) return false;
  if (other) {
    announce(canvas, 'Delete works on one block at a time. Select one block to delete it.');
    return true;
  }
  const blocks = ctrl.rawSection?.blocks ?? [];
  const index = blocks.findIndex((block) => block.id === id);
  if (index < 0) return false;
  const lock = blockDeleteLock(blocks[index], { readOnly: ctrl.isReadOnly(), onlyBlock: blocks.length === 1 });
  const reason = lock || (ctrl.busy() ? 'Wait for the save to finish before deleting this block.' : '')
    || (ctrl.lifted() ? 'Finish moving this block before deleting it.' : '');
  if (reason) { announce(canvas, reason); return true; }
  const neighbor = blocks[index + 1] ?? blocks[index - 1];
  ctrl.apply({ op: 'remove-block', id }, `Deleted ${stepName(blocks[index])}`, {
    after: [neighbor.id],
    focus: focusFromPanel,
    report: (error) => announce(canvas, !error ? 'Block deleted' : error.code === 'invalid'
      ? 'This block is used by a layout rule. Remove the rule before deleting the block.'
      : `Could not delete this block. ${error.message}`),
  });
  return true;
}

/**
 * Enter or F2 opens the selected block's editor. A click on plain text opens it in place.
 * @param {Document} doc @param {Controller} ctrl
 */
export function createCanvas(doc, ctrl) {
  const canvas = doc.createElement('div');
  canvas.dataset.slot = 'agility-canvas';
  canvas.tabIndex = -1;
  canvas.setAttribute('role', 'group');
  canvas.setAttribute('aria-label', 'Canvas');
  canvas.setAttribute('aria-description', CANVAS_KEYS);
  const say = (/** @type {string} */ text) => announce(canvas, text);
  // A press on the canvas holds back a blur commit until it ends, after the press's own drag has landed.
  /** @type {((resume?: () => void) => void) | null} */ let held = null;
  // `down` is only while the pointer is down, so an arrow right after a click already moves focus.
  let pressing = false, down = false;
  const release = (/** @type {() => void} */ resume = undefined) => {
    pressing = false;
    const run = held;
    held = null;
    run?.(resume);
  };
  const end = () => { down = false; setTimeout(release); };
  canvas.addEventListener('pointerdown', () => {
    pressing = down = true;
    for (const type of ['pointerup', 'pointercancel']) doc.addEventListener?.(type, end, { once: true, capture: true });
  });
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  const open = canvasWriter(canvas, ctrl, say, (run) => pressing && Boolean(held = run));
  canvas.addEventListener('focusin', () => syncRoving(canvas));
  canvas.addEventListener('keydown', (ev) => {
    const plain = !ev.shiftKey && !ev.metaKey && !ev.ctrlKey && !ev.altKey;
    const typing = ev.isComposing || ev.keyCode === 229;
    if (!ev.defaultPrevented && plain && !typing && !down && !ctrl.lifted() && rove(canvas, ev)) return;
    if (ev.defaultPrevented || !plain || typing || (ev.key !== 'Enter' && ev.key !== 'F2')) return;
    const node = liveBlock(canvas, ev.target);
    if (node && ev.target === node && open(node, ev.key)) ev.preventDefault();
  });
  const click = (/** @type {MouseEvent} */ ev) => {
    if (ev.defaultPrevented || ev.shiftKey || ev.ctrlKey || ev.metaKey || ev.altKey || isTextInput(ev)) return;
    const at = ev.target === canvas && ev.type === 'dblclick'
      ? doc.elementFromPoint?.(ev.clientX, ev.clientY) : /** @type {Element} */ (ev.target);
    if (!at || at.closest?.('[data-resize]') || at.closest?.('[data-move]')) return;
    const node = liveBlock(canvas, at);
    if (!node || !at.closest?.('[data-writing]')) return;
    // A held save can repaint the whole canvas. Resolve the newly selected block again after it lands.
    const id = node.dataset.blockId, epoch = ctrl.epoch;
    if (!id) return;
    if (!ev.detail && !ctrl.selected.includes(id)) ctrl.focusBlock(id);
    if (!held) {
      if (open(node, '', ev)) ev.preventDefault();
      return;
    }
    ev.preventDefault();
    release(() => {
      const current = epoch === ctrl.epoch && selectionFocusTarget(canvas, id, null);
      if (current && deepActiveElement(canvas) === current) open(current, '', ev);
    });
  };
  canvas.addEventListener('click', click);
  canvas.addEventListener('dblclick', click);
  return canvas;
}

const counts = new WeakMap();

/** The polite status beside the canvas that says the selection count; there before it first speaks, so it is heard.
 * @param {HTMLElement} canvas @returns {HTMLElement} */
function countStatus(canvas) {
  let status = counts.get(canvas)?.status;
  if (!status) {
    status = canvas.ownerDocument.createElement('div');
    status.dataset.slot = 'agility-count';
    status.setAttribute('role', 'status');
    status.style.cssText = `position:absolute;${VISUALLY_HIDDEN}`;
    counts.set(canvas, { status, n: 0 });
  }
  if (status.parentNode !== canvas.parentNode) canvas.parentElement?.append(status);
  return status;
}

/** Says how many blocks are selected when a selection of more than one grows, shrinks or ends. One block selected
 * by moving focus is already said by that block's description. @param {HTMLElement} canvas @param {number} n */
function sayCount(canvas, n) {
  const status = countStatus(canvas), before = counts.get(canvas).n;
  counts.get(canvas).n = n;
  if (n === before || (n < 2 && before < 2)) return;
  status.textContent = n ? `${n} block${n > 1 ? 's' : ''} selected` : 'No blocks selected';
}

/** Updates the blocks' selection state, then which block is the canvas's Tab stop and what each block says, and
 * says the count when more than one block is selected.
 * @param {HTMLElement} canvas @param {Parameters<typeof syncBlocks>[1]} state */
export function syncSelection(canvas, state) {
  syncBlocks(canvas, state);
  syncRoving(canvas);
  sayCount(canvas, state.selected.length);
  syncKeyNote(canvas, state.selected);
}

/** Paints a keyboard preview in place so the focused block or resize handle stays mounted.
 * @param {HTMLElement} canvas @param {Section} section @param {string} frame @param {string[]} ids */
export function previewPlaces(canvas, section, frame, ids) {
  const places = resolvePlaces(section, frame);
  for (const id of ids) {
    const node = selectionFocusTarget(canvas, id, null);
    const area = places[id]?.area;
    if (!node || !area) continue;
    paintArea(node, area);
    const width = node.querySelector('[data-resize="e"]');
    width?.setAttribute('aria-valuenow', String(area[3] - area[1]));
    width?.setAttribute('aria-valuemax', String(frameAt(section, frame).cols + 1 - area[1]));
  }
}

/** Moves focus between blocks for a navigation key on a block, or on the canvas itself to its Tab stop. A key with
 * nowhere to go is still taken, so the page does not scroll under a block that keeps focus.
 * @param {HTMLElement} canvas @param {KeyboardEvent} ev */
function rove(canvas, ev) {
  if (!isRovingKey(ev.key)) return false;
  const target = /** @type {HTMLElement} */ (ev.target);
  const block = ev.target === canvas ? null : liveBlock(canvas, target);
  if (ev.target !== canvas && block !== target) return false;
  ev.preventDefault();
  const next = block ? rovingTarget(canvas, block, ev.key)
    : canvasBlocks(canvas).find((node) => node.tabIndex === 0) ?? null;
  next?.focus();
  syncRoving(canvas);
  return true;
}

/** @param {KeyboardEvent} ev
 * @param {{ undo: () => boolean, redo: () => boolean, deleteBlock: (focusFromPanel?: boolean) => boolean }} editor
 * @param {(ev: KeyboardEvent) => boolean} handleKey */
export function handleCanvasKey(ev, editor, handleKey) {
  if ((ev.metaKey || ev.ctrlKey) && !ev.altKey && ev.key.toLowerCase() === 'z') {
    if (ev.shiftKey ? editor.redo() : editor.undo()) ev.preventDefault();
    return;
  }
  const target = /** @type {Element} */ (ev.target);
  if (ev.key === ' ' && !ev.shiftKey && !ev.metaKey && !ev.ctrlKey && !ev.altKey
    && target.closest?.('[data-resize]')) { ev.preventDefault(); return; }
  if (isDeleteKey(ev)) {
    if (!ev.repeat && !ev.isComposing && ev.keyCode !== 229 && editor.deleteBlock()) ev.preventDefault();
    return;
  }
  if (handleKey(ev)) ev.preventDefault();
}

/** @param {import('./bp-agility.js').BpAgility} editor @param {HTMLElement} canvas @param {Controller} ctrl
 * @param {() => boolean} cancelPointer */
export function bindCanvasKeys(editor, canvas, ctrl, cancelPointer) {
  editor.addEventListener('keyup', ctrl.releaseKey);
  editor.addEventListener('keydown', (ev) => {
    if (ev.defaultPrevented || !isNode(ev.target) || !ev.target.isConnected || !editor.contains(ev.target)) return;
    if ((ev.target !== editor && !canvas.contains(ev.target)) || isTextInput(ev)) return;
    if (ev.key === 'Escape' && cancelPointer()) { ev.preventDefault(); return; }
    handleCanvasKey(ev, editor, ctrl.handleKey);
  });
}
