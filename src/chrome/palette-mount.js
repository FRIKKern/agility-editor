// "+ Block" for the standalone editor: a trigger in the page nav that opens the block palette (block-palette.js) in
// a popover under it. Choosing a template sends one batch of seam 2 ops (palette-insertion.js) through the editor's
// own apply, so it is one undo step ("Undo Inserted Hero") and is saved like any other edit: at once, also while a save
// runs, and the next save takes it (save-lock.js). While the page is replaced nothing can be added, and it says so.
// An empty section has no block to follow, so it is refused until Barkpark has a verb that adds into a section.
// No template adds document fields: a block's words are its own until the author binds it.

import { typeName } from '../model/block-type-name.js';
import { createBlockPalette } from './block-palette.js';
import { insertionOps } from './palette-insertion.js';
import { withShort } from './said-fit.js';
import { locked } from './save-lock.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('./block-palette.js').Insertion} Insertion */
/** @typedef {import('./palette-insertion.js').Op} Op */
/**
 * The editor this mounts beside: <bp-agility>, or anything shaped like it.
 * `doc` and `schema` are the document's values and fields, when the editor has a store for them.
 * @typedef {{ section: Section | null, selected: string[], frame: string, readOnly: boolean,
 *   hasAttribute: (name: string) => boolean, getAttribute: (name: string) => string | null,
 *   fields?: import('../model/bound-display.js').FieldTitles, doc?: Record<string, unknown>,
 *   schema?: { type: string, fields: any[] },
 *   apply: (ops: Op[], label?: string, quote?: string, trigger?: HTMLElement) => boolean,
 *   focusBlock: (id: string) => boolean }} PaletteEditor
 * `say` speaks where the editor's moves and Undo do (its canvas's key note); `quiet` says without showing.
 * @typedef {{ doc: Document, editor: PaletteEditor, nav: Element, say?: (text: string, quiet?: boolean) => void,
 *   onBusy?: (cb: (busy: boolean) => void) => unknown }} MountContext
 */

const XHTML = 'http://www.w3.org/1999/xhtml';
// it names the way out in the canvas's and inspector's words (empty-page-start.js)
const EMPTY_SECTION = 'This page has no blocks, so there is nowhere to place one. '
  + 'Use Start again on the canvas for a page to write on.';
// under the trigger, its end edge on the trigger's, kept 16px inside the window; the filter takes focus first
const PLACEMENT = { side: 'bottom', align: 'end', 'side-offset': '8', 'collision-padding': '16' };
let mounts = 0;

/** What an insert added, for the canvas's key note: "Added Heading.", "Added Hero: heading, paragraph, action.",
 * "Added Metric strip: 3 metrics." In little room only its name. @param {Insertion} insertion */
export function addedSaid({ label, state, blockIds }) {
  const name = label.replace(/^Inserted /, '');
  if (blockIds.length < 2) return `Added ${name}.`;
  /** @type {Map<string, number>} */ const kinds = new Map();
  for (const id of blockIds) {
    const kind = typeName(state.section.blocks.find((block) => block.id === id)?.type).toLowerCase();
    kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
  }
  const parts = [...kinds].map(([kind, n]) => (n > 1 ? `${n} ${kind}s` : kind)).join(', ');
  return withShort(`Added ${name}: ${parts}.`, `Added ${name}.`);
}

/**
 * Lays the palette out as three groups of compact rows with no bullets, under the filter and its status line: the
 * basics and the columns as a wrapping row of buttons each, the layouts each a title over its description and button.
 * Each block's drawing stands before its name.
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
    for (const item of Array.from(list.children)) {
      if (row) {
        // the drawing sits a little nearer the edge than words do, and "Three columns" wraps at 200 % text
        const slot = /** @type {HTMLElement} */ (item.children[0].children[0]);
        slot.style.cssText = 'gap: calc(var(--ui-spacing) * 1.5); padding-inline-start: calc(var(--ui-spacing) * 2.5);'
          + ' white-space: normal; text-align: start; height: auto; min-height: calc(var(--ui-spacing) * 9)';
        continue;
      }
      const [title, summary, add] = /** @type {HTMLElement[]} */ (Array.from(item.children));
      title.style.cssText = 'display: flex; align-items: center; gap: 0.5rem; margin: 0; font-size: inherit';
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
 * the first new block (a Hero's title, where its reading starts), or back to the button that opened the palette when
 * the editor cannot show it yet, and the canvas's key note, where moves and Undo speak, says what was added.
 * @param {MountContext} ctx
 */
export function mount({ doc, editor, nav, say, onBusy }) {
  const palette = createBlockPalette(doc, { onInsert, refresh: sync });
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
  // past the edge, held there by UI SDK's 10rem least width. Nor wider than 27rem, so it has
  // room to end at the edge of the trigger, which a Mac's narrower letters bring nearer: the basics take two lines
  content.style.cssText = 'box-sizing: border-box; min-inline-size: 0; max-inline-size: min(100vw - 32px, 27rem)';
  const title = doc.createElement('ui-popover-title');
  title.textContent = 'Add a block';
  panel.removeAttribute('aria-label');
  content.append(title, panel);
  popover.append(trigger, content);

  /** Every button that opens this palette; panel-add.js puts its own here too. */
  const triggers = [button];
  const opener = () => triggers.find((each) => each.getAttribute('aria-expanded') === 'true') ?? button;

  function sync() {
    const { section, frame } = editor;
    palette.sync({
      section, frame: frame === 'compact' ? 'compact' : 'wide', readOnly: locked(editor),
      unavailableReason: section?.blocks.length === 0 ? EMPTY_SECTION : '',
      ...(editor.doc && { doc: editor.doc }), ...(editor.schema && { schema: editor.schema }),
    });
  }

  const isOpen = () => Boolean(popover.open);
  const open = () => { added = false; sync(); popover.open = true; };
  const close = () => { popover.open = false; };

  /** @param {string} message */
  const refuse = (message) => { if (status) status.textContent = message; };

  /** Whether the open list has added its block: one that is closing takes no second press. */ let added = false;
  /** The palette has just read the page, so the plan is for the page as it is. @param {Insertion} insertion */
  function onInsert(insertion) {
    const { section, selected } = editor;
    if (!section || added) return;
    const from = opener();
    const [id] = insertion.blockIds;
    const text = insertion.blockIds.length === 1 && insertion.state.section.blocks
      .some(block => block.id === id && ['quote', 'paragraph', 'heading'].includes(block.type));
    // A single text block opens for typing at once, and so does the first heading of ready-made columns.
    const write = text ? id : /^(?:two|three)-columns-/.test(id) ? insertion.blockIds[1] : '';
    let ok = false;
    try {
      const ops = insertionOps(section, insertion, selected.length === 1 ? selected[0] : undefined);
      ok = write ? editor.apply(ops, insertion.label, write, from) : editor.apply(ops, insertion.label);
    } catch { ok = false; }
    if (!ok) return refuse('Could not add the block. The page is unchanged.');
    added = true;
    // focus that moves out of the popover closes it and stays where it went; a plain close returns it to the trigger
    const writing = write !== '' && editor.selected[0] === write;
    const shown = writing || editor.focusBlock(id);
    close();
    if (!shown) from.focus();
    // What opens for typing the editor says itself, once the host has said yes (canvas-input.js).
    if (!write) say?.(addedSaid(insertion), !shown);
  }

  // what can be added is read when it opens, however it was opened, and again as the page is locked or let go
  popover.addEventListener('openchange', (/** @type {Event} */ event) => {
    if (!(/** @type {CustomEvent} */ (event).detail?.value)) return;
    added = false;
    sync();
  });
  onBusy?.(() => { if (isOpen()) sync(); });
  nav.append(popover);
  return { trigger: button, triggers, popover, panel, open, close, isOpen };
}
