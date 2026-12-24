import { blockEditLabel } from '../core/block-content.js';
import { DRAFT_IMAGE_TOO_LARGE, DRAFT_SIZE_HELP, draftPayload, draftTooLarge } from '../model/draft-size.js';
import { fieldsOver, followChoice, wireInspectorKeyboard, wordsGone } from './block-inspector-keyboard.js';
import { mountPlaceFields } from './block-inspector-place.js';
import { createBlockInspector } from './block-inspector.js';
import { focusBinding } from './difference-focus.js';
import { mountEmptyPage } from './empty-page-start.js';
import { keepSheetFocusInView } from './inspector-sheet-focus.js';
import { GHOST, keepLow } from './inspector-low.js';
import { fitSheetToRoom } from './inspector-sheet-room.js';
import { pressRest } from './press-rest.js';
import { locked } from './save-lock.js';

/** @typedef {import('./standalone-shell.js').ShellEditor} ShellEditor */
const CANVAS = '[data-slot=agility-canvas]', TEXT = '[data-slot=agility-text]';
/** The room kept above a block brought in by its top, for its focus ring. */
const RING = 16;
/** Between the block's edge and the sheet, for its frame. */
const EDGE = 4;
/** Keys that write, or are held with one that does: they choose nothing. */
const WRITES = /^(.|Shift|Alt|AltGraph|Control|Meta|CapsLock|Dead|Process|Unidentified)$/su;

/**
 * Under 1660 px the inspector is a sheet pinned over the bottom of the canvas while a block is selected (index.html),
 * so a block can end up under it when selected or refocused. This lifts the block clear using its scroll margin.
 * Wider, the inspector is a column beside the canvas, and a block selected or focused outside the window (a new one
 * added at the end, or one reached by the arrows) is brought into it: the editor focuses blocks without scrolling.
 * A pressed pointer may be starting a drag, so the lift waits for the release, and runs as it
 * bubbles out of the window: the editor reads the release as a drop where the pointer is, so a scroll before its own
 * handler would move the block.
 * What is pressed with a mouse is in sight, and a click writes where it lands or a second one follows, so after a press
 * in words or a picture the page stays where it is, until the author does something else. The block's handle, and
 * Escape from the text that was pressed, are about the block: then the page moves once, and only as much as brings the
 * block out from under the sheet. The column covers nothing, so beside it nothing moves.
 * With nothing chosen the sheet is away, and words are seen and tapped where it comes up (panel-away.js). Until it is
 * there the page stays still, so that a second tap finds the words where the first one did.
 * @param {Document} doc @param {ShellEditor} editor
 */
function keepSelectedClear(doc, editor, /** @type {HTMLElement} */ aside) {
  const win = doc.defaultView;
  if (!win) return;
  let pressed = false;
  let pending = false, written = false;
  /** What the author did last: '' any of the ways that bring the block in whole. @type {'' | 'still' | 'uncover'} */
  let how = '';
  const reveal = () => {
    pending = false;
    if (how === 'still') return;
    const [id, other] = editor.selected;
    const style = win.getComputedStyle(aside);
    if (!id || other) return;
    const node = /** @type {HTMLElement | undefined} */ ([...editor.querySelectorAll('[data-slot=agility-block]')]
      .find((block) => block instanceof win.HTMLElement && block.dataset.blockId === id));
    if (!node) return;
    const { top, bottom } = node.getBoundingClientRect();
    const sheet = style.position === 'sticky' && style.bottom !== 'auto';
    const end = sheet ? aside.getBoundingClientRect().top : win.innerHeight;
    // The bar's line of words can stand at the top of the window (said-place.js).
    const said = written ? doc.querySelector('[data-slot=agility-said][data-hang]')?.clientHeight ?? 0 : 0;
    const from = (parseFloat(win.getComputedStyle(doc.documentElement).scrollPaddingTop) || 0) - said;
    if (how === 'uncover') {
      // Never so far that its first words go out at the top.
      const over = Math.ceil(Math.min(bottom + EDGE - end, top - from - RING));
      if (!sheet || bottom <= end || over <= 0) return;
      how = 'still';
      win.scrollBy({ top: over, behavior: 'instant' });
      return;
    }
    // A short canvas fits above the sheet as a whole. Aligning the last block alone
    // leaves the bottom gutter and the edge of its selection behind the sheet.
    if (sheet && bottom > end) {
      const canvas = node.closest(CANVAS)?.getBoundingClientRect();
      if (canvas && canvas.height > 0 && Math.ceil(canvas.height) < end) {
        win.scrollBy({ top: Math.ceil(canvas.bottom - end), behavior: 'instant' });
        return;
      }
    }
    if (top >= from && bottom <= end) return;
    // A block taller than the room (an image at phone width and 200 % text) shows its top, with room for its ring:
    // its name, words and picture start there. Aligned by its bottom, only an empty box and its handles showed.
    if (bottom - top + RING <= end - from) {
      // The desktop column has no sheet scroll margin. Keep the ring inside the viewport even
      // when scrollIntoView rounds a fractional bottom edge to the nearest CSS pixel.
      const margin = node.style.scrollMarginBlock;
      if (!sheet) node.style.scrollMarginBlock = '4px';
      node.scrollIntoView({ block: 'nearest' });
      if (!sheet) node.style.scrollMarginBlock = margin;
      return;
    }
    const margin = node.style.scrollMarginTop;
    node.style.scrollMarginTop = `${RING}px`;
    node.scrollIntoView({ block: 'start', behavior: 'instant' });
    node.style.scrollMarginTop = margin;
  };
  // Before the panel comes up again after a drag (below), which asks for the block too.
  win.addEventListener('keydown', ({ key = '', metaKey, ctrlKey }) => {
    // Undo and Redo go to the block they changed.
    if (WRITES.test(key) && !((metaKey || ctrlKey) && /^[yz]$/i.test(key))) return;
    how = how && key === 'Escape' ? 'uncover' : '';
  }, true);
  keepLow(win, editor, aside, () => {
    if (how === 'still') how = 'uncover';
    reveal();
  });
  const rest = pressRest(editor);
  /** Whether the press was a drag: no second tap comes, and the page moves before the block lands, not under it. */
  let dragged = false;
  const tapped = () => !dragged && !how && aside.style.visibility === 'hidden' && rest.resting()
    && !editor.querySelector(TEXT);
  const release = () => {
    pressed = false;
    if (pending && !tapped()) reveal();
  };
  rest.over(() => { if (pending && !pressed) reveal(); });
  const queueReveal = (after = false) => {
    written = after;
    if (pressed || tapped()) pending = true;
    else reveal();
  };
  win.addEventListener('pointerdown', ({ pointerType, target }) => {
    pressed = true;
    pending = dragged = false;
    const at = /** @type {Element} */ (target);
    how = pointerType !== 'mouse' || !at.closest?.(CANVAS) ? '' : at.closest('[data-grip]') ? 'uncover' : 'still';
  }, true);
  // A drop leaves the page as it was, whatever it was held by.
  win.addEventListener('pointerup', () => {
    dragged = Boolean(editor.querySelector(GHOST));
    if (how && dragged) how = 'still';
  }, true);
  // Once the author scrolls, the page is where they want it.
  win.addEventListener('wheel', () => { if (how) how = 'still'; }, { capture: true, passive: true });
  win.addEventListener('pointerup', release);
  win.addEventListener('pointercancel', release);
  win.addEventListener('blur', release);
  // A selection made while focus is on a control outside the canvas and the inspector (the bar's Undo bringing a
  // deleted block back) leaves the page put: the pressed control stays in the window, and focus moving to the block
  // brings it in (below).
  editor.addEventListener('bp-agility:select', () => {
    const at = doc.activeElement;
    if (!at || at === doc.body || at === editor || at.closest(CANVAS) || aside.contains(at)) queueReveal();
  });
  editor.addEventListener('focusin', (event) => {
    if (event.target instanceof win.Element && event.target.closest(CANVAS)) queueReveal();
  });
  // Restoring the controls after a write can move the paragraph below the fold again. But "Saving…" moves nothing: on
  // a phone it hangs over the text.
  return () => {
    const focus = doc.activeElement;
    if (focus?.matches('[data-slot=agility-block]') && editor.contains(focus)) queueReveal(true);
  };
}

/**
 * Mounts the block inspector first in the standalone inspector, which keeps it in view beside or under the canvas.
 * A valid edit is one patch-block op through the editor's apply, so it lands in history as one undo step; the
 * editor's read-only lock also locks the fields.
 * @param {import('./standalone-shell.js').PanelContext<ShellEditor & {
 *   deleteBlock?: (focusFromPanel: boolean) => boolean
 * }>} ctx
 */
export function mountBlockInspector({ doc, editor, inspector: aside, getDraft }) {
  // While an edit is saved the fields stay open, and an apply (a Tab out of a field, or Apply) is taken at once, as
  // every step is then (save-lock.js). While the page is replaced (Load, Reset, Undo reset) they take no words: those
  // would go with the page. What stands in them already stays there, and can be applied if the page does.
  const inspector = createBlockInspector(doc, {
    onDelete: editor.deleteBlock && (() => !locked(editor) && editor.deleteBlock(true)),
    onPatch: (patch, explicit) => {
      if (locked(editor)) return false;
      const block = editor.section?.blocks.find(({ id }) => id === patch.id);
      const accepted = editor.apply(patch, block && blockEditLabel(block, patch.set));
      if (accepted && explicit) editor.focusBlock(patch.id);
      return accepted;
    },
    onReplace: (patch, on) => fieldsOver(editor, patch, on),
    imageIssue: ({ id, set }) => {
      const section = editor.section;
      if (!section) return '';
      const blocks = section.blocks.map((block) => block.id === id ? { ...block, ...set } : block);
      const payload = draftPayload({ ...section, blocks }, editor.fields, getDraft()?.rev, undefined, editor.values);
      if (!draftTooLarge(payload)) return '';
      return /^data:/i.test(String(set.src)) ? DRAFT_IMAGE_TOO_LARGE : DRAFT_SIZE_HELP;
    },
    onShowBinding: () => focusBinding(doc),
    linkPage: () => ({ sectionId: editor.section?.id, blocks: editor.section?.blocks ?? [] }),
  });
  const { panel } = inspector;
  // The heading names the region once, like the other panels.
  const title = doc.createElement('h2');
  title.id = 'block-inspector-label';
  title.textContent = panel.getAttribute('aria-label');
  panel.removeAttribute('aria-label');
  panel.setAttribute('aria-labelledby', title.id);
  panel.classList.add('panel');
  panel.prepend(title);
  aside.prepend(panel);
  const place = mountPlaceFields(doc, editor, panel, () => locked(editor));
  mountEmptyPage(doc, editor, panel);

  const look = wordsGone(editor, panel, inspector);
  const sync = followChoice(editor, inspector, (selectionChanged = false, cancel = false) => {
    const [id, other] = editor.selected;
    const blocks = editor.section?.blocks ?? [];
    const block = !other && blocks.find((block) => block.id === id) || null;
    const state = { block, readOnly: locked(editor), onlyBlock: blocks.length === 1, fields: editor.fields,
      values: editor.values, cancel };
    return inspector.sync(state, new Set(blocks.map(({ id }) => id)), selectionChanged);
  });
  wireInspectorKeyboard(editor, panel, () => sync(false, true), inspector.putBack);
  const revealSaved = keepSelectedClear(doc, editor, /** @type {HTMLElement} */ (aside));
  if (doc.defaultView?.requestAnimationFrame) {
    let settle = () => {};
    keepSheetFocusInView(doc.defaultView, aside, () => settle());
    settle = fitSheetToRoom(doc.defaultView, aside);
  }
  // A bind, an unbind or its undo changes which slot the field owns: resync now, not after the save.
  editor.addEventListener('bp-agility:ops', () => sync());
  const Observer = doc.defaultView?.MutationObserver;
  const attributeFilter = ['readonly', 'draft-saving'];
  if (Observer) new Observer(() => sync()).observe(editor, { attributes: true, attributeFilter });
  sync();
  return () => { look(); sync(); place(); revealSaved?.(); };
}
