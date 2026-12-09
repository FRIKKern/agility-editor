import { createBlockInspector } from './block-inspector.js';

/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {import('./standalone-shell.js').ShellEditor} ShellEditor */

/**
 * Mounts the block inspector as the first standalone details row. A valid edit is one patch-block op through
 * the editor's apply, so it lands in history as one undo step; the editor's read-only lock also locks the fields.
 * @param {import('./standalone-shell.js').PanelContext<ShellEditor>} ctx
 */
export function mountBlockInspector({ doc, editor, details }) {
  const inspector = createBlockInspector(doc, {
    onPatch: (patch) => { if (editor.apply(patch)) editor.focusBlock(patch.id); },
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
  const sync = () => inspector.sync({ block: selected(), readOnly: editor.readOnly });

  editor.addEventListener('bp-agility:select', sync);
  const Observer = doc.defaultView?.MutationObserver;
  if (Observer) new Observer(sync).observe(editor, { attributes: true, attributeFilter: ['readonly'] });
  sync();
  return sync;
}
