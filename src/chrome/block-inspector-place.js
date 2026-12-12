import { resolvePlaces } from '../canvas/grid.js';
import { stepName } from '../model/block-said.js';
import { closeGestureRows } from '../ops/remove-block.js';
import { createPlaceInspector } from './place-inspector.js';

/** @typedef {import('./standalone-shell.js').ShellEditor} ShellEditor */
/** @typedef {import('../ops/place.js').PlaceOp} PlaceOp */

/**
 * Mounts Row, Column and their spans after the block's own fields, so a block moves and resizes by typing and a press
 * as well as by a drag (WCAG 2.5.7). They change the frame being edited, Wide or Compact, as a drag does: the place
 * and the rows it leaves empty closed go through the editor's apply as one undo step. A value out of range keeps its
 * field's own words and applies nothing. Returns its sync, for a loaded or saved draft.
 * @param {Document} doc @param {ShellEditor} editor @param {Element} after the block inspector's panel
 * @param {() => boolean} readOnly
 */
export function mountPlaceFields(doc, editor, after, readOnly) {
  const { panel, sync: show } = createPlaceInspector(doc, {
    area: true,
    onOp(op) {
      const section = editor.section;
      if (op.op !== 'place' || !section || readOnly()) return;
      const block = section.blocks.find(({ id }) => id === op.id);
      const [r0, c0, r1, c1] = resolvePlaces(section, op.frame)[op.id]?.area ?? [];
      const [n0, m0, n1, m1] = op.area ?? [];
      const moved = n0 !== r0 || m0 !== c0, resized = n1 - n0 !== r1 - r0 || m1 - m0 !== c1 - c0;
      const verb = resized ? (moved ? 'Moved and resized' : 'Resized') : 'Moved';
      const ops = closeGestureRows(section, [/** @type {PlaceOp} */ (op)]);
      editor.apply(/** @type {any} */ (ops), `${verb} ${stepName(block, undefined, editor.fields)}`);
    },
  });
  // The heading names the region once, as the block inspector's does.
  const title = doc.createElement('h2');
  title.id = 'place-inspector-label';
  title.textContent = panel.getAttribute('aria-label');
  panel.removeAttribute('aria-label');
  panel.setAttribute('aria-labelledby', title.id);
  panel.classList.add('panel');
  panel.prepend(title);
  after.after(panel);
  const sync = () => {
    const [id, other] = editor.selected;
    const block = (!other && editor.section?.blocks.find((block) => block.id === id)) || null;
    show({ section: editor.section, frame: editor.frame ?? '', block, readOnly: readOnly() });
  };
  editor.addEventListener('bp-agility:select', sync);
  editor.addEventListener('bp-agility:ops', sync);
  const Observer = doc.defaultView?.MutationObserver;
  if (Observer) new Observer(sync).observe(editor, { attributes: true, attributeFilter: ['frame', 'readonly'] });
  sync();
  return sync;
}
