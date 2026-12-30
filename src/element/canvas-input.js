import {
  deepActiveElement, endForm, fieldsWait, intoForm, isTextInput, liveBlock, paintArea, pastFields, pressOn, putForm,
  resolvePlaces, selectionFocusTarget,
  syncSelection as syncBlocks,
} from '../canvas/grid.js';
import { frameChosen } from '../canvas/chosen-frame.js';
import { moveSpace } from '../canvas/moved-space.js';
import { CANVAS_KEYS, canvasBlocks, isRovingKey, rovingTarget, syncRoving } from '../canvas/roving.js';
import { blockDeleteLock } from '../core/block-content.js';
import { stepName } from '../model/block-said.js';
import { frameAt } from '../model/place.js';
import { backspaceHint, sayKept } from './edit-hint.js';
import { announce, sayCount } from './canvas-said.js';
import { backToText, canvasWriter, drawSamples, openSamples } from './canvas-writing.js';
import {
  chosenGone, sayDeleted, sayKey, sayNo, sayReplaced, syncKeyNote, UNSEEN, UNSEEN_SHORT,
} from './key-note.js';
import { sayNotWritten, tellLetters } from './insert-letters.js';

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
    sayKept(canvas, 'Delete works on one block at a time. Select one block to delete it.');
    return true;
  }
  if (chosenGone(ctrl)) return false;
  // The page couldn't be drawn after the step that put it in. Nobody deletes what they can't see.
  if (!selectionFocusTarget(canvas, id, null)) {
    sayKey(canvas, UNSEEN, { short: UNSEEN_SHORT, beside: true });
    return true;
  }
  const blocks = ctrl.rawSection?.blocks ?? [];
  const index = blocks.findIndex((block) => block.id === id);
  if (index < 0) return false;
  const lock = blockDeleteLock(blocks[index], { readOnly: ctrl.isReadOnly(), onlyBlock: blocks.length === 1 });
  const reason = lock || (ctrl.busy() ? 'Wait for the save to finish before deleting this block.' : '')
    || (ctrl.lifted() ? 'Finish moving this block before deleting it.' : '');
  if (reason) { sayKept(canvas, reason); return true; }
  if (backspace) {
    sayKey(canvas, backspaceHint(canvas.ownerDocument.defaultView?.navigator?.platform ?? ''));
    return true;
  }
  // The page couldn't be drawn after a step that chose this block, so the one the author sees as chosen is another. The
  // mark is moved first: that empties the note.
  if (selectionFocusTarget(canvas, id, null)?.getAttribute('aria-selected') !== 'true') {
    ctrl.select(ctrl.selected);
    sayKey(canvas, 'This press deleted nothing. Another block is chosen now. Press Delete again to delete it.',
      { short: 'Nothing deleted. Another block is chosen.', beside: true });
    return true;
  }
  // Undo brings it back with an open form's words.
  if (!endForm(canvas)) return true;
  const neighbor = blocks[index + 1] ?? blocks[index - 1];
  ctrl.apply({ op: 'remove-block', id }, `Deleted ${stepName(blocks[index])}`, {
    after: [neighbor.id],
    focus: focusFromPanel,
    report: (error) => !error ? sayDeleted(canvas, blocks[index]) : error.code === 'invalid'
      ? sayNo(canvas, 'This block is used by a layout rule. Remove the rule before deleting the block.',
        'Remove the layout rule before deleting it.')
      : sayNo(canvas, `Could not delete this block. ${error.message}`, 'Could not delete this block.'),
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
  const press = pressOn(doc, canvas);
  const open = canvasWriter(canvas, ctrl, say, press.wait);
  const start = (/** @type {Event} */ ev, key = '', at = ev.target) => {
    const node = liveBlock(canvas, at);
    if (!node || (key && ev.target !== node)) return false;
    if (intoForm(canvas, node)) return true;
    // A move by key still shown lands first. Later it would take the open text away.
    const { blockId } = node.dataset, moved = ctrl.keyRunActive();
    if (moved) ctrl.finishKeyRun();
    const now = moved ? selectionFocusTarget(canvas, blockId, null) ?? node : node;
    return hold(now, key) || open(now, key);
  };
  const { write, hold } = openSamples(canvas, ctrl, open, press.release);
  canvas.addEventListener('focusin', () => syncRoving(canvas));
  canvas.addEventListener('keydown', (ev) => {
    const plain = !ev.shiftKey && !ev.metaKey && !ev.ctrlKey && !ev.altKey;
    const typing = ev.isComposing || ev.keyCode === 229;
    // Where the chosen block was deleted, the arrows scroll the page: the first block can be far away.
    const away = ev.target === canvas && chosenGone(ctrl);
    if (!ev.defaultPrevented && plain && !typing && !press.down && !away && !ctrl.lifted() && rove(canvas, ev)) return;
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
    let answered = false, letters = () => '';
    const result = ctrl.applyText(ops, label, {
      after: [id],
      // A slow host can accept late. Respect focus that left the palette.
      get focus() { return [from, trigger].includes(deepActiveElement(canvas)); },
      report(error) {
        answered = true;
        const no = `Could not add${said.slice(5)}`, lost = letters();
        if (error) { sayNo(canvas, `${no} ${error.message}${lost}`, no + lost); return; }
        const target = selectionFocusTarget(canvas, id, null);
        if (target && ctrl.selected[0] === id && deepActiveElement(canvas) === target)
          open(target, '', 'quote', true, said + lost);
        else { say(said + lost); sayNotWritten(canvas, lost, said + lost); }
      },
    });
    const taken = typeof result !== 'string' || !result;
    if (taken && !answered && trigger) {
      const { epoch } = ctrl;
      letters = tellLetters(canvas, trigger);
      // A dropped step just ends.
      Promise.resolve(result).then(() => {
        const lost = letters();
        if (!answered && ctrl.epoch === epoch) sayNotWritten(canvas, lost);
      });
    }
    return taken;
  }
  return Object.assign(canvas, {
    insertQuote, write, deleteBlock: (panel = false) => deleteFromCanvas(canvas, ctrl, panel),
    step: (/** @type {'undo' | 'redo'} */ side) => pastFields(canvas.parentElement, side,
      () => backToText(canvas, ctrl, open, side)),
    /** Around the panel's own edit. When an app has yet to answer it, nothing is said. @param {() => boolean} edit */
    sayReplaced(edit) {
      let taken = false;
      sayReplaced(canvas, () => (taken = edit()) && !ctrl.busy() ? '' : 'not stored');
      return taken;
    },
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
    if (ev.repeat || canvas.step(ev.shiftKey ? 'redo' : 'undo') || fieldsWait(canvas.parentElement))
      ev.preventDefault();
    return;
  }
  const target = /** @type {Element} */ (ev.target);
  if (ev.key === ' ' && !ev.shiftKey && !ev.metaKey && !ev.ctrlKey && !ev.altKey
    && target.closest?.('[data-resize]')) { ev.preventDefault(); return; }
  const plain = !ev.shiftKey && !ev.metaKey && !ev.ctrlKey && !ev.altKey;
  if (plain && (ev.key === 'Delete' || ev.key === 'Backspace')) {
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
