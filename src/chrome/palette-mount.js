// "+ Block" for the standalone editor: a trigger in the page nav that opens the block palette (block-palette.js) in
// a popover under it. Choosing a template sends one batch of seam 2 ops through the editor's own apply, so it is one
// undo step ("Undo Inserted Hero") and is saved like any other edit: an insert-after per new block (after the
// section's last block when no single block is selected), then one place per block whose box moves, then the new
// blocks' places. It never sends append-block: Barkpark appends that to the document's top level, outside the section.
// An empty section has no block to follow, so it is refused until Barkpark has a verb that adds into a section.
// A template that adds document fields (the form group) needs a host that keeps the draft's field list
// (palette-fields.js); without one it is refused.
// Block order is the reading order (seam 1 rule 8), so the new blocks follow the selected block's template group.
// In each planned frame, rows open below the group's boxes (below every box when appending). Boxes that start
// lower move down by the template's height. Place ops commute per (frame, block) (seam 2 rule 4).

import { templateGroupAt } from '../core/block-templates.js';
import { MAX_DOC_FIELDS, TOO_MANY_FIELDS } from '../model/doc-fields.js';
import { isPinned } from '../model/place.js';
import { createBlockPalette } from './block-palette.js';
import { draftFields, withTemplateFields } from './palette-fields.js';

/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../model/types.js').Place} Place */
/** @typedef {import('./block-palette.js').Insertion} Insertion */
/** @typedef {import('../ops/place.js').PlaceOp} PlaceOp */
/** @typedef {import('../ops/insert-after.js').InsertAfterOp | PlaceOp} Op */
/**
 * The editor this mounts beside: <bp-agility>, or anything shaped like it.
 * `doc` and `schema` are the document's values and fields, when the editor has a store for them.
 * @typedef {{ section: Section | null, selected: string[], frame: string, readOnly: boolean, rev?: string,
 *   fields?: import('../model/bound-display.js').FieldTitles, doc?: Record<string, unknown>,
 *   schema?: { type: string, fields: any[] },
 *   apply: (ops: Op[], label?: string) => boolean, focusBlock: (id: string) => boolean }} PaletteEditor
 * The standalone shell also hands over its draft and the field list it saves with it.
 * @typedef {import('../model/doc-fields.js').DocField} DocField
 * @typedef {{ doc: Document, editor: PaletteEditor, nav: Element, getDraft?: () => { fields?: DocField[] } | undefined,
 *   setFields?: (fields: DocField[]) => void }} MountContext
 */

const XHTML = 'http://www.w3.org/1999/xhtml';
// under the trigger, its end edge on the trigger's, kept 16px inside the window; the filter takes focus first
const PLACEMENT = { side: 'bottom', align: 'end', 'side-offset': '8', 'collision-padding': '16' };
let mounts = 0;

/**
 * Lays the palette out as compact rows with no bullets. Structure only, inline, so layout.css keeps its budget;
 * colour and type stay with the tokens and BarkUI.
 * @param {HTMLElement} panel
 */
function compact(panel) {
  panel.style.cssText = 'display: grid; gap: 0.75rem';
  const list = /** @type {HTMLElement | null} */ (panel.querySelector('ul'));
  if (!list) return;
  list.style.cssText = 'list-style: none; margin: 0; padding: 0; display: grid; gap: 0.75rem';
  for (const item of Array.from(list.children, (child) => /** @type {HTMLElement} */ (child))) {
    item.style.cssText = 'display: grid; gap: 0.25rem; justify-items: start';
    const heading = /** @type {HTMLElement | undefined} */ (item.children[0]);
    if (heading) heading.style.cssText = 'margin: 0; font-size: inherit';
  }
}

/** @param {Record<string, Place>} planned @param {Set<string>} fresh @param {string[]} anchors */
function openRows(planned, fresh, anchors) {
  const entries = Object.entries(planned);
  const added = entries.filter(([id]) => fresh.has(id));
  const kept = entries.filter(([id]) => !fresh.has(id));
  const top = added.reduce((min, [, { area }]) => Math.min(min, area[0]), Infinity);
  const left = added.reduce((min, [, { area }]) => Math.min(min, area[1]), Infinity);
  const edge = kept.reduce((min, [, { area }]) => Math.min(min, area[1]), left);
  const height = added.reduce((max, [, { area }]) => Math.max(max, area[2]), top) - top;
  const anchorEnd = kept.reduce((end, [id, { area }]) => anchors.includes(id) ? Math.max(end, area[2]) : end, 0);
  let cut = anchorEnd || kept.reduce((end, [, { area }]) => Math.max(end, area[2]), 1);
  // a block across the cut would straddle the new rows: cut below it
  for (let moved = true; moved;) {
    moved = false;
    for (const [, { area: [r0, , r1] }] of kept) if (r0 < cut && cut < r1) { cut = r1; moved = true; }
  }
  /** @type {Record<string, Place>} */ const out = {};
  for (const [id, place] of kept) {
    const [r0, c0, r1, c1] = place.area;
    out[id] = r0 < cut ? place : { ...place, area: [r0 + height, c0, r1 + height, c1] };
  }
  for (const [id, place] of added) {
    const [r0, c0, r1, c1] = place.area;
    out[id] = { ...place, area: [r0 - top + cut, c0 - left + edge, r1 - top + cut, c1 - left + edge] };
  }
  return out;
}

const sameArea = (/** @type {Place | undefined} */ a, /** @type {Place} */ b) =>
  Boolean(a) && JSON.stringify(a?.area) === JSON.stringify(b.area);

/**
 * Turns a palette insertion planned against `base` into one batch of seam 2 ops: an insert-after per new block,
 * chained after the group containing `after` (or the section's last block without a valid anchor), then a place
 * for each moved box in a planned frame, then the new blocks' places. A derived frame's first place carries its
 * derived boxes, which pins it (seam 2 rule 1). Undoing that place unpins it again.
 * @param {Section} base @param {Insertion} insertion @param {string} [after]
 * @returns {Op[]}
 */
export function insertionOps(base, { state, blockIds }, after) {
  const fresh = new Set(blockIds);
  const selected = base.blocks.findIndex(({ id }) => id === after);
  const anchors = selected < 0 ? [] : templateGroupAt(base.blocks, selected);
  const last = anchors.at(-1) ?? base.blocks.at(-1)?.id;
  if (last === undefined) throw new Error('an empty section has no block to insert after');
  const blocks = state.section.blocks.filter(({ id }) => fresh.has(id));
  /** @type {Op[]} */ const inserts = blocks.map((block, i) => ({
    op: 'insert-after', afterId: i ? blocks[i - 1].id : last, block,
  }));
  /** @type {PlaceOp[]} */ const moved = [];
  /** @type {PlaceOp[]} */ const added = [];
  /** @type {Map<string, Record<string, Place>>} */ const derived = new Map();
  for (const [frame, { places: planned }] of Object.entries(state.section.layout.frames)) {
    if (!planned || !blockIds.some((id) => Object.hasOwn(planned, id))) continue;
    const old = base.layout.frames[frame];
    const boxes = isPinned(old) ? old.places
      : Object.fromEntries(Object.entries(planned).filter(([id]) => !fresh.has(id)));
    if (!isPinned(old)) derived.set(frame, boxes);
    for (const [id, place] of Object.entries(openRows(planned, fresh, anchors))) {
      if (fresh.has(id)) added.push({ op: 'place', frame, id, area: place.area });
      else if (!sameArea(boxes[id], place)) moved.push({ op: 'place', frame, id, area: place.area });
    }
  }
  const places = [...moved, ...added];
  for (const [frame, boxes] of derived) {
    const first = places.find((op) => op.frame === frame);
    if (first) first.derived = structuredClone(boxes);
  }
  return [...inserts, ...places];
}

/**
 * Mounts "+ Block" into `ctx.nav` as a BarkUI popover: the trigger is a native button slot, like the nav's other
 * buttons, and the palette opens under it, over the page but not modal. Opening puts focus in the filter; Escape
 * closes it with focus back on the trigger, and a press or focus outside closes it. After an insert, focus goes to
 * the last new block, or back to the trigger when the editor cannot show it yet.
 * @param {MountContext} ctx
 */
export function mount({ doc, editor, nav, getDraft, setFields }) {
  const palette = createBlockPalette(doc, { onInsert });
  const { panel } = palette;
  const status = panel.querySelector('[role="status"]');
  compact(panel);
  const popover = /** @type {HTMLElement & { open?: boolean }} */ (doc.createElement('ui-popover'));
  popover.dataset.slot = 'agility-block-popover';
  const trigger = doc.createElement('ui-popover-trigger');
  const button = /** @type {HTMLButtonElement} */ (doc.createElementNS(XHTML, 'button'));
  button.type = 'button';
  button.dataset.slot = 'button';
  button.textContent = '+ Block';
  button.title = 'Add a block to the page';
  trigger.append(button);
  const content = doc.createElement('ui-popover-content');
  content.id = `agility-block-palette-${++mounts}`;
  for (const [name, value] of Object.entries(PLACEMENT)) content.setAttribute(name, value);
  const title = doc.createElement('ui-popover-title');
  title.textContent = 'Add a block';
  panel.removeAttribute('aria-label');
  content.append(title, panel);
  popover.append(trigger, content);

  /** What the palette planned against: the section, the frame and the revision, as JSON. */
  let planned = '';
  const draft = () => {
    const { section, selected, frame, readOnly, rev } = editor;
    return { section, selected, frame, readOnly, rev, key: JSON.stringify([frame, rev ?? null, section]) };
  };

  const workingFields = () => draftFields({ fields: editor.fields ?? getDraft?.()?.fields }, editor.section);

  function sync() {
    const { section, frame, readOnly, key } = draft();
    planned = key;
    // New field names are minted clear of the draft's own, so a second form group never reuses one.
    const schema = editor.schema ?? (setFields && { type: 'page', fields: workingFields() });
    palette.sync({
      section, frame: frame === 'compact' ? 'compact' : 'wide', readOnly: Boolean(readOnly),
      ...(editor.doc && { doc: editor.doc }), ...(schema && { schema }),
    });
  }

  const isOpen = () => Boolean(popover.open);
  const open = () => { sync(); popover.open = true; };
  const close = () => { popover.open = false; };

  /** @param {string} message */
  const refuse = (message) => { if (status) status.textContent = message; };

  /** @param {Insertion} insertion */
  function onInsert(insertion) {
    const now = draft();
    if (!now.section || now.readOnly) return refuse('Read-only. Blocks cannot be added.');
    if (now.key !== planned) {
      sync();
      return refuse('The page changed. Choose the block again.');
    }
    const { fieldNames } = insertion;
    // with no field list to save them in, its document fields and their bindings would be lost
    if (fieldNames.length && !setFields) return refuse('This block adds document fields, which cannot be added here.');
    if (!now.section.blocks.length) return refuse('This section is empty. Blocks cannot be added to it here yet.');
    const selected = now.selected.length === 1 ? now.selected[0] : undefined;
    const fields = fieldNames.length ? workingFields() : [];
    if (fields.length + fieldNames.length > MAX_DOC_FIELDS) return refuse(TOO_MANY_FIELDS);
    if (setFields && fieldNames.length) setFields(withTemplateFields(fields, insertion));
    let ok = false;
    try { ok = editor.apply(insertionOps(now.section, insertion, selected), insertion.label); } catch { ok = false; }
    if (!ok) {
      if (setFields && fieldNames.length) setFields(fields);
      return refuse('Could not add the block. The page is unchanged.');
    }
    // focus that moves out of the popover closes it and stays where it went; a plain close returns it to the trigger
    const shown = editor.focusBlock(insertion.blockIds.at(-1));
    close();
    if (!shown) button.focus();
  }

  // the palette plans against the page as it is when it opens, however it was opened
  popover.addEventListener('openchange', (/** @type {Event} */ event) => {
    if (/** @type {CustomEvent} */ (event).detail?.value) sync();
  });
  nav.append(popover);
  return { trigger: button, popover, panel, open, close, isOpen };
}
