import { H3 } from './mail-preview-markup.js';
import { readerState } from '../model/bound-display.js';
import { emptyReaderBlock, readerSectionTitle } from '../model/reader-words.js';

// The note's words when there is nothing to draw, or the preview can't be built: plain words, what to do next, and
// never an empty frame or an error's own text. Start again is the empty canvas's way back (empty-page-start.js).
export const NO_BLOCKS = 'Nothing to preview yet. This page has no blocks: use Start again on the canvas for '
  + 'a page to write on.';
export const NO_WORDS = 'Nothing to preview yet. Add words or a picture to a block on the canvas, and they show here '
  + 'once saved.';
export const FAILED_NEXT = 'Saving is not affected. Undo your last change or keep editing; the preview tries again '
  + 'after each save.';

/** @typedef {import('../model/binding.js').DocSchema} DocSchema */
/** @typedef {import('../model/bound-display.js').FieldTitles} FieldTitles */
/** @typedef {{ doc: {}, schema: DocSchema }} PreviewContext */
/** @typedef {import('../model/bound-display.js').ReaderGap} ReaderGap */
/** @typedef {{ section: unknown, context: PreviewContext, fields?: FieldTitles, readOnly: boolean,
 * opening?: boolean,
 * selectedBlockId?: string, previousIds?: string[], selectedItem?: number, gaps?: ReaderGap[] }} PreviewState */
/**
 * @typedef {{ element: HTMLElement, controls?: HTMLElement, after?: Element, sync: (state?: PreviewState) => void }}
 * PreviewPanel `controls`, if any, go first, under the heading and above anything that updates on its own, so they
 * never move. Rows the host adds to the region before it opens, such as Web differences, go after `after` (else after
 * `element`), so the preview's own controls come first in Tab order.
 */
/**
 * @typedef {{ label: string, failed: string, createPanel: (doc: Document) => PreviewPanel,
 * selection?: () => Pick<PreviewState, 'selectedBlockId' | 'previousIds' | 'selectedItem'> }} PreviewKind
 * `label` names the region and `failed` is the note shown when the preview cannot be built.
 */

/**
 * A read-only preview of a saved section, in a region named by its heading. Built on first open, the panel
 * shows what `sync` hands it, as a reader sees it (`readerState`). The
 * preview lists omitted blocks in `gaps` and gets a schema naming the bound fields. A preview that cannot be built
 * says so in the region and never throws into the caller, so saving is unaffected.
 * @param {Element} dock the container the region joins
 * @param {PreviewKind} kind
 * @param {string} regionId a unique ID when several previews share a document
 */
export function mountPreviewRegion(dock, { label, failed: FAILED, createPanel, selection }, regionId) {
  const doc = dock.ownerDocument;
  const region = doc.createElement('section');
  region.className = 'panel';
  region.id = regionId;
  region.hidden = true;
  const heading = doc.createElement('h2');
  heading.id = `${regionId}-heading`;
  heading.tabIndex = -1;
  heading.textContent = label;
  heading.style.marginBlockEnd = '0.5rem'; // the preview's box is low: the room goes to the preview
  region.setAttribute('aria-labelledby', heading.id);
  const note = doc.createElement('p');
  note.setAttribute('role', 'status');
  const emptyTitle = doc.createElement('h3');
  emptyTitle.style.cssText = H3;
  region.append(heading, note);
  dock.append(region);

  /** @type {PreviewPanel | undefined} */ let panel;
  /** @type {{ section?: unknown, fields?: FieldTitles, values?: object }} */ let snapshot = {};
  let failed = false;
  /** What the host added to the region before the panel was built. @type {Element[]} */ let rows = [];

  /** Hides the panel or shows it, with the host's rows after its preview, or after it while it is hidden.
   * @param {boolean} hidden */
  function hide(hidden) {
    for (const node of [panel?.element, panel?.controls]) if (node) node.hidden = hidden;
    const at = hidden ? panel?.element : panel?.after ?? panel?.element;
    // Moved only when out of place: a move would take focus from a row.
    if (at && rows.length && at.nextElementSibling !== rows[0]) at.after(...rows);
  }

  function show(opening = false) {
    if (region.hidden) return;
    emptyTitle.remove();
    try {
      const { section, fields } = snapshot;
      const shown = failed ? undefined : readerState(/** @type {any} */ (section), fields, snapshot.values);
      if (shown?.section?.type === 'section' && Array.isArray(shown.section.blocks)
        && shown.section.blocks.every(emptyReaderBlock)) {
        panel?.sync();
        hide(true);
        emptyTitle.textContent = readerSectionTitle(shown.section);
        if (emptyTitle.textContent) note.before(emptyTitle);
        // Blocks the reader can't see yet (an unfilled field) are not in `shown`: count the saved page's own.
        note.textContent = /** @type {any} */ (section).blocks?.length ? NO_WORDS : NO_BLOCKS;
        note.style.color = '';
        return;
      }
      if (!panel) {
        panel = createPanel(doc);
        // The region's heading names it; a second name on the panel would be read twice.
        panel.element.removeAttribute('aria-label');
        rows = [...region.children].filter((node) => node !== heading && node !== note);
      }
      if (panel.element.parentNode !== region) region.append(panel.element);
      const { controls } = panel;
      if (controls && controls.parentNode !== region) note.after(controls);
      if (shown) {
        const request = selection ? { ...selection(), opening } : {};
        try { panel.sync({ ...shown, ...request, fields, readOnly: true }); }
        catch { failed = true; }
      }
      if (failed) panel.sync();
      hide(failed);
    } catch {
      failed = true;
      hide(true);
    }
    note.textContent = failed ? `${FAILED} ${FAILED_NEXT}` : '';
    // Use the same high-contrast text as the inspector error summary.
    note.style.color = failed ? 'var(--ui-foreground)' : '';
  }

  return {
    region,
    heading,
    /** Shows or hides the region, building the panel on first open. Never throws. */
    setOpen(/** @type {boolean} */ open) {
      region.hidden = !open;
      show(open);
    },
    /** A later canvas edit reaches the preview once it is saved and synced again. */
    sync(/** @type {unknown} */ section, /** @type {FieldTitles} */ fields, values = {}) {
      try {
        snapshot = structuredClone({ section, fields, values });
        failed = false;
      } catch {
        snapshot = {};
        failed = true;
      }
      show();
    },
  };
}
