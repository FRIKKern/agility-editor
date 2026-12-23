import {
  deepActiveElement, endForm, holdPress, intoForm, isTextInput, liveBlock, paintArea, putForm, resolvePlaces,
  selectionFocusTarget,
  syncSelection as syncBlocks,
} from '../canvas/grid.js';
import { frameChosen } from '../canvas/chosen-frame.js';
import { moveSpace } from '../canvas/moved-space.js';
import { CANVAS_KEYS, canvasBlocks, isRovingKey, rovingTarget, syncRoving } from '../canvas/roving.js';
import { blockDeleteLock } from '../core/block-content.js';
import { stepName } from '../model/block-said.js';
import { frameAt } from '../model/place.js';
import { backspaceHint } from './edit-hint.js';
import { announce, sayCount } from './canvas-said.js';
import { backToText, canvasWriter, drawSamples, openSamples } from './canvas-writing.js';
import { sayDeleted, sayKey, syncKeyNote } from './key-note.js';
import { isDeleteKey } from './keyboard.js';

/** @import { Section } from '../model/types.js' */

/** @typedef {ReturnType<typeof import('./controller.js').createController>} Controller */

/** @param {unknown} v @returns {v is Node} */
export const isNode = (v) => Boolean(v && typeof v === 'object' && typeof /** @type {any} */ (v).nodeType === 'number');

export { isTextInput };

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
  // Undo brings it back with an open form's words.
  if (!endForm(canvas)) return true;
  const neighbor = blocks[index + 1] ?? blocks[index - 1];
  ctrl.apply({ op: 'remove-block', id }, `Deleted ${stepName(blocks[index])}`, {
    after: [neighbor.id],
    focus: focusFromPanel,
    report: (error) => !error ? sayDeleted(canvas, blocks[index]) : announce(canvas, error.code === 'invalid'
      ? 'This block is used by a layout rule. Remove the rule before deleting the block.'
      : `Could not delete this block. ${error.message}`),
  });
  return true;
}

/**
 * Enter or F2 opens the selected block's editor. Double-click edits its words in place.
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
  // The words of an open text or form, then somebody else's step, wait until a press and its drag end.
  /** @type {Record<import('../canvas/open-form.js').Kind, Set<() => void>>} */
  const held = { text: new Set(), step: new Set() };
  // `down` is only while the pointer is down, so an arrow right after a click already moves focus.
  let pressing = false, down = false, menu = false;
  const take = () => {
    for (const kind of /** @type {const} */ (['text', 'step'])) {
      const runs = [...held[kind]];
      held[kind].clear();
      for (const run of runs) run();
    }
  };
  const carries = () => Boolean(canvas.querySelector('[data-held], [data-slot="agility-ghost"]'));
  const release = () => {
    pressing = false;
    for (const [at, type] of LOST) at()?.removeEventListener?.(type, lost, true);
    take();
  };
  const end = () => {
    down = false;
    // A drop on the page as it was would be refused, and the step kept out: it ends the drag, after the words.
    if (held.step.size && carries()) { pressing = false; take(); }
    setTimeout(release);
  };
  // A press whose end never came is over when the mouse moves without a button, or the window is left. Where a menu can
  // have taken it (right button, Ctrl and a click), also at a key: else that can be a letter.
  const LOST = /** @type {[() => any, string][]} */ ([[() => doc, 'pointermove'], [() => doc, 'keydown'],
    [() => doc.defaultView, 'blur']]);
  const lost = (/** @type {any} */ { type, target, pointerType, buttons }) => {
    if (!pressing) return;
    if (type === 'pointermove' ? pointerType === 'mouse' && !buttons
      : type === 'blur' ? target === doc.defaultView : menu) end();
  };
  canvas.addEventListener('pointerdown', ({ button, ctrlKey }) => {
    pressing = down = true;
    menu = button === 2 || ctrlKey;
    for (const type of ['pointerup', 'pointercancel']) doc.addEventListener?.(type, end, { once: true, capture: true });
    for (const [at, type] of LOST) at()?.addEventListener?.(type, lost, true);
  });
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  /** @type {import('../canvas/open-form.js').Wait} */
  const wait = (run, kind = 'text') => pressing && Boolean(held[kind].add(run));
  holdPress(canvas, wait);
  const open = canvasWriter(canvas, ctrl, say, wait);
  const start = (/** @type {Event} */ ev, key = '', at = ev.target) => {
    const node = liveBlock(canvas, at);
    if (!node || (key && ev.target !== node)) return false;
    if (intoForm(canvas, node)) return true;
    // A move by key still shown lands first. Later it would take the open text away.
    const { blockId } = node.dataset, moved = ctrl.keyRunActive();
    if (moved) ctrl.finishKeyRun();
    return open(moved ? selectionFocusTarget(canvas, blockId, null) ?? node : node, key);
  };
  const write = openSamples(canvas, ctrl, open, release);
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
    const handle = /** @type {Element} */ (at).closest?.('[data-resize], [data-grip]');
    if (!handle && !isTextInput(ev) && start(ev, '', at)) ev.preventDefault();
  });
  // Like Enter, what the palette opens for typing needs its caret before the host hears and locks the canvas.
  /** @param {import('./proof.js').EditorOp | import('./proof.js').EditorOp[]} ops
   * @param {string} label @param {string} id @param {HTMLElement} [trigger] */
  function insertQuote(ops, label, id, trigger) {
    endForm(canvas);
    const said = `Added ${/^Insert\w* (.+)/.exec(label)?.[1] ?? 'Quote'}.`, from = deepActiveElement(canvas);
    const result = ctrl.applyText(ops, label, {
      after: [id],
      // A slow host can accept late. Respect focus that left the palette.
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
    insertQuote, write, deleteBlock: (panel = false) => deleteFromCanvas(canvas, ctrl, panel),
    step: (/** @type {'undo' | 'redo'} */ side) => backToText(canvas, ctrl, open, side),
  });
}

/** Updates the blocks' selection state, then which block is the canvas's Tab stop and what each block says, and
 * says the count when more than one block is selected.
 * @param {HTMLElement} canvas @param {Parameters<typeof syncBlocks>[1] & { section?: Section | null }} state */
export function syncSelection(canvas, state) {
  putForm(canvas);
  syncBlocks(canvas, state);
  drawSamples(canvas, state.section);
  syncRoving(canvas);
  sayCount(canvas, state.selected.length);
  syncKeyNote(canvas, state.selected, state.section);
  frameChosen(canvas);
}

/** Paints a keyboard preview in place, so the focused block stays mounted.
 * @param {HTMLElement} canvas @param {Section} section @param {string} frame @param {string[]} ids */
export function previewPlaces(canvas, section, frame, ids) {
  syncKeyNote(canvas, ids, section);
  // A growing Compact article can translate subsequent blocks, including automatic trailing rows.
  const article = frame === 'compact' && canvas.dataset.articleFlow !== undefined;
  const cols = frameAt(section, frame).cols;
  const all = moveSpace(canvas, section, frame, cols), rows = article ? all : null;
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

/** @param {KeyboardEvent} ev @param {Controller} ctrl @param {ReturnType<typeof createCanvas>} canvas */
function handleCanvasKey(ev, ctrl, canvas) {
  if ((ev.metaKey || ev.ctrlKey) && !ev.altKey && ev.key.toLowerCase() === 'z') {
    if (ev.repeat || canvas.step(ev.shiftKey ? 'redo' : 'undo')) ev.preventDefault();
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

/** @param {import('./bp-agility.js').BpAgility} editor @param {ReturnType<typeof createCanvas>} canvas
 * @param {Controller} ctrl @param {() => boolean} cancelPointer */
export function bindCanvasKeys(editor, canvas, ctrl, cancelPointer) {
  editor.addEventListener('keyup', ctrl.releaseKey);
  editor.addEventListener('keydown', (ev) => {
    if (ev.defaultPrevented || !isNode(ev.target) || !ev.target.isConnected || !editor.contains(ev.target)) return;
    if (isTextInput(ev)) return;
    if (ev.key === 'Escape' && (cancelPointer() || ctrl.cancelWaiting())) { ev.preventDefault(); return; }
    if (ev.target === editor || canvas.contains(ev.target)) handleCanvasKey(ev, ctrl, canvas);
  });
}
