import { readerState } from '../model/bound-display.js';
import { EMPTY_READER_COPY, emptyReaderBlock, readerSectionTitle } from '../model/reader-words.js';

/** @typedef {import('../model/binding.js').DocSchema} DocSchema */
/** @typedef {import('../model/bound-display.js').FieldTitles} FieldTitles */
/** @typedef {{ doc: {}, schema: DocSchema }} PreviewContext */
/** @typedef {import('../model/bound-display.js').ReaderGap} ReaderGap */
/** @typedef {{ section: unknown, context: PreviewContext, fields?: FieldTitles, readOnly: boolean,
 * gaps?: ReaderGap[] }} PreviewState */
/**
 * @typedef {{ element: HTMLElement, controls?: HTMLElement, sync: (state?: PreviewState) => void }} PreviewPanel
 * `controls`, if any, go first, under the heading and above anything that updates on its own, so they never move.
 */
/**
 * @typedef {{ label: string, failed: string, createPanel: (doc: Document) => PreviewPanel }} PreviewKind
 * `label` names the region and `failed` is the note shown when the preview cannot be built.
 */

/**
 * A read-only preview of a saved section, in a region named by its heading. The panel is built on first open, has no
 * export or block-selection hooks, and shows only what `sync` hands it, as a reader sees it (`readerState`): the
 * page keeps no field values, so a bound block with no fallback and an image with no source are left out and listed
 * in `gaps`, with a schema naming the bound fields, so a preview that checks bindings reads them instead of refusing
 * the page. A preview that cannot be built says so in the region and never throws into the caller, so saving is
 * unaffected.
 * @param {Element} dock the container the region joins
 * @param {PreviewKind} kind
 * @param {string} regionId a unique ID when several previews share a document
 */
export function mountPreviewRegion(dock, { label, failed: FAILED, createPanel }, regionId) {
  const doc = dock.ownerDocument;
  const region = doc.createElement('section');
  region.className = 'panel';
  region.id = regionId;
  region.hidden = true;
  const heading = doc.createElement('h2');
  heading.id = `${regionId}-heading`;
  heading.tabIndex = -1;
  heading.textContent = label;
  region.setAttribute('aria-labelledby', heading.id);
  const note = doc.createElement('p');
  note.setAttribute('role', 'status');
  const emptyTitle = doc.createElement('h3');
  region.append(heading, note);
  dock.append(region);

  /** @type {PreviewPanel | undefined} */ let panel;
  /** @type {{ section?: unknown, fields?: FieldTitles }} */ let snapshot = {};
  let failed = false;

  /** @param {boolean} hidden */
  function hide(hidden) {
    for (const node of [panel?.element, panel?.controls]) if (node) node.hidden = hidden;
  }

  function show() {
    if (region.hidden) return;
    emptyTitle.remove();
    try {
      const { section, fields } = snapshot;
      const shown = failed ? undefined : readerState(/** @type {any} */ (section), fields);
      if (shown?.section?.type === 'section' && Array.isArray(shown.section.blocks)
        && shown.section.blocks.every(emptyReaderBlock)) {
        panel?.sync();
        hide(true);
        emptyTitle.textContent = readerSectionTitle(shown.section);
        if (emptyTitle.textContent) note.before(emptyTitle);
        note.textContent = EMPTY_READER_COPY;
        return;
      }
      if (!panel) {
        panel = createPanel(doc);
        // The region's heading names it; a second name on the panel would be read twice.
        panel.element.removeAttribute('aria-label');
      }
      if (panel.element.parentNode !== region) region.append(panel.element);
      const { controls } = panel;
      if (controls && controls.parentNode !== region) note.after(controls);
      if (shown) {
        try { panel.sync({ ...shown, fields, readOnly: true }); }
        catch { failed = true; }
      }
      if (failed) panel.sync();
      hide(failed);
    } catch {
      failed = true;
      hide(true);
    }
    note.textContent = failed ? FAILED : '';
  }

  return {
    region,
    heading,
    /** Shows or hides the region, building the panel on first open. Never throws. */
    setOpen(/** @type {boolean} */ open) {
      region.hidden = !open;
      show();
    },
    /** A later canvas edit reaches the preview once it is saved and synced again. */
    sync(/** @type {unknown} */ section, /** @type {FieldTitles} */ fields) {
      try {
        snapshot = structuredClone({ section, fields });
        failed = false;
      } catch {
        snapshot = {};
        failed = true;
      }
      show();
    },
  };
}
