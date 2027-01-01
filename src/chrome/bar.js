// Editor chrome bar built from BarkUI frame, history and publish controls (seam 5).

import { keepsCaret } from '../canvas/end-text.js';
import { sayTitle } from '../history/step-said.js';
import { articleOrderNotice } from './article-order.js';
import { createChromeButton } from './button.js';
import { ROW_HEIGHT, rowHeight } from './calm-bar.js';
import { lentSteps } from './lent-undo.js';
import { mountUndoKeys } from './undo-keys.js';
import { undoOff } from './undo-off.js';
export { barUndo, lendUndo } from './lent-undo.js';

let publishNotes = 0;
/** Why Publish request waits on a version no one has checked: an embed has no Check page of its own, so it waits on
 * the page that hosts it. A page with Check page beside Publish request says to run it (`besideCheckPage`). */
export const NOT_CHECKED = 'Waiting for this version to be checked';
const CHECK_FIRST = 'Run Check page first';
/** A page with no blocks: nothing is measured, so nothing passes. Check page and Publish request both say it, and
 * name the way back that + Block names too (palette-mount.js): + Block has nowhere to place one. */
export const NOTHING_TO_CHECK = 'Nothing to check yet: use Start again on the canvas for a page to write on.';
// The note under Publish request keeps to two lines, so it says that much in short; the tooltip keeps all of it.
const NOTHING_SHORT = 'No blocks yet. Use Start again below.';
// While that check runs, it waits on its result rather than telling the author to run what they just ran.
const CHECKING = 'Waiting for Check page';
// When it couldn't run, nothing was checked: it says so, and to try again.
const COULDNT_RUN = 'Check page couldn’t run. Try again.';
/** While the page is on its way to the server or from it. The author can write on during a save, so it isn't read-only;
 * a press now is answered with the reason that stands after it (publish-why.js). */
export const WAITS = { save: 'Wait for the save to finish', load: 'Wait for the page to load' };
const FRAMES = [
  ['wide', 'Wide'],
  ['compact', 'Compact'],
];

/**
 * @typedef {object} BarOptions
 * @property {string} frame
 * @property {(frame: string) => boolean | void} onFrame false: the layout stays
 * @property {() => void} onUndo
 * @property {() => void} [onRedo]
 * @property {() => void} [onPublishRequest]
 * @property {Document | HTMLElement} [undoKeysTarget]
 */

/**
 * @typedef {object} BarState
 * @property {string} frame
 * @property {string[]} [frames]
 * @property {boolean} canUndo
 * @property {string} undoTitle
 * @property {string} [moveUndo]
 * @property {string} [moveRedo]
 * @property {boolean} readOnly
 * @property {boolean} [canRedo]
 * @property {string} [redoTitle]
 * @property {string} [proofBlock]
 * @property {string} [waits] one of WAITS, or none
 * @property {import('./article-order.js').OrderNotice} [orderNotice]
 */

/**
 * Builds the chrome bar and wires BarkUI part events.
 * @param {Document} doc
 * @param {BarOptions} opts
 */
export function createChromeBar(doc, { frame, onFrame, onUndo, onRedo, onPublishRequest, undoKeysTarget }) {
  const bar = doc.createElement('div');
  bar.dataset.slot = 'agility-bar';
  const off = undoOff(doc, bar);

  const frameControl = doc.createElement('ui-segmented-control');
  frameControl.dataset.slot = 'segmented-control';
  frameControl.setAttribute('aria-label', 'Screen size');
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
    if (typeof next === 'string' && onFrame(next) === false) ev.preventDefault();
  });

  const toolbar = doc.createElement('ui-toolbar');
  toolbar.dataset.slot = 'toolbar';
  toolbar.setAttribute('aria-label', 'Edit');
  // No frame of its own: Undo and Redo are buttons in the row like the rest.
  Object.assign(toolbar.style, { border: '0', padding: '0', background: 'none', minBlockSize: ROW_HEIGHT,
    gap: 'clamp(4px, 1.1vw, 8px)' });
  rowHeight(frameControl);
  /** @type {BarState | null} */ let last = null;
  const { borrowed, first } = lentSteps(bar, () => last, () => { if (last) sync(last); }, press);
  function press(/** @type {import('./lent-undo.js').Side} */ side, form = false) {
    const borrow = borrowed(side), { slot } = side === 'undo' ? undo : redo;
    // Only a key gets here then.
    const no = slot.hasAttribute('data-disabled');
    if (no && form) return off.say(last); // A disabled step must not close the form.
    borrow ? borrow.run() : side === 'undo' ? onUndo() : onRedo?.();
    if (no) off.say(last);
  }
  const undo = createChromeButton(doc, 'Undo', () => press('undo'));
  const redo = createChromeButton(doc, 'Redo', () => press('redo'));
  const publish = createChromeButton(doc, 'Publish request', () => onPublishRequest?.());
  const publishGroup = doc.createElement('div');
  publishGroup.dataset.slot = 'agility-publish';
  const note = doc.createElement('small');
  note.id = `agility-publish-note-${++publishNotes}`;
  note.textContent = '\u00a0';
  // The auto margin keeps the group at the end on a row of its own, as on a phone.
  publishGroup.style.cssText = 'display:grid;justify-items:end;gap:0.25rem;margin-inline-start:auto';
  publishGroup.append(publish.host, note);

  for (const { host } of [undo, redo]) host.addEventListener('mousedown', keepsCaret);
  toolbar.append(undo.host, redo.host);
  bar.append(frameControl, toolbar, publishGroup);
  const showOrder = articleOrderNotice(doc, bar);
  mountUndoKeys(undoKeysTarget ?? bar, () => press('undo'), onRedo && (() => press('redo')));

  /**
   * Synchronizes the chrome parts with the editor's current state.
   * @param {BarState} state
   */
  function sync(state) {
    last = state;
    off.sync(state);
    showOrder(state.orderNotice);
    const { frame: nextFrame, frames, canUndo, undoTitle, readOnly, canRedo, redoTitle,
      proofBlock = NOT_CHECKED, waits } = state;
    const borrow = borrowed('undo'), again = borrowed('redo');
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

    undo.setDisabled((readOnly && !state.moveUndo) || !(canUndo || borrow));
    say(undo.slot, sayTitle(first()?.title || undoTitle || 'Undo'));
    redo.setDisabled((readOnly && !state.moveRedo) || !onRedo || !(canRedo || again));
    say(redo.slot, sayTitle(again?.title || redoTitle || 'Redo'));
    const { besideCheck } = publishGroup.dataset;
    const block = proofBlock === NOT_CHECKED && besideCheck !== undefined
      ? beside(publishGroup) : proofBlock;
    const reason = readOnly && !waits ? 'The editor is read-only'
      : onPublishRequest ? waits || block : 'Publish requests are unavailable';
    publish.setDisabled(Boolean(reason));
    publish.slot.title = reason;
    // The last reason keeps its room: the canvas stays still.
    note.style.visibility = reason ? '' : 'hidden';
    if (reason) {
      const said = reason === NOTHING_TO_CHECK ? NOTHING_SHORT : reason;
      if (note.textContent !== said) note.textContent = said;
      publish.slot.setAttribute('aria-describedby', note.id);
    } else {
      publish.slot.removeAttribute('aria-describedby');
    }
  }

  /** Undo and Redo keep their names; the tooltip and the description say what they would do.
   * @param {HTMLElement} slot @param {string} said */
  function say(slot, said) {
    slot.title = said;
    if (said.includes(':')) slot.setAttribute('aria-description', said);
    else slot.removeAttribute('aria-description');
  }

  return { bar, frameControl, toolbar, undoHost: undo.host, undoSlot: undo.slot, sync };
}

/**
 * Marks Publish request as sitting beside the page's own Check page, so an unchecked version says to run it.
 * @param {HTMLElement} group the `agility-publish` group
 */
export function besideCheckPage(group) {
  group.dataset.besideCheck = '';
  const note = group.querySelector('small');
  const slot = /** @type {HTMLElement | null} */ (group.querySelector('[data-slot=button]'));
  if (note?.textContent === NOT_CHECKED) note.textContent = CHECK_FIRST;
  if (slot?.title === NOT_CHECKED) slot.title = CHECK_FIRST;
}

/** What an unchecked version beside Check page waits on: Check page, or the author running it (again).
 * @param {HTMLElement} group */
function beside(group) {
  const { checking, checkFailed } = group.dataset;
  return checking !== undefined ? CHECKING : checkFailed !== undefined ? COULDNT_RUN : CHECK_FIRST;
}

/**
 * Marks the page's own Check page as running, or done: meanwhile an unchecked version waits for it. A check that
 * couldn't run leaves it saying so until the next check or edit.
 * @param {HTMLElement | null} group the `agility-publish` group @param {boolean} running @param {boolean} [failed]
 */
export function checkRunning(group, running, failed = false) {
  if (!group || !('besideCheck' in group.dataset)) return;
  group.toggleAttribute('data-checking', running);
  group.toggleAttribute('data-check-failed', failed);
  const to = beside(group);
  const note = group.querySelector('small');
  const slot = /** @type {HTMLElement | null} */ (group.querySelector('[data-slot=button]'));
  const ours = [CHECK_FIRST, CHECKING, COULDNT_RUN];
  if (ours.includes(note?.textContent ?? '')) note.textContent = to;
  if (ours.includes(slot?.title ?? '')) slot.title = to;
}
