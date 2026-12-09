import { createChromeButton } from './button.js';
import { createTuiPreviewPanel } from './tui-preview-panel.js';

const LABEL = 'Terminal preview';
const FAILED = 'Could not build the terminal preview for the saved page.';
/** @type {WeakMap<Document, ReturnType<typeof mountTuiPreview>>} */ const pages = new WeakMap();

/**
 * An optional, read-only Terminal preview of a saved section. Web stays the authoring surface: the panel is built on
 * first open, has no block-selection hook, and shows only what `sync` hands it. A preview that cannot be built says
 * so in the region and never throws into the caller, so saving is unaffected.
 * @param {Element} control the page control the toggle follows
 * @param {Element} dock the container the preview region joins
 * @param {string} [regionId] a unique ID when several previews share a document
 */
export function mountTuiPreview(control, dock, regionId = 'tui-preview') {
  const doc = control.ownerDocument;
  const region = doc.createElement('section');
  region.className = 'panel';
  region.id = regionId;
  region.hidden = true;
  const heading = doc.createElement('h2');
  heading.id = `${regionId}-heading`;
  heading.tabIndex = -1;
  heading.textContent = LABEL;
  region.setAttribute('aria-labelledby', heading.id);
  const note = doc.createElement('p');
  note.setAttribute('role', 'status');
  region.append(heading, note);

  /** @type {ReturnType<typeof createTuiPreviewPanel> | undefined} */ let panel;
  /** @type {any} */ let section;
  let failed = false;

  function show() {
    if (region.hidden) return;
    try {
      if (!panel) {
        panel = createTuiPreviewPanel(doc);
        // The region's heading names it; a second "Terminal preview" name would be read twice.
        panel.element.removeAttribute('aria-label');
      }
      if (panel.element.parentNode !== region) region.append(panel.element);
      if (!failed) {
        try { panel.sync({ section, readOnly: true }); } catch { failed = true; }
      }
      if (failed) panel.sync();
      panel.element.hidden = failed;
    } catch {
      failed = true;
      if (panel) panel.element.hidden = true;
    }
    note.textContent = failed ? FAILED : '';
  }

  const toggle = createChromeButton(doc, LABEL, () => {
    region.hidden = !region.hidden;
    toggle.slot.setAttribute('aria-expanded', String(!region.hidden));
    show();
    if (!region.hidden) heading.focus();
  });
  toggle.slot.title = 'Show or hide a read-only terminal preview of the saved page';
  toggle.slot.setAttribute('aria-controls', region.id);
  toggle.slot.setAttribute('aria-expanded', 'false');
  toggle.setDisabled(false);
  control.after(toggle.host);
  dock.append(region);

  return {
    toggle,
    region,
    /** Takes a copy, so a later canvas edit reaches the preview only once it is saved and synced again. */
    sync(/** @type {unknown} */ saved) {
      try {
        section = saved === undefined ? undefined : structuredClone(saved);
        failed = false;
      } catch {
        section = undefined;
        failed = true;
      }
      show();
    },
  };
}

/**
 * The editor page's preview: its toggle follows the Reset control and its region joins the details row. Call it with
 * each section the draft store accepts (load, saved edit, reset). A page without those two places gets no preview.
 * @param {unknown} section
 */
export function showTuiPreview(section, doc = document) {
  let mount = pages.get(doc);
  if (!mount) {
    const control = doc.getElementById('reset');
    const dock = doc.querySelector('.details');
    if (!control || !dock) return;
    mount = mountTuiPreview(control, dock);
    pages.set(doc, mount);
  }
  mount.sync(section);
}
