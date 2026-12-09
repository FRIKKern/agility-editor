import { boundField } from '../model/bound-display.js';
import { createBlockInspector } from './block-inspector.js';
import { fieldPathText } from './field-path-text.js';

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
 * @param {import('./standalone-shell.js').PanelContext<ShellEditor>} ctx
 */
export function mountBlockInspector({ doc, editor, details }) {
  const inspector = createBlockInspector(doc, {
    onPatch: (patch) => { if (editor.apply(patch)) editor.focusBlock(patch.id); },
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
  const sync = () => {
    const block = selected();
    inspector.sync({ block, readOnly: editor.readOnly });
    const field = boundField(block);
    if (!field.includes('.')) return;
    // The inspector supplies the note's words. Preserve them when adding visual breaks to the selected path.
    for (const note of panel.querySelectorAll('[data-block-type]:not([hidden]) ui-field-description:not([hidden])')) {
      const text = note.textContent, start = text.indexOf(field);
      if (start < 0 || note.querySelector('wbr')) continue;
      note.replaceChildren(text.slice(0, start), fieldPathText(doc, field), text.slice(start + field.length));
    }
  };

  editor.addEventListener('bp-agility:select', sync);
  // A bind, an unbind or its undo changes which slot the field owns: resync now, not after the save.
  editor.addEventListener('bp-agility:ops', sync);
  const Observer = doc.defaultView?.MutationObserver;
  if (Observer) new Observer(sync).observe(editor, { attributes: true, attributeFilter: ['readonly'] });
  sync();
  return sync;
}
