import { blockEditLabel } from '../core/block-content.js';
import { DRAFT_IMAGE_TOO_LARGE, DRAFT_SIZE_HELP, draftPayload, draftTooLarge } from '../model/draft-size.js';
import { wireInspectorKeyboard } from './block-inspector-keyboard.js';
import { createBlockInspector } from './block-inspector.js';

/** @typedef {import('./standalone-shell.js').ShellEditor} ShellEditor */

/**
 * Focuses the Field binding panel's field choice, which names the bound field and leads to Unbind (binding-mount.js
 * mounts it as #field-binding). A locked choice takes no focus, so the panel itself takes it then.
 * @param {Document} doc
 */
function showBinding(doc) {
  const region = /** @type {HTMLElement | null} */ (doc.getElementById('field-binding'));
  if (!region) return;
  const choice = /** @type {HTMLElement | null} */ (region.querySelector('[data-slot="select-trigger"]'));
  choice?.focus();
  if (!choice || doc.activeElement !== choice) {
    region.tabIndex = -1;
    region.focus();
  }
  region.scrollIntoView?.({ block: 'nearest' });
}

/**
 * Under 1660 px the inspector is a sheet pinned over the bottom of the canvas while a block is selected (index.html),
 * so a block can end up under it when selected or refocused. This lifts the block clear using its scroll margin.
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
    if (!id || other || style.position !== 'sticky' || style.bottom === 'auto') return;
    const node = [...editor.querySelectorAll('[data-slot=agility-block]')]
      .find((block) => block instanceof win.HTMLElement && block.dataset.blockId === id);
    if (node && node.getBoundingClientRect().bottom > aside.getBoundingClientRect().top) {
      node.scrollIntoView({ block: 'nearest' });
    }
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
  editor.addEventListener('bp-agility:select', queueReveal);
  editor.addEventListener('focusin', queueReveal);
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
  const inspector = createBlockInspector(doc, {
    onDelete: editor.deleteBlock && (() => editor.deleteBlock(true)),
    onPatch: (patch, explicit) => {
      const block = editor.section?.blocks.find(({ id }) => id === patch.id);
      const accepted = editor.apply(patch, block && blockEditLabel(block));
      if (accepted && explicit) editor.focusBlock(patch.id);
      return accepted;
    },
    imageIssue: ({ id, set }) => {
      const section = editor.section;
      if (!section) return '';
      const blocks = section.blocks.map((block) => block.id === id ? { ...block, ...set } : block);
      if (!draftTooLarge(draftPayload({ ...section, blocks }, editor.fields, getDraft()?.rev))) return '';
      return /^data:/i.test(String(set.src)) ? DRAFT_IMAGE_TOO_LARGE : DRAFT_SIZE_HELP;
    },
    onShowBinding: () => showBinding(doc),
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

  const sync = (selectionChanged = false, cancel = false) => {
    const [id, other] = editor.selected;
    const blocks = editor.section?.blocks ?? [];
    const block = !other && blocks.find((block) => block.id === id) || null;
    const state = { block, readOnly: editor.readOnly, onlyBlock: blocks.length === 1, fields: editor.fields, cancel };
    return inspector.sync(state, new Set(blocks.map(({ id }) => id)), selectionChanged);
  };

  editor.addEventListener('bp-agility:select', () => sync(true));
  wireInspectorKeyboard(editor, panel, () => sync(false, true));
  keepSelectedClear(doc, editor, aside);
  // A bind, an unbind or its undo changes which slot the field owns: resync now, not after the save.
  editor.addEventListener('bp-agility:ops', () => sync());
  const Observer = doc.defaultView?.MutationObserver;
  if (Observer) new Observer(() => sync()).observe(editor, { attributes: true, attributeFilter: ['readonly'] });
  sync();
  return () => sync();
}
