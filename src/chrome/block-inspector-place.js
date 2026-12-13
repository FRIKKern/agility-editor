import { resolvePlaces } from '../canvas/grid.js';
import { stepName } from '../model/block-said.js';
import { closeGestureRows } from '../ops/remove-block.js';
import { createChromeButton } from './button.js';
import { createPlaceInspector } from './place-inspector.js';

/** @typedef {import('./standalone-shell.js').ShellEditor} ShellEditor */
/** @typedef {import('../ops/place.js').PlaceOp} PlaceOp */

let nextRegion = 0;

/**
 * Mounts Row, Column and their spans at the end of the block's panel, behind Layout (closed, so the sheet keeps its
 * height until an author opens it), so a block moves and resizes by typing and a press as well as by a drag
 * (WCAG 2.5.7). They change the frame being edited, Wide or Compact, as a drag does: the place and the rows it
 * leaves empty closed go through the editor's apply as one undo step. A value out of range keeps its field's own
 * words and applies nothing. Returns its sync, for a loaded or saved draft.
 * @param {Document} doc @param {ShellEditor} editor @param {Element} panel the block inspector's panel
 * @param {() => boolean} readOnly
 */
export function mountPlaceFields(doc, editor, panel, readOnly) {
  const place = createPlaceInspector(doc, {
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
  // A disclosure. Its button sits in the Apply row after Delete block (short, so the row stays one line in the 22rem
  // column), so the sheet keeps its height, and its fields
  // end the panel: the row, pinned at the sheet's foot, never sits over them, and Row is the next stop after it.
  const region = doc.createElement('div');
  region.id = `agility-place-fields-${++nextRegion}`;
  region.dataset.slot = 'agility-place-disclosure';
  region.style.flexBasis = '100%';
  place.panel.removeAttribute('aria-label');
  region.append(place.panel);
  const open = (/** @type {boolean} */ expanded) => {
    region.hidden = !expanded || toggle.host.hidden;
    toggle.slot.setAttribute('aria-expanded', String(expanded));
  };
  const toggle = createChromeButton(doc, 'Layout', () => open(region.hidden));
  toggle.host.dataset.slot = 'agility-place-toggle';
  toggle.setDisabled(false);
  toggle.slot.setAttribute('aria-controls', region.id);
  open(false);
  const row = panel.querySelector(':scope > [data-slot=agility-block-actions]');
  const note = row?.querySelector(':scope > p');
  if (note) note.before(toggle.host);
  else (row ?? panel).append(toggle.host);
  panel.append(region);
  const sync = () => {
    const [id, other] = editor.selected;
    const block = (!other && editor.section?.blocks.find((block) => block.id === id)) || null;
    place.sync({ section: editor.section, frame: editor.frame ?? '', block, readOnly: readOnly() });
    toggle.host.hidden = place.panel.hidden;
    open(toggle.slot.getAttribute('aria-expanded') === 'true');
  };
  // Escape that discards the block's words discards the numbers typed here too, before the panel moves focus.
  panel.addEventListener('keydown', (event) => {
    const key = /** @type {KeyboardEvent} */ (event);
    if (key.key === 'Escape' && !key.isComposing && key.keyCode !== 229) place.discard();
  }, true);
  editor.addEventListener('bp-agility:select', sync);
  editor.addEventListener('bp-agility:ops', sync);
  const Observer = doc.defaultView?.MutationObserver;
  if (Observer) new Observer(sync).observe(editor, { attributes: true, attributeFilter: ['frame', 'readonly'] });
  sync();
  return sync;
}
