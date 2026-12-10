import { createMailPreviewPanel } from './mail-preview-panel.js';
import { mountPreviewRegion } from './preview-region.js';
import { createSurfaceBar } from './surface-bar.js';
import { mountSurfaceParity } from './surface-parity.js';
import { createTuiPreviewPanel } from './tui-preview-panel.js';

/** @typedef {import('../core/surface-switcher.js').Surface} Surface */
/** @typedef {import('../model/bound-display.js').FieldTitles} FieldTitles */

const BLOCK = '[data-slot="agility-block"]';
const ITEM = 'ui-segmented-control-item';
const SHEET = '[data-slot=agility-mail-sheet]';
const STAGE = '[data-slot=agility-mail-stage]';

/** @type {import('./preview-region.js').PreviewKind} */
export const MAIL_PREVIEW = {
  label: 'Email preview',
  failed: 'Could not build the email preview for the saved page.',
  createPanel: (doc) => createMailPreviewPanel(doc, { listDifferences: false }),
};

/** @type {import('./preview-region.js').PreviewKind} */
export const TUI_PREVIEW = {
  label: 'Terminal preview',
  failed: 'Could not build the terminal preview for the saved page.',
  createPanel: (doc) => createTuiPreviewPanel(doc),
};

/**
 * The standalone editor's surface switch: one radio group in the page nav. Web is the authoring canvas and the
 * default. Email and Terminal each show a read-only preview region of the last saved draft; Web hides them. The arrow
 * keys change the surface and keep focus in the group; a click, Enter or Space moves focus to the chosen region's
 * heading, or for Web to the canvas (the selected block, else the first). Call `sync` with each saved section only;
 * it copies it and never throws, so saving is unaffected.
 * @param {Element} nav the container the switch joins
 * @param {Element} details the container the preview regions join
 * @param {HTMLElement} editor the canvas Web controls; it gets an ID if it has none
 * @param {HTMLElement | null} [proofNote] where the Web proof shows surface differences
 */
export function mountSurfaceSwitch(nav, details, editor, proofNote) {
  editor.id ||= 'agility-canvas';
  const previews = {
    email: mountPreviewRegion(details, MAIL_PREVIEW, 'mail-preview'),
    tui: mountPreviewRegion(details, {
      ...TUI_PREVIEW,
      createPanel: (doc) => createTuiPreviewPanel(doc, {
        onWidthChange: (cols) => parity.setTerminalWidth(cols),
        onPaintArt: (ids) => {
          if (!previews.tui.region.hidden) parity.setTerminalArt(ids);
        },
      }),
    }, 'tui-preview'),
  };
  /** @type {Surface} */ let surface = 'web';
  /** @type {unknown} */ let section;
  const bar = createSurfaceBar(nav.ownerDocument, {
    presets: false,
    controls: { web: editor.id, email: previews.email.region.id, tui: previews.tui.region.id },
    onSurfaceChange: choose,
  });
  nav.append(bar.bar);
  const parity = mountSurfaceParity(bar.bar, previews, (id) => {
    choose('web');
    let shown = false;
    try {
      shown = Boolean(/** @type {{ focusBlock?: (id: string) => unknown }} */ (/** @type {unknown} */ (editor))
        .focusBlock?.(id));
    } catch { /* fall back to the canvas */ }
    // The button that asked is gone with its region; never leave focus on the page body.
    if (!shown) focusCanvas();
  }, proofNote);

  /** The selected block, else the first: where Web puts focus. */
  function focusCanvas() {
    /** @type {HTMLElement | null} */ (editor.querySelector(`${BLOCK}[aria-selected="true"]`)
      ?? editor.querySelector(BLOCK))?.focus();
  }

  /**
   * Focuses the Email heading and shows the drawn email, not the space before it: when the email's top is not in the
   * upper half of the window, the region moves to the top, or, where its text and controls stack above the email,
   * the email itself does. An email that is in view already stays put.
   * @param {{ region: HTMLElement, heading: HTMLElement }} preview
   */
  function revealEmail({ region, heading }) {
    const view = region.ownerDocument.defaultView;
    const sheet = region.querySelector(SHEET);
    const stage = sheet?.querySelector(STAGE);
    if (!view || !sheet || !stage || stage.closest('[hidden]')) return heading.focus();
    const shown = () => sheet.getBoundingClientRect().top >= 0 &&
      stage.getBoundingClientRect().top <= view.innerHeight / 2;
    for (const target of [region, sheet]) {
      if (shown()) break;
      view.scrollBy({ top: target.getBoundingClientRect().top, behavior: 'instant' });
    }
    heading.focus({ preventScroll: true });
  }

  function syncBar() {
    // The status line is a courtesy: a saved tree it cannot read falls back to a status without it.
    for (const state of [{ surface, section }, { surface }]) {
      try { return bar.sync(state); } catch { /* try the next state */ }
    }
  }

  /** @param {Surface} next */
  function choose(next) {
    surface = next;
    for (const [key, preview] of Object.entries(previews)) preview.setOpen(key === next);
    syncBar();
  }

  /** @param {Event} event */
  function enter(event) {
    const item = event.target instanceof Element ? event.target.closest(ITEM) : null;
    if (!item || item.hasAttribute('disabled') || item.parentElement?.hasAttribute('disabled')) return;
    // The bar requests the surface in a microtask; this one follows it, so it focuses the surface just chosen.
    queueMicrotask(() => {
      if (surface === 'email') return revealEmail(previews.email);
      if (surface !== 'web') return previews[surface].heading.focus();
      focusCanvas();
    });
  }
  bar.bar.addEventListener('click', enter);
  bar.bar.addEventListener('keydown', (event) => { if (event.key === 'Enter' && !event.repeat) enter(event); });
  bar.bar.addEventListener('keyup', (event) => { if (event.key === ' ') enter(event); });

  return {
    bar: bar.bar,
    previews,
    /** Shows a saved section; a later canvas edit reaches the previews only once it is saved and synced again. */
    sync(/** @type {unknown} */ saved, /** @type {FieldTitles} */ fields) {
      try { section = structuredClone(saved); } catch { section = undefined; }
      for (const preview of Object.values(previews)) preview.sync(saved, fields);
      parity.sync(saved, fields);
      syncBar();
    },
  };
}
