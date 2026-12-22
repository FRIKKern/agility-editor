import {
  deepActiveElement, liveBlock, paintArea, resolvePlaces, selectionFocusTarget, syncSelection as syncBlocks,
} from '../canvas/grid.js';
import { frameChosen } from '../canvas/chosen-frame.js';
import { canvasRows } from '../canvas/frames.js';
import { CANVAS_KEYS, canvasBlocks, isRovingKey, rovingTarget, syncRoving } from '../canvas/roving.js';
import { blockDeleteLock } from '../core/block-content.js';
import { VISUALLY_HIDDEN } from '../chrome/visually-hidden.js';
import { stepName } from '../model/block-said.js';
import { frameAt } from '../model/place.js';
import { backspaceHint } from './edit-hint.js';
import { canvasWriter } from './canvas-writing.js';
import { sayKey, syncKeyNote } from './key-note.js';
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
function deleteFromCanvas(canvas, ctrl, focusFromPanel = false, backspace = false) {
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
  if (backspace) {
    sayKey(canvas, backspaceHint(canvas.ownerDocument.defaultView?.navigator?.platform ?? ''));
    return true;
  }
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
 * Enter or F2 opens the selected block's editor. Double-click edits the block's plain words in place.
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
  /** @type {(() => void) | null} */ let held = null;
  // `down` is only while the pointer is down, so an arrow right after a click already moves focus.
  let pressing = false, down = false;
  const release = () => { pressing = false; const run = held; held = null; run?.(); };
  const end = () => { down = false; setTimeout(release); };
  canvas.addEventListener('pointerdown', () => {
    pressing = down = true;
    for (const type of ['pointerup', 'pointercancel']) doc.addEventListener?.(type, end, { once: true, capture: true });
  });
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  const open = canvasWriter(canvas, ctrl, say, run => pressing && Boolean(held = run));
  const start = (/** @type {Event} */ ev, key = '', at = ev.target) => {
    const node = liveBlock(canvas, at);
    if (!node || (key && ev.target !== node)) return false;
    // A move by key still shown lands first. Later it would take the open text away.
    const { blockId } = node.dataset, moved = ctrl.keyRunActive();
    if (moved) ctrl.finishKeyRun();
    return open(moved ? selectionFocusTarget(canvas, blockId, null) ?? node : node, key);
  };
  canvas.addEventListener('focusin', () => syncRoving(canvas));
  canvas.addEventListener('keydown', (ev) => {
    const plain = !ev.shiftKey && !ev.metaKey && !ev.ctrlKey && !ev.altKey;
    const typing = ev.isComposing || ev.keyCode === 229;
    if (!ev.defaultPrevented && plain && !typing && !down && !ctrl.lifted() && rove(canvas, ev)) return;
    if (!ev.defaultPrevented && plain && !typing && (ev.key === 'Enter' || ev.key === 'F2') && start(ev, ev.key)) {
      ev.preventDefault();
    }
  });
  // A press captures the pointer, so a double-click lands on the canvas itself: the block is the one under it.
  canvas.addEventListener('dblclick', (ev) => {
    const at = ev.target === canvas ? doc.elementFromPoint?.(ev.clientX, ev.clientY) ?? canvas : ev.target;
    const handle = /** @type {Element} */ (at).closest?.('[data-resize]');
    if (!handle && !isTextInput(ev) && start(ev, '', at)) ev.preventDefault();
  });
  // Like Enter, a palette quote or columns' heading needs its caret before the host hears and locks the canvas.
  /** @param {import('./proof.js').EditorOp | import('./proof.js').EditorOp[]} ops
   * @param {string} label @param {string} id @param {HTMLElement} [trigger] */
  function insertQuote(ops, label, id, trigger) {
    const said = `Added ${label.replace('Inserted ', '')}.`, from = deepActiveElement(canvas);
    const result = ctrl.applyText(ops, label, {
      after: [id],
      // A slow host can accept after the palette closes. Respect focus that has left the palette.
      get focus() { return [from, trigger].includes(deepActiveElement(canvas)); },
      report(error) {
        if (error) { say(`Could not add${said.slice(5)} ${error.message}`); return; }
        const target = selectionFocusTarget(canvas, id, null);
        if (target && ctrl.selected[0] === id && deepActiveElement(canvas) === target) 
          open(target, '', 'quote', true, said);
        else say(said);
      },
    });
    return typeof result !== 'string' || !result;
  }
  return Object.assign(canvas, {
    insertQuote, deleteBlock: (panel = false) => deleteFromCanvas(canvas, ctrl, panel),
  });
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
 * @param {HTMLElement} canvas @param {Parameters<typeof syncBlocks>[1] & { section?: Section | null }} state */
export function syncSelection(canvas, state) {
  syncBlocks(canvas, state);
  syncRoving(canvas);
  sayCount(canvas, state.selected.length);
  syncKeyNote(canvas, state.selected, state.section);
  frameChosen(canvas);
}

/** Paints a keyboard preview in place so the focused block or resize handle stays mounted.
 * @param {HTMLElement} canvas @param {Section} section @param {string} frame @param {string[]} ids */
export function previewPlaces(canvas, section, frame, ids) {
  syncKeyNote(canvas, ids, section);
  // A growing Compact article can translate subsequent blocks, including automatic trailing rows.
  const article = frame === 'compact' && canvas.dataset.articleFlow !== undefined;
  const cols = frameAt(section, frame).cols;
  const rows = article ? canvasRows(section, frame, cols).rows : null;
  const places = article ? null : resolvePlaces(section, frame);
  const nodes = article ? canvasBlocks(canvas) : ids.map(id => selectionFocusTarget(canvas, id, null));
  for (const [i, node] of nodes.entries()) {
    const area = rows ? rows[i]?.area : places[ids[i]]?.area;
    if (!node || !area || node.dataset.area === area.join(',')) continue;
    paintArea(node, area);
    const width = node.querySelector('[data-resize="e"]');
    width?.setAttribute('aria-valuenow', String(area[3] - area[1]));
    width?.setAttribute('aria-valuemax', String(cols + 1 - area[1]));
  }
  frameChosen(canvas);
}

/** Navigate within the canvas. Consume boundary keys to keep the page from scrolling.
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

/** @param {KeyboardEvent} ev @param {Controller} ctrl @param {HTMLElement} canvas */
function handleCanvasKey(ev, ctrl, canvas) {
  if ((ev.metaKey || ev.ctrlKey) && !ev.altKey && ev.key.toLowerCase() === 'z') {
    if (ev.repeat || (ev.shiftKey ? ctrl.redo() : ctrl.undo())) ev.preventDefault();
    return;
  }
  const target = /** @type {Element} */ (ev.target);
  if (ev.key === ' ' && !ev.shiftKey && !ev.metaKey && !ev.ctrlKey && !ev.altKey
    && target.closest?.('[data-resize]')) { ev.preventDefault(); return; }
  if (isDeleteKey(ev)) {
    if (ev.repeat || ev.isComposing || ev.keyCode === 229) return;
    if (deleteFromCanvas(canvas, ctrl, false, ev.key === 'Backspace')) ev.preventDefault();
    return;
  }
  if (ctrl.handleKey(ev)) ev.preventDefault();
}

/** @param {import('./bp-agility.js').BpAgility} editor @param {HTMLElement} canvas @param {Controller} ctrl
 * @param {() => boolean} cancelPointer */
export function bindCanvasKeys(editor, canvas, ctrl, cancelPointer) {
  editor.addEventListener('keyup', ctrl.releaseKey);
  editor.addEventListener('keydown', (ev) => {
    if (ev.defaultPrevented || !isNode(ev.target) || !ev.target.isConnected || !editor.contains(ev.target)) return;
    if (isTextInput(ev)) return;
    if (ev.key === 'Escape' && (cancelPointer() || ctrl.cancelWaiting())) { ev.preventDefault(); return; }
    if (ev.target === editor || canvas.contains(ev.target)) handleCanvasKey(ev, ctrl, canvas);
  });
}
