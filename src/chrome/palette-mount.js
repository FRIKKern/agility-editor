// "+ Block" for the standalone editor: a trigger in the page nav that opens the block palette (block-palette.js)
// beside the canvas. Choosing a template sends one batch of seam 2 ops through the editor's own apply, so it is one
// undo step ("Undo Inserted Hero") and is saved like any other edit: an insert-after per new block (after the
// section's last block when no single block is selected), then one place per block whose box moves, then the new
// blocks' places. It never sends append-block: Barkpark appends that to the document's top level, outside the section.
// An empty section has no block to follow, so it is refused until Barkpark has a verb that adds into a section.
// Block order is the reading order (seam 1 rule 8), so the new blocks follow the selected block in block order. In
// each frame the template planned, rows open below the selected block's box (below every box when appending):
// boxes that start lower move down by the template's height. Where boxes sit on the grid is not the reading order,
// and no frame is written whole, so the place ops commute per (frame, block) (seam 2 rule 4).

import { isPinned } from '../model/place.js';
import { createBlockPalette } from './block-palette.js';
import { createChromeButton } from './button.js';

/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../model/types.js').Place} Place */
/** @typedef {import('./block-palette.js').Insertion} Insertion */
/** @typedef {{ op: string, [key: string]: unknown }} Op */
/**
 * The editor this mounts beside: <bp-agility>, or anything shaped like it.
 * `doc` and `schema` are the document's values and fields, when the editor has a store for them.
 * @typedef {{ section: Section | null, selected: string[], frame: string, readOnly: boolean, rev?: string,
 *   doc?: Record<string, unknown>, schema?: { type: string, fields: any[] },
 *   apply: (ops: Op[], label?: string) => boolean, focusBlock: (id: string) => boolean }} PaletteEditor
 * @typedef {{ doc: Document, editor: PaletteEditor, nav: Element, details: Element }} MountContext
 */

const ESCAPE = 'Escape';
let mounts = 0;

/** @param {Record<string, Place>} planned @param {Set<string>} fresh @param {string | undefined} after */
function openRows(planned, fresh, after) {
  const entries = Object.entries(planned);
  const added = entries.filter(([id]) => fresh.has(id));
  const kept = entries.filter(([id]) => !fresh.has(id));
  const top = added.reduce((min, [, { area }]) => Math.min(min, area[0]), Infinity);
  const left = added.reduce((min, [, { area }]) => Math.min(min, area[1]), Infinity);
  const height = added.reduce((max, [, { area }]) => Math.max(max, area[2]), top) - top;
  const anchor = after !== undefined && !fresh.has(after) && Object.hasOwn(planned, after) ? planned[after] : null;
  let cut = anchor ? anchor.area[2] : kept.reduce((end, [, { area }]) => Math.max(end, area[2]), 1);
  // a block that spans the cut would sit across the new rows: cut below it instead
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
    out[id] = { ...place, area: [r0 - top + cut, c0 - left + 1, r1 - top + cut, c1 - left + 1] };
  }
  return out;
}

const sameArea = (/** @type {Place | undefined} */ a, /** @type {Place} */ b) =>
  Boolean(a) && JSON.stringify(a?.area) === JSON.stringify(b.area);

/**
 * Turns a palette insertion planned against `base` into one batch of seam 2 ops: an insert-after per new block,
 * chained after `after` (after `base`'s last block when `after` is not one of its blocks; an empty `base` throws, as
 * there is nothing to follow), then a place for each block whose box moves in
 * a frame the plan gave places, then the new blocks' places. A derived frame's first place carries its derived
 * boxes, which pins it (seam 2 rule 1); undoing that place unpins it again.
 * @param {Section} base @param {Insertion} insertion @param {string} [after]
 * @returns {Op[]}
 */
export function insertionOps(base, { state, blockIds }, after) {
  const fresh = new Set(blockIds);
  const anchor = base.blocks.some(({ id }) => id === after) ? after : undefined;
  const last = anchor ?? base.blocks.at(-1)?.id;
  if (last === undefined) throw new Error('an empty section has no block to insert after');
  const blocks = state.section.blocks.filter(({ id }) => fresh.has(id));
  /** @type {Op[]} */ const inserts = blocks.map((block, i) => ({
    op: 'insert-after', afterId: i ? blocks[i - 1].id : last, block,
  }));
  /** @type {Op[]} */ const moved = [];
  /** @type {Op[]} */ const added = [];
  /** @type {Map<string, Record<string, Place>>} */ const derived = new Map();
  for (const [frame, { places: planned }] of Object.entries(state.section.layout.frames)) {
    if (!planned || !blockIds.some((id) => Object.hasOwn(planned, id))) continue;
    const old = base.layout.frames[frame];
    const boxes = isPinned(old) ? old.places
      : Object.fromEntries(Object.entries(planned).filter(([id]) => !fresh.has(id)));
    if (!isPinned(old)) derived.set(frame, boxes);
    for (const [id, place] of Object.entries(openRows(planned, fresh, anchor))) {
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
 * Mounts "+ Block" into `ctx.nav` and its palette into `ctx.details`. The palette starts closed; Escape inside it
 * closes it and puts focus back on the trigger. After an insert, focus goes to the first new block, or back to the
 * trigger when the editor cannot show it yet.
 * @param {MountContext} ctx
 */
export function mount({ doc, editor, nav, details }) {
  const palette = createBlockPalette(doc, { onInsert });
  const { panel } = palette;
  const filter = /** @type {HTMLInputElement | null} */ (panel.querySelector('input'));
  const status = panel.querySelector('[role="status"]');
  panel.id = `agility-block-palette-${++mounts}`;
  panel.className = 'panel';
  panel.hidden = true;
  const trigger = createChromeButton(doc, '+ Block', () => (panel.hidden ? open() : close()));
  trigger.host.setAttribute('aria-controls', panel.id);
  trigger.host.setAttribute('aria-expanded', 'false');
  trigger.setDisabled(false);

  /** What the palette planned against: the section, the frame and the revision, as JSON. */
  let planned = '';
  const draft = () => {
    const { section, selected, frame, readOnly, rev } = editor;
    return { section, selected, frame, readOnly, rev, key: JSON.stringify([frame, rev ?? null, section]) };
  };

  function sync() {
    const { section, frame, readOnly, key } = draft();
    planned = key;
    palette.sync({
      section, frame: frame === 'compact' ? 'compact' : 'wide', readOnly: Boolean(readOnly),
      ...(editor.doc && { doc: editor.doc }), ...(editor.schema && { schema: editor.schema }),
    });
  }

  function open() {
    sync();
    panel.hidden = false;
    trigger.host.setAttribute('aria-expanded', 'true');
    filter?.focus();
  }

  function close(refocus = false) {
    panel.hidden = true;
    trigger.host.setAttribute('aria-expanded', 'false');
    if (refocus) /** @type {HTMLElement} */ (trigger.slot).focus();
  }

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
    // its document fields would need field ops in the same batch, which the editor cannot send yet
    if (insertion.fieldNames.length) return refuse('This block adds document fields, which cannot be added here yet.');
    if (!now.section.blocks.length) return refuse('This section is empty. Blocks cannot be added to it here yet.');
    const selected = now.selected.length === 1 ? now.selected[0] : undefined;
    let ok = false;
    try { ok = editor.apply(insertionOps(now.section, insertion, selected), insertion.label); } catch { ok = false; }
    if (!ok) return refuse('Could not add the block. The page is unchanged.');
    close();
    if (!editor.focusBlock(insertion.blockIds[0])) /** @type {HTMLElement} */ (trigger.slot).focus();
  }

  panel.addEventListener('keydown', (/** @type {Event} */ event) => {
    if (/** @type {KeyboardEvent} */ (event).key !== ESCAPE) return;
    event.preventDefault();
    event.stopPropagation();
    close(true);
  });
  trigger.slot.addEventListener('keydown', (/** @type {Event} */ event) => {
    if (/** @type {KeyboardEvent} */ (event).key === ESCAPE && !panel.hidden) close(true);
  });
  nav.append(trigger.host);
  details.append(panel);
  return { trigger: trigger.host, panel, open, close, isOpen: () => !panel.hidden };
}
