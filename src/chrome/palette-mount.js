// "+ Block" for the standalone editor: a trigger in the page nav that opens the block palette (block-palette.js) in
// a popover under it. Choosing a template sends one batch of seam 2 ops (palette-insertion.js) through the editor's
// own apply, so it is one undo step ("Undo Inserted Hero") and is saved like any other edit.
// An empty section has no block to follow, so it is refused until Barkpark has a verb that adds into a section.
// No template adds document fields: a block's words are its own until the author binds it.

import { typeName } from '../model/block-type-name.js';
import { createBlockPalette } from './block-palette.js';
import { insertionOps } from './palette-insertion.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('./block-palette.js').Insertion} Insertion */
/** @typedef {import('./palette-insertion.js').Op} Op */
/**
 * The editor this mounts beside: <bp-agility>, or anything shaped like it.
 * `doc` and `schema` are the document's values and fields, when the editor has a store for them.
 * @typedef {{ section: Section | null, selected: string[], frame: string, readOnly: boolean, rev?: string,
 *   hasAttribute?: (name: string) => boolean,
 *   fields?: import('../model/bound-display.js').FieldTitles, doc?: Record<string, unknown>,
 *   schema?: { type: string, fields: any[] },
 *   apply: (ops: Op[], label?: string, quote?: string, trigger?: HTMLElement) => boolean,
 *   focusBlock: (id: string) => boolean }} PaletteEditor
 * `say` speaks where the editor's moves and Undo do (its canvas's key note); `quiet` says without showing.
 * @typedef {{ doc: Document, editor: PaletteEditor, nav: Element, say?: (text: string, quiet?: boolean) => void,
 *   getDraft?: () => unknown, isBusy?: () => boolean, onBusy?: (cb: (busy: boolean) => void) => unknown }} MountContext
 */

const XHTML = 'http://www.w3.org/1999/xhtml';
// it names the way out in the canvas's and inspector's words (empty-page-start.js)
const EMPTY_SECTION = 'This page has no blocks, so there is nowhere to place one. '
  + 'Use Start again on the canvas to bring back the starting blocks.';
// under the trigger, its end edge on the trigger's, kept 16px inside the window; the filter takes focus first
const PLACEMENT = { side: 'bottom', align: 'end', 'side-offset': '8', 'collision-padding': '16' };
let mounts = 0;

/** What an insert added, for the canvas's key note: "Added Heading.", "Added Hero: heading, paragraph, action.",
 * "Added Metric strip: 3 metrics." @param {Insertion} insertion */
export function addedSaid({ label, state, blockIds }) {
  const name = label.replace(/^Inserted /, '');
  if (blockIds.length < 2) return `Added ${name}.`;
  /** @type {Map<string, number>} */ const kinds = new Map();
  for (const id of blockIds) {
    const kind = typeName(state.section.blocks.find((block) => block.id === id)?.type).toLowerCase();
    kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
  }
  return `Added ${name}: ${[...kinds].map(([kind, n]) => (n > 1 ? `${n} ${kind}s` : kind)).join(', ')}.`;
}

/**
 * Lays the palette out as three groups of compact rows with no bullets, under the filter and its status line: the
 * basics and the columns as a wrapping row of buttons each, the layouts each a title over its description and button.
 * Structure only, inline, so layout.css keeps its budget; colour and type stay with the tokens and BarkUI. Nothing the
 * filter hides takes a display, which would beat its hidden attribute.
 * @param {HTMLElement} panel
 */
function compact(panel) {
  panel.style.cssText = 'display: grid';
  const bare = 'list-style: none; margin: 0; padding: 0; gap: 0.5rem';
  for (const part of /** @type {HTMLElement[]} */ (Array.from(panel.children))) {
    if (part.dataset.slot === 'agility-block-palette-status') part.style.cssText = 'margin: 0.5rem 0 0';
    if (part.dataset.slot !== 'agility-block-palette-group') continue;
    part.style.cssText = 'margin-top: 1rem';
    const [heading, ...rest] = /** @type {HTMLElement[]} */ (Array.from(part.children)), list = rest.at(-1);
    if (!list) continue;
    if (rest.length > 1) rest[0].style.cssText = 'margin: 0 0 0.5rem';
    const row = part.dataset.group !== 'layouts';
    heading.style.cssText = 'margin: 0 0 0.5rem; font-size: inherit; color: var(--ui-foreground)';
    list.style.cssText = `${bare}; display: ${row ? 'flex; flex-wrap: wrap' : 'grid; gap: 0.75rem'}`;
    if (row) continue;
    for (const item of Array.from(list.children)) {
      const [title, summary, add] = /** @type {HTMLElement[]} */ (Array.from(item.children));
      title.style.cssText = 'margin: 0; font-size: inherit';
      summary.style.cssText = 'margin: 0.25rem 0';
      // "Add Callout card" wraps rather than hold the popover wider than a 320px window at 200 % text
      const slot = /** @type {HTMLElement | undefined} */ (add?.children[0]);
      if (slot) slot.style.cssText = 'white-space: normal; height: auto; min-height: calc(var(--ui-spacing) * 8)';
    }
  }
}

/**
 * Mounts "+ Block" into `ctx.nav` as a BarkUI popover: the trigger is a native button slot, like the nav's other
 * buttons, and the palette opens under it, over the page but not modal. Opening puts focus in the filter; Escape
 * closes it with focus back on the trigger, and a press or focus outside closes it. After an insert, focus goes to
 * the first new block (a Hero's title, where its reading starts), or back to the trigger when the editor cannot show
 * it yet, and the canvas's key note, where moves and Undo speak, says what was added.
 * @param {MountContext} ctx
 */
export function mount({ doc, editor, nav, say, isBusy, getDraft, onBusy }) {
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
  // and no wider than the window less 16px each side, padding and all: at 200 % text on a 320px phone it ran 57px
  // past the edge, held there by UI SDK's 10rem least width
  content.style.cssText = 'box-sizing: border-box; min-inline-size: 0; max-inline-size: calc(100vw - 32px)';
  const title = doc.createElement('ui-popover-title');
  title.textContent = 'Add a block';
  panel.removeAttribute('aria-label');
  content.append(title, panel);
  popover.append(trigger, content);

  /** What the palette planned against: the section, the frame and the revision, as JSON. */
  let planned = '';
  const saving = () => Boolean(isBusy?.() && getDraft?.());
  /** @type {{ insertion: Insertion, page: string } | null} */ let waiting = null;
  const page = () => JSON.stringify([editor.frame, editor.selected, editor.section]);
  const draft = () => {
    const { section, selected, frame, readOnly, rev } = editor;
    return { section, selected, frame, readOnly, rev, key: JSON.stringify([frame, rev ?? null, section]) };
  };

  function sync() {
    const { section, frame, readOnly, key } = draft();
    planned = key;
    palette.sync({
      section, frame: frame === 'compact' ? 'compact' : 'wide', readOnly: Boolean(readOnly && !saving()),
      unavailableReason: section?.blocks.length === 0 ? EMPTY_SECTION : '',
      ...(editor.doc && { doc: editor.doc }), ...(editor.schema && { schema: editor.schema }),
    });
  }

  const isOpen = () => Boolean(popover.open);
  const open = () => { sync(); popover.open = true; };
  const close = () => { waiting = null; popover.open = false; };

  /** @param {string} message */
  const refuse = (message) => { if (status) status.textContent = message; };

  /** @param {Insertion} insertion */
  function onInsert(insertion) {
    const now = draft();
    if (!now.section || (now.readOnly && !saving())) return refuse('Read-only. Blocks cannot be added.');
    if (now.key !== planned) {
      sync();
      if (now.section.blocks.length) refuse('The page changed. Choose the block again.');
      return;
    }
    if (saving()) {
      waiting ??= { insertion, page: page() };
      return refuse('Adding the block when the save finishes.');
    }
    const selected = now.selected.length === 1 ? now.selected[0] : undefined;
    const [id] = insertion.blockIds;
    const quote = insertion.blockIds.length === 1 && insertion.state.section.blocks
      .some(block => block.id === id && block.type === 'quote');
    // A quote opens for typing at once, and so does the first heading of ready-made columns.
    const write = quote ? id : /^(?:two|three)-columns-/.test(id) ? insertion.blockIds[1] : '';
    let ok = false;
    try {
      const ops = insertionOps(now.section, insertion, selected);
      ok = write ? editor.apply(ops, insertion.label, write, button) : editor.apply(ops, insertion.label);
    } catch { ok = false; }
    if (!ok) return refuse('Could not add the block. The page is unchanged.');
    // focus that moves out of the popover closes it and stays where it went; a plain close returns it to the trigger
    const writing = write !== '' && editor.selected[0] === write;
    const shown = writing || editor.focusBlock(id);
    close();
    if (!shown) button.focus();
    // What opens for typing the editor says itself, once the host has said yes (canvas-input.js).
    if (!write) say?.(addedSaid(insertion), !shown);
  }

  // the palette plans against the page as it is when it opens, however it was opened
  popover.addEventListener('openchange', (/** @type {Event} */ event) => {
    if (/** @type {CustomEvent} */ (event).detail?.value) sync();
    else waiting = null;
  });
  // Leaving an inline editor to open the palette starts a PUT. The page stays usable through
  // that temporary lock. Recheck the selection and contents before using the new revision.
  onBusy?.(busy => {
    if (!isOpen()) return;
    sync();
    if (busy || !waiting) return;
    const choice = waiting;
    queueMicrotask(() => {
      if (waiting !== choice || !isOpen() || saving()) return;
      waiting = null;
      if (editor.hasAttribute?.('draft-unsaved')) return refuse('Retry the save before adding a block.');
      if (page() !== choice.page) return refuse('The page changed. Choose the block again.');
      onInsert(choice.insertion);
    });
  });
  nav.append(popover);
  return { trigger: button, popover, panel, open, close, isOpen };
}
