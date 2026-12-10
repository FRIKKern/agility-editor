// "+ Block" for the standalone editor: a trigger in the page nav that opens the block palette (block-palette.js) in
// a popover under it. Choosing a template sends one batch of seam 2 ops (palette-insertion.js) through the editor's
// own apply, so it is one undo step ("Undo Inserted Hero") and is saved like any other edit.
// An empty section has no block to follow, so it is refused until Barkpark has a verb that adds into a section.
// A template that adds document fields (the form group) needs a host that keeps the draft's field list
// (palette-fields.js); without one it is refused.

import { MAX_DOC_FIELDS, TOO_MANY_FIELDS } from '../model/doc-fields.js';
import { createBlockPalette } from './block-palette.js';
import { draftFields, withTemplateFields } from './palette-fields.js';
import { insertionOps } from './palette-insertion.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('./block-palette.js').Insertion} Insertion */
/** @typedef {import('./palette-insertion.js').Op} Op */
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
const EMPTY_SECTION = 'This section is empty. Blocks cannot be added to it here yet.';
// under the trigger, its end edge on the trigger's, kept 16px inside the window; the filter takes focus first
const PLACEMENT = { side: 'bottom', align: 'end', 'side-offset': '8', 'collision-padding': '16' };
let mounts = 0;

/**
 * Lays the palette out as two groups of compact rows with no bullets, under the filter and its status line: the
 * basics as one wrapping row of buttons, the layouts each a title over its description and button. Structure only,
 * inline, so layout.css keeps its budget; colour and type stay with the tokens and BarkUI. Nothing the filter hides
 * takes a display, which would beat its hidden attribute.
 * @param {HTMLElement} panel
 */
function compact(panel) {
  panel.style.cssText = 'display: grid';
  const bare = 'list-style: none; margin: 0; padding: 0; gap: 0.5rem';
  for (const part of /** @type {HTMLElement[]} */ (Array.from(panel.children))) {
    if (part.dataset.slot === 'agility-block-palette-status') part.style.cssText = 'margin: 0.5rem 0 0';
    if (part.dataset.slot !== 'agility-block-palette-group') continue;
    part.style.cssText = 'margin-top: 1rem';
    const [heading, list] = /** @type {HTMLElement[]} */ (Array.from(part.children));
    const basics = part.dataset.group === 'basics';
    heading.style.cssText = 'margin: 0 0 0.5rem; font-size: inherit; color: var(--ui-muted-foreground)';
    list.style.cssText = `${bare}; display: ${basics ? 'flex; flex-wrap: wrap' : 'grid; gap: 0.75rem'}`;
    if (basics) continue;
    for (const item of Array.from(list.children)) {
      const [title, summary] = /** @type {HTMLElement[]} */ (Array.from(item.children));
      title.style.cssText = 'margin: 0; font-size: inherit';
      summary.style.cssText = 'margin: 0.25rem 0';
    }
  }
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
      unavailableReason: section?.blocks.length === 0 ? EMPTY_SECTION : '',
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
      if (now.section.blocks.length) refuse('The page changed. Choose the block again.');
      return;
    }
    const { fieldNames } = insertion;
    // with no field list to save them in, its document fields and their bindings would be lost
    if (fieldNames.length && !setFields) return refuse('This block adds document fields, which cannot be added here.');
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
