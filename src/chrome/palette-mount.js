// "+ Block" for the standalone editor: a trigger in the page nav that opens the block palette (block-palette.js) in
// a popover under it. Choosing a template sends one batch of seam 2 ops (palette-insertion.js) through the editor's
// own apply, so it is one undo step ("Undo Inserted Hero") and is saved like any other edit: at once, also while a save
// runs, and the next save takes it (save-lock.js). While the page is replaced nothing can be added, and it says so.
// An empty section has no block to follow, so it is refused until Barkpark has a verb that adds into a section.
// No template adds document fields: a block's words are its own until the author binds it.

import { typeName } from '../model/block-type-name.js';
import { createBlockPalette } from './block-palette.js';
import { keepFit, MOST } from './palette-fit.js';
import { insertionOps } from './palette-insertion.js';
import { backToWriting, writingAt } from './palette-return.js';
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
// The menu's name is for a screen reader: the search field says it to the eye.
const UNSEEN = 'position: absolute; width: 1px; height: 1px; min-height: 0; margin: 0; padding: 0; overflow: hidden;'
  + ' clip-path: inset(50%); white-space: nowrap';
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
 * Mounts "+ Block" into `ctx.nav` as a BarkUI popover: the trigger is a native button slot, like the nav's other
 * buttons, and the palette opens under it, over the page but not modal. Opening puts focus in the filter; Escape
 * closes it with the caret back in the text the author was writing in, else focus back on the trigger
 * (palette-return.js), and a press or focus outside closes it. After an insert, focus goes to the first new block (a
 * Hero's title, where its reading starts), or back to the button that opened the palette when the editor cannot show
 * it yet, and the canvas's key note, where moves and Undo speak, says what was added.
 * @param {MountContext} ctx
 */
export function mount({ doc, editor, nav, say, onBusy }) {
  const palette = createBlockPalette(doc, { onInsert, refresh: sync });
  const { panel, head } = palette;
  const status = panel.querySelector('[role="status"]');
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
  // No wider than the window less 16px each side, also at 200 % text on a 320px phone, nor than 27rem, so it has room
  // to end at the edge of the trigger. As wide when the filter leaves little. The rows bring their own air.
  const wide = 'min(100vw - 32px, 27rem)';
  content.style.cssText = `box-sizing: border-box; min-inline-size: 0; inline-size: ${wide}; max-inline-size: ${wide};`
    + ` max-height: ${MOST}; padding: 0; gap: 0; border-radius: calc(var(--ui-radius) * 2); scrollbar-width: none`;
  const title = doc.createElement('ui-popover-title');
  title.textContent = 'Add a block';
  title.style.cssText = UNSEEN;
  panel.removeAttribute('aria-label');
  content.append(title, panel);
  popover.append(trigger, content);
  keepFit(content, panel, head, palette.fitted);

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
  const start = () => { added = false; sync(); palette.reset(); };
  const open = () => { start(); popover.open = true; };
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

  // The press on a trigger ends an open text, so where the author was is read as the button goes down.
  /** @type {ReturnType<typeof writingAt>} */ let was = null;
  const pressed = (/** @type {Event} */ { type, target }) => {
    if (isOpen()) return;
    const on = triggers.some((each) => each.contains(/** @type {Node} */ (target)));
    if (type === 'pointerdown' || on) was = on && type === 'pointerdown' ? writingAt(doc) : null;
  };
  for (const type of ['pointerdown', 'keydown']) doc.addEventListener?.(type, pressed, true);
  // what can be added is read when it opens, however it was opened, and again as the page is locked or let go
  popover.addEventListener('openchange', (/** @type {Event} */ event) => {
    const { value, reason } = /** @type {CustomEvent} */ (event).detail ?? {};
    if (value) { start(); return; }
    const place = reason === 'escape-key' ? was : null, from = opener();
    // Once the popover has closed and given focus back to its trigger.
    if (place) queueMicrotask(() => { if (!backToWriting(doc, editor, place)) from.focus(); });
  });
  onBusy?.(() => { if (isOpen()) sync(); });
  nav.append(popover);
  return { trigger: button, triggers, popover, panel, open, close, isOpen };
}
