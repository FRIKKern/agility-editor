import { askFirst } from '../canvas/open-box.js';
import { blockEditLabel } from '../core/block-content.js';
import { DRAFT_IMAGE_TOO_LARGE, DRAFT_SIZE_HELP, draftPayload, draftTooLarge } from '../model/draft-size.js';
import { wireInspectorKeyboard } from './block-inspector-keyboard.js';
import { mountPlaceFields } from './block-inspector-place.js';
import { createBlockInspector } from './block-inspector.js';
import { focusBinding } from './difference-focus.js';
import { mountEmptyPage } from './empty-page-start.js';
import { keepSheetFocusInView } from './inspector-sheet-focus.js';
import { fitSheetToRoom } from './inspector-sheet-room.js';
import { locked } from './save-lock.js';

/** @typedef {import('./standalone-shell.js').ShellEditor} ShellEditor */
const CANVAS = '[data-slot=agility-canvas]';
/** The room kept above a block brought in by its top, for its focus ring. */
const RING = 16;

/**
 * Under 1660 px the inspector is a sheet pinned over the bottom of the canvas while a block is selected (index.html),
 * so a block can end up under it when selected or refocused. This lifts the block clear using its scroll margin.
 * Wider, the inspector is a column beside the canvas, and a block selected or focused outside the window (a new one
 * added at the end, or one reached by the arrows) is brought into it: the editor focuses blocks without scrolling.
 * A pressed pointer may be starting a drag, so the lift waits for the release, and runs as it
 * bubbles out of the window: the editor reads the release as a drop where the pointer is, so a scroll before its own
 * handler would move the block.
 * @param {Document} doc @param {ShellEditor} editor @param {Element} aside
 */
function keepSelectedClear(doc, editor, aside) {
  const win = doc.defaultView;
  if (!win) return;
  let pressed = false;
  let pending = false;
  const reveal = () => {
    pending = false;
    const [id, other] = editor.selected;
    const style = win.getComputedStyle(aside);
    if (!id || other) return;
    const node = /** @type {HTMLElement | undefined} */ ([...editor.querySelectorAll('[data-slot=agility-block]')]
      .find((block) => block instanceof win.HTMLElement && block.dataset.blockId === id));
    if (!node) return;
    const { top, bottom } = node.getBoundingClientRect();
    const sheet = style.position === 'sticky' && style.bottom !== 'auto';
    const end = sheet ? aside.getBoundingClientRect().top : win.innerHeight;
    // A short canvas fits above the sheet as a whole. Aligning the last block alone
    // leaves the bottom gutter and the edge of its selection behind the sheet.
    if (sheet && bottom > end) {
      const canvas = node.closest(CANVAS)?.getBoundingClientRect();
      if (canvas && canvas.height > 0 && Math.ceil(canvas.height) < end) {
        win.scrollBy({ top: Math.ceil(canvas.bottom - end), behavior: 'instant' });
        return;
      }
    }
    if (top >= 0 && bottom <= end) return;
    // A block taller than the room (an image at phone width and 200 % text) shows its top, with room for its ring:
    // its name, words and picture start there. Aligned by its bottom, only an empty box and its handles showed.
    if (bottom - top + RING <= end) {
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
  const release = () => {
    pressed = false;
    if (pending) reveal();
  };
  const queueReveal = () => {
    if (pressed) pending = true;
    else reveal();
  };
  win.addEventListener('pointerdown', () => { pressed = true; }, true);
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
  // Restoring the controls after a write can move the paragraph below the fold again.
  return () => {
    const focus = doc.activeElement;
    if (focus?.matches('[data-slot=agility-block]') && editor.contains(focus)) queueReveal();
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
export function mountBlockInspector({ doc, editor, inspector: aside, getDraft, isBusy, onBusy }) {
  // While a save runs the fields stay open, so keys typed then are kept. An apply (a Tab out of a field, or Apply) is
  // taken at once, as every step is during a save (save-lock.js): later it could land on words written
  // after it. While the page is being replaced it waits for that. Loading has no draft yet: that stays locked.
  const saving = () => Boolean(isBusy?.() && getDraft());
  /** @type {boolean | undefined} */ let waiting;
  const inspector = createBlockInspector(doc, {
    onDelete: editor.deleteBlock && (() => !locked(editor) && editor.deleteBlock(true)),
    onPatch: (patch, explicit) => {
      if (saving() && locked(editor)) {
        waiting = waiting || explicit;
        return false;
      }
      waiting = undefined;
      const block = editor.section?.blocks.find(({ id }) => id === patch.id);
      const accepted = editor.apply(patch, block && blockEditLabel(block, patch.set));
      if (accepted && explicit) editor.focusBlock(patch.id);
      return accepted;
    },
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
  // A field that is marked can't be applied. Undo, or another width, waits until the author has put it right.
  askFirst(editor, () => {
    inspector.mark();
    const wrong = /** @type {HTMLElement | undefined} */ ([...panel.querySelectorAll('[data-invalid]')]
      .find((field) => field.matches('input, textarea') && !field.closest('[hidden]')));
    wrong?.focus();
    return !wrong;
  });
  const place = mountPlaceFields(doc, editor, panel, () => locked(editor));
  mountEmptyPage(doc, editor, panel);

  /** `undone`: blocks whose kept words go. */
  const sync = (selectionChanged = false, cancel = false, /** @type {string[]} */ undone = []) => {
    const [id, other] = editor.selected;
    const blocks = editor.section?.blocks ?? [];
    const block = !other && blocks.find((block) => block.id === id) || null;
    const readOnly = saving() ? editor.hasAttribute('readonly') : editor.readOnly;
    const state = { block, readOnly, onlyBlock: blocks.length === 1, fields: editor.fields,
      values: editor.values, cancel };
    const keeps = blocks.map(({ id }) => id).filter((id) => !undone.includes(id));
    return inspector.sync(state, new Set(keeps), selectionChanged);
  };

  // Said beside Apply, where the author is, when the save an apply waited for fails.
  const note = doc.createElement('p');
  note.dataset.slot = 'agility-inspector-wait-note';
  note.setAttribute('role', 'alert');
  note.hidden = true;
  // Inline, as the delete note's rule is: index.html and layout.css are at their byte budgets.
  note.style.cssText = 'flex-basis: 100%; margin: 0; color: var(--ui-foreground)';
  panel.querySelector('[data-slot=agility-block-actions]')?.append(note);
  const say = (/** @type {string} */ words = '') => { note.textContent = words; note.hidden = !words; };
  /** What was said of words kept for the block that is chosen just now. Undo chooses the block it changes, and tells of
   * its step right after. */ let back = '';
  editor.addEventListener('bp-agility:select', () => {
    say();
    back = inspector.kept(editor.selected[0]) ?? '';
    sync(true);
    if (back) queueMicrotask(() => { back = ''; });
  });
  editor.addEventListener('bp-agility:ops', () => say());
  // The save has ended: apply what waited, unless the author is still in a field, whose own Tab or Enter applies it.
  // After the shell has settled its controls, since the apply starts the next save. A save that failed leaves the
  // page as the server doesn't have it, so nothing is applied on top: the words stay in the fields, and the note
  // says why.
  onBusy?.((busy) => {
    if (busy) say();
    if (!busy && waiting !== undefined) queueMicrotask(() => {
      const explicit = waiting;
      if (saving() || explicit === undefined) return;
      waiting = undefined;
      if (editor.hasAttribute('draft-unsaved')) {
        say('Not applied: the edit before it didn’t save. Your words are still here. Apply them once it saves.');
        return;
      }
      const field = doc.activeElement?.closest('input[name], textarea[name]');
      if (field && panel.contains(field)) return;
      sync();
      inspector.submit(explicit);
    });
  });
  wireInspectorKeyboard(editor, panel, () => sync(false, true));
  const revealSaved = keepSelectedClear(doc, editor, aside);
  if (doc.defaultView?.requestAnimationFrame) {
    let settle = () => {};
    keepSheetFocusInView(doc.defaultView, aside, () => settle());
    settle = fitSheetToRoom(doc.defaultView, aside);
  }
  // A bind, an unbind or its undo changes which slot the field owns: resync now, not after the save. Words that were
  // kept for a block are about the block as it was: when Undo or Redo changes it, they go, and the panel says so.
  editor.addEventListener('bp-agility:ops', (event) => {
    const { history, ops } = /** @type {CustomEvent} */ (event).detail ?? {}, [chosen] = editor.selected;
    /** @type {string[]} */ const undone = history ? ops.map((/** @type {{ id: string }} */ { id }) => id) : [];
    const lost = undone.map((id) => id === chosen && back || inspector.kept(id)).find(Boolean);
    sync(false, Boolean(back) && undone.includes(chosen), undone);
    const words = lost?.split(' wasn’t applied')[0], by = history === 'redo' ? 'Redo' : 'Undo';
    if (words) say(`${words} is gone: ${by} changed that block.`);
  });
  const Observer = doc.defaultView?.MutationObserver;
  const attributeFilter = ['readonly', 'draft-saving'];
  if (Observer) new Observer(() => sync()).observe(editor, { attributes: true, attributeFilter });
  sync();
  return () => { sync(); place(); revealSaved?.(); };
}
