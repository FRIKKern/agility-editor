// Editor chrome bar built from BarkUI frame, history and publish controls (seam 5).

import { createChromeButton } from './button.js';

const FRAMES = [
  ['wide', 'Wide'],
  ['compact', 'Compact'],
];

/**
 * @typedef {object} BarOptions
 * @property {string} frame
 * @property {(frame: string) => void} onFrame
 * @property {() => void} onUndo
 * @property {() => void} [onRedo]
 * @property {() => void} [onPublishRequest]
 */

/**
 * @typedef {object} BarState
 * @property {string} frame
 * @property {string[]} [frames]
 * @property {boolean} canUndo
 * @property {string} undoTitle
 * @property {boolean} readOnly
 * @property {boolean} [canRedo]
 * @property {string} [redoTitle]
 * @property {boolean} [proofClean]
 */

/**
 * Builds the chrome bar and wires BarkUI part events.
 * @param {Document} doc
 * @param {BarOptions} opts
 */
export function createChromeBar(doc, { frame, onFrame, onUndo, onRedo, onPublishRequest }) {
  const bar = doc.createElement('div');
  bar.dataset.slot = 'agility-bar';

  const frameControl = doc.createElement('ui-segmented-control');
  frameControl.dataset.slot = 'segmented-control';
  frameControl.setAttribute('aria-label', 'Frame');
  frameControl.setAttribute('value', frame);
  const indicator = doc.createElement('ui-segmented-control-indicator');
  indicator.dataset.slot = 'segmented-control-indicator';
  frameControl.append(indicator);
  /** @type {Map<string, HTMLElement>} */ const frameItems = new Map();
  for (const [value, label] of FRAMES) {
    const item = doc.createElement('ui-segmented-control-item');
    item.dataset.slot = 'segmented-control-item';
    item.setAttribute('value', value);
    item.textContent = label;
    frameControl.append(item);
    frameItems.set(value, item);
  }
  frameControl.addEventListener('valuechange', (ev) => {
    const next = /** @type {CustomEvent} */ (ev).detail?.value;
    if (typeof next === 'string') onFrame(next);
  });

  const toolbar = doc.createElement('ui-toolbar');
  toolbar.dataset.slot = 'toolbar';
  toolbar.setAttribute('aria-label', 'Edit');
  const undo = createChromeButton(doc, 'Undo', onUndo);
  const redo = createChromeButton(doc, 'Redo', () => onRedo?.());
  const publish = createChromeButton(doc, 'Publish request', () => onPublishRequest?.());
  toolbar.append(undo.host, redo.host);
  bar.append(frameControl, toolbar, publish.host);

  /**
   * Synchronizes the chrome parts with the editor's current state.
   * @param {BarState} state
   */
  function sync({ frame: nextFrame, frames, canUndo, undoTitle, readOnly, canRedo, redoTitle, proofClean }) {
    const avail = Array.isArray(frames) && frames.length ? new Set(frames) : null;
    for (const [value, item] of frameItems) {
      const missing = avail ? !avail.has(value) : false;
      item.toggleAttribute('disabled', missing);
      const part = /** @type {any} */ (item);
      if ('disabled' in part && part.disabled !== missing) part.disabled = missing;
    }
    if (frameControl.getAttribute('value') !== nextFrame) frameControl.setAttribute('value', nextFrame);
    const ctrl = /** @type {any} */ (frameControl);
    if ('value' in ctrl && ctrl.value !== nextFrame) ctrl.value = nextFrame;

    undo.setDisabled(readOnly || !canUndo);
    undo.slot.title = undoTitle || 'Undo';
    redo.setDisabled(readOnly || !canRedo || !onRedo);
    redo.slot.title = redoTitle || 'Redo';
    publish.setDisabled(readOnly || !proofClean || !onPublishRequest);
  }

  return { bar, frameControl, toolbar, undoHost: undo.host, undoSlot: undo.slot, sync };
}
