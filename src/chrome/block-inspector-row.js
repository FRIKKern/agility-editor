import { DRAFT_IMAGE_TOO_LARGE, DRAFT_SIZE_HELP, draftPayload, draftTooLarge } from '../model/draft-size.js';
import { createBlockInspector } from './block-inspector.js';

/** @typedef {import('../model/types.js').Block} Block */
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
 * Mounts the block inspector as the first standalone details row. A valid edit is one patch-block op through
 * the editor's apply, so it lands in history as one undo step; the editor's read-only lock also locks the fields.
 * @param {import('./standalone-shell.js').PanelContext<ShellEditor & {
 *   deleteBlock?: (focusFromPanel: boolean) => boolean
 * }>} ctx
 */
export function mountBlockInspector({ doc, editor, details, getDraft }) {
  const inspector = createBlockInspector(doc, {
    onDelete: editor.deleteBlock && (() => editor.deleteBlock(true)),
    onPatch: (patch) => { if (editor.apply(patch)) editor.focusBlock(patch.id); },
    imageIssue: ({ id, set }) => {
      const section = editor.section;
      if (!section) return '';
      const blocks = section.blocks.map((block) => block.id === id ? { ...block, ...set } : block);
      if (!draftTooLarge(draftPayload({ ...section, blocks }, editor.fields, getDraft()?.rev))) return '';
      return /^data:/i.test(String(set.src)) ? DRAFT_IMAGE_TOO_LARGE : DRAFT_SIZE_HELP;
    },
    onShowBinding: () => showBinding(doc),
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
  details.prepend(panel);

  /** @returns {Block | null} */
  const selected = () => (editor.selected.length === 1
    && editor.section?.blocks.find(({ id }) => id === editor.selected[0])) || null;
  const sync = () => inspector.sync({ block: selected(), readOnly: editor.readOnly, fields: editor.fields });

  editor.addEventListener('bp-agility:select', sync);
  // A bind, an unbind or its undo changes which slot the field owns: resync now, not after the save.
  editor.addEventListener('bp-agility:ops', sync);
  const Observer = doc.defaultView?.MutationObserver;
  if (Observer) new Observer(sync).observe(editor, { attributes: true, attributeFilter: ['readonly'] });
  sync();
  return sync;
}
