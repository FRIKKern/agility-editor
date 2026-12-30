import { endForm } from '../canvas/open-form.js';
import { topRoom } from './calm-bar.js';
import { focusDifference, mountDifferenceReturn } from './difference-focus.js';
import { unseenImages } from './image-probe.js';
import { keepRoom } from './keep-room.js';
import { createMailPreviewPanel } from './mail-preview-panel.js';
import { mountPreviewRegion } from './preview-region.js';
import { createSurfaceBar } from './surface-bar.js';
import { mountSurfaceParity } from './surface-parity.js';
import { terminalTrip } from './terminal-trip.js';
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
 * keys change the surface and keep focus in the group; click, Enter or Space enters the frame or Email heading.
 * Web resumes the author's place after Terminal. Call `sync` with each saved section only;
 * it copies it and never throws, so saving is unaffected.
 * @param {Element} nav the container the switch joins
 * @param {Element} dock the container the preview regions join, under the header (preview-dock.js)
 * @param {HTMLElement} editor the canvas Web controls; it gets an ID if it has none
 * @param {HTMLElement | null} [proofNote] where the Web proof shows surface differences
 * @param {Element | null} [inspector] the standalone inspector
 */
export function mountSurfaceSwitch(nav, dock, editor, proofNote, inspector) {
  editor.id ||= 'agility-canvas';
  const previews = {
    email: mountPreviewRegion(dock, MAIL_PREVIEW, 'mail-preview'),
    tui: mountPreviewRegion(dock, {
      ...TUI_PREVIEW,
      selection: () => trip.selection(),
      createPanel: (doc) => createTuiPreviewPanel(doc, {
        onSelectBlock: (id) => trip.move(id),
        // The list of differences under the frame keeps its room, so the page under the reader doesn't jump.
        onWidthChange: (cols) => keepRoom(differences(), () => parity.setTerminalWidth(cols)),
        onPaintArt: (ids) => {
          if (!previews.tui.region.hidden) parity.setTerminalArt(ids);
        },
      }),
    }, 'tui-preview'),
  };
  /** @returns {HTMLElement | null} */
  const differences = () => previews.tui.region.querySelector('[data-slot=agility-surface-differences]');
  /** @type {Surface} */ let surface = 'web';
  /** @type {unknown} */ let section;
  const bar = createSurfaceBar(nav.ownerDocument, {
    presets: false,
    controls: { web: editor.id, email: previews.email.region.id, tui: previews.tui.region.id },
    // An open form is applied first. If it can't be, the author stays with it.
    onSurfaceChange: (next) => endForm(editor) ? choose(next) : syncBar(),
  });
  nav.append(bar.bar);
  const trip = terminalTrip(nav, bar.bar, editor, inspector, previews.tui, choose, focusCanvas);
  const status = bar.bar.querySelector('[data-slot=agility-surface-status]');
  const back = mountDifferenceReturn(inspector ?? bar.bar);
  /** A Proof issue's Show: its block, at the field that fixes it. @param {string} id @param {() => void} onBack
   * @param {string} [fix] @param {number} [fieldIndex] */
  const showProofIssue = (id, onBack, fix, fieldIndex) =>
    showOnCanvas(id, { fix, fieldIndex }, 'Back to Proof', onBack);
  const parity = mountSurfaceParity(bar.bar, previews, (id, origin, difference) => {
    const restore = parity.remember(origin, difference);
    showOnCanvas(id, difference, origin === 'email' ? 'Back to Email' : 'Back to Terminal', () => {
      choose(origin);
      const doc = nav.ownerDocument, active = doc.activeElement;
      const returnFocus = () => {
        if (surface !== origin || doc.activeElement !== active) return;
        const message = restore();
        if (status && message) status.textContent = message;
      };
      if (parity.line.hasAttribute('aria-busy')) void parity.settled().then(returnFocus);
      else returnFocus();
    });
  }, proofNote, showProofIssue);

  /**
   * @param {string} id @param {import('./difference-focus.js').FixTarget} difference
   * @param {string} label @param {() => void} onBack
   */
  function showOnCanvas(id, difference, label, onBack) {
    trip.clear();
    choose('web');
    let shown = false;
    try {
      shown = Boolean(/** @type {{ focusBlock?: (id: string) => unknown }} */ (/** @type {unknown} */ (editor))
        .focusBlock?.(id));
    } catch { /* fall back to the canvas */ }
    // The button that asked is gone with its region; never leave focus on the page body.
    if (!shown) focusCanvas();
    back.show(label, onBack);
    if (shown) {
      const block = editor.ownerDocument.activeElement?.closest(BLOCK);
      if (editor.contains(block)) block.scrollIntoView?.({ block: 'nearest', behavior: 'instant' });
      focusDifference(inspector, difference, (parent) => back.show(label, onBack, parent));
    }
    return () => back.hide(onBack);
  }

  /** The selected block, else the first: where Web puts focus. */
  function focusCanvas() {
    /** @type {HTMLElement | null} */ (editor.querySelector(`${BLOCK}[aria-selected="true"]`)
      ?? editor.querySelector(BLOCK) ?? editor.querySelector('[data-slot=agility-canvas]'))?.focus();
  }

  /**
   * Focuses the Email heading. In a stacked layout, normal focus scrolling brings the heading into view.
   * When the email sits beside the heading, the region moves to the top if the email is out of view.
   * @param {{ region: HTMLElement, heading: HTMLElement }} preview
   */
  function revealEmail({ region, heading }) {
    const view = region.ownerDocument.defaultView;
    const sheet = region.querySelector(SHEET);
    const stage = sheet?.querySelector(STAGE);
    if (!view || !sheet || !stage || stage.closest('[hidden]')) return heading.focus();
    const beside = sheet.getBoundingClientRect().left > heading.getBoundingClientRect().right;
    if (!beside) return heading.focus();
    const from = topRoom(view);
    const shown = () => sheet.getBoundingClientRect().top >= from &&
      stage.getBoundingClientRect().top <= view.innerHeight / 2;
    if (!shown()) view.scrollBy({ top: region.getBoundingClientRect().top - from, behavior: 'instant' });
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
    if (next === 'tui') trip.begin();
    if (next === 'email') trip.clear();
    surface = next;
    if (next !== 'web') back.hide();
    for (const [key, preview] of Object.entries(previews)) preview.setOpen(key === next);
    if (next === 'tui') trip.describe();
    syncBar();
  }

  /** @param {Event} event */
  function enter(event) {
    const item = /** @type {Element} */ (event.target)?.closest?.(ITEM);
    if (!item || item.hasAttribute('disabled') || item.parentElement?.hasAttribute('disabled')) return;
    // The bar requests the surface in a microtask; this one follows it, so it focuses the surface just chosen.
    queueMicrotask(() => {
      if (item.getAttribute('value') !== surface) return;
      if (surface === 'email') return revealEmail(previews.email);
      if (surface === 'tui') return trip.focus();
      trip.back();
    });
  }
  bar.bar.addEventListener('click', enter);
  bar.bar.addEventListener('keydown', (event) => { if (event.key === 'Enter' && !event.repeat) enter(event); });
  bar.bar.addEventListener('keyup', (event) => { if (event.key === ' ') enter(event); });

  /** What the saved page's fields hold. */
  let filled = {};
  return {
    bar: bar.bar,
    previews,
    showProofIssue,
    /** Check page's image load probe: the Proof then counts the saved page's images readers won't see. */
    checkImages: () => parity.checkImages((saved, fields) => unseenImages(nav.ownerDocument.defaultView ?? window,
      saved, fields, undefined, filled)),
    /** Shows a saved section; a later canvas edit reaches the previews only once it is saved and synced again. */
    sync(/** @type {unknown} */ saved, /** @type {FieldTitles} */ fields, values = {}) {
      filled = values;
      try { section = structuredClone(saved); } catch { section = undefined; }
      const at = editor.ownerDocument.activeElement;
      const reading = surface === 'tui' && previews.tui.region.contains(at) && at?.matches('pre');
      for (const preview of Object.values(previews)) preview.sync(saved, fields, values);
      if (surface === 'tui') trip.describe();
      if (reading && at.closest('[hidden]')) previews.tui.heading.focus();
      keepRoom(differences(), () => (parity.sync(saved, fields, values), parity.settled()), true);
      syncBar();
    },
  };
}
