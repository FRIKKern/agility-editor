import { blockEditLabel } from '../core/block-content.js';
import { DRAFT_IMAGE_TOO_LARGE, DRAFT_SIZE_HELP, draftPayload, draftTooLarge } from '../model/draft-size.js';
import { wireInspectorKeyboard } from './block-inspector-keyboard.js';
import { mountPlaceFields } from './block-inspector-place.js';
import { createBlockInspector } from './block-inspector.js';
import { focusBinding } from './difference-focus.js';
import { mountEmptyPage } from './empty-page-start.js';
import { keepSheetFocusInView } from './inspector-sheet-focus.js';
import { fitSheetToRoom } from './inspector-sheet-room.js';
import { pinnedRoom, settlePinned } from './pinned-room.js';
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
 * The tools pinned at the window's top take their room there too. All of it is one move, made as the block is chosen:
 * nothing moves the page a moment later, when the author or another part of the page may have gone somewhere else.
 * @param {Document} doc @param {ShellEditor} editor @param {Element} aside
 */
function keepSelectedClear(doc, editor, aside) {
  const win = doc.defaultView;
  if (!win) return;
  let pressed = false;
  let pending = false;
  /** @param {'press' | 'save' | ''} [after] what brings it in: a press, whose block the author already sees, or a save
   * that landed, which asks no more than that the block isn't out of the window
   * @param {boolean} [again] the tools were pinned, or let go, by the first move: the room is another */
  const reveal = (after = '', again = false) => {
    pending = false;
    const room = pinnedRoom(doc);
    const settle = () => {
      settlePinned(doc);
      if (!again && pinnedRoom(doc) !== room) reveal('', true);
    };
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
      if (canvas && canvas.height > 0 && Math.ceil(canvas.height) < end - room) {
        win.scrollBy({ top: Math.ceil(canvas.bottom - end), behavior: 'instant' });
        return settle();
      }
    }
    const fits = bottom - top + RING <= end - room;
    if (top >= (after === 'save' || (after && fits) ? 0 : room) && bottom <= end) return;
    // A block taller than the room (an image at phone width and 200 % text) shows its top, with room for its ring:
    // its name, words and picture start there. Aligned by its bottom, only an empty box and its handles showed.
    if (fits) {
      // The desktop column has no sheet scroll margin. Keep the ring inside the viewport even
      // when scrollIntoView rounds a fractional bottom edge to the nearest CSS pixel.
      const margin = node.style.scrollMarginBlock;
      if (!sheet) node.style.scrollMarginBlock = '4px';
      node.scrollIntoView({ block: 'nearest' });
      if (!sheet) node.style.scrollMarginBlock = margin;
      return settle();
    }
    const margin = node.style.scrollMarginTop;
    node.style.scrollMarginTop = `${RING}px`;
    node.scrollIntoView({ block: 'start', behavior: 'instant' });
    node.style.scrollMarginTop = margin;
    settle();
  };
  const release = () => {
    pressed = false;
    if (pending) reveal('press');
  };
  /** @param {'save' | ''} [after] */
  const queueReveal = (after) => {
    if (pressed) pending = true;
    else reveal(after);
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
  // A save draws the canvas again and gives the same block its focus back, whenever it lands: that is no arrival, and
  // the author may have scrolled since. A key that moves the block is one.
  let last = '', acted = false;
  win.addEventListener('keydown', () => {
    acted = true;
    win.requestAnimationFrame?.(() => { acted = false; });
  }, true);
  doc.addEventListener('focusin', ({ target }) => {
    const at = target instanceof win.Element && editor.contains(target) && target.closest(CANVAS)
      ? target.closest('[data-block-id]')?.getAttribute('data-block-id') ?? '' : null;
    if (at !== null) queueReveal(at && at === last && !acted ? 'save' : '');
    last = at ?? '';
  });
  // Restoring the controls after a write can move the paragraph below the fold again.
  return () => {
    const focus = doc.activeElement;
    if (focus?.matches('[data-slot=agility-block]') && editor.contains(focus)) queueReveal('save');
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
  const place = mountPlaceFields(doc, editor, panel, () => locked(editor));
  mountEmptyPage(doc, editor, panel);

  const sync = (selectionChanged = false, cancel = false) => {
    const [id, other] = editor.selected;
    const blocks = editor.section?.blocks ?? [];
    const block = !other && blocks.find((block) => block.id === id) || null;
    const readOnly = saving() ? editor.hasAttribute('readonly') : editor.readOnly;
    const state = { block, readOnly, onlyBlock: blocks.length === 1, fields: editor.fields,
      values: editor.values, cancel };
    return inspector.sync(state, new Set(blocks.map(({ id }) => id)), selectionChanged);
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
  editor.addEventListener('bp-agility:select', () => { say(); sync(true); });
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
  // A bind, an unbind or its undo changes which slot the field owns: resync now, not after the save.
  editor.addEventListener('bp-agility:ops', () => sync());
  const Observer = doc.defaultView?.MutationObserver;
  const attributeFilter = ['readonly', 'draft-saving'];
  if (Observer) new Observer(() => sync()).observe(editor, { attributes: true, attributeFilter });
  sync();
  return () => { sync(); place(); revealSaved?.(); };
}
