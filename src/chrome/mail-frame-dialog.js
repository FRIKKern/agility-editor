import { BUTTON_WRAP } from './button.js';
import { lowButton } from './mail-preview-markup.js';

const MARKUP = `
<ui-dialog data-slot="dialog" hidden>
  <ui-dialog-trigger>
    <ui-button aria-label="Open at 100%">
      <button type="button" data-slot="button" aria-haspopup="dialog" style="${BUTTON_WRAP}">Open at 100%</button>
    </ui-button>
  </ui-dialog-trigger>
  <ui-dialog-backdrop data-slot="dialog-backdrop" hidden></ui-dialog-backdrop>
  <ui-dialog-content data-slot="dialog-content" style="width: max-content; max-width: calc(100% - 2rem);" hidden>
    <div style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between;
      gap: calc(var(--ui-spacing, 0.25rem)*2);">
      <ui-dialog-title data-slot="dialog-title">Email preview at 100%</ui-dialog-title>
      <ui-dialog-close>
        <ui-button aria-label="Close email preview">
          <button type="button" data-slot="button">Close</button>
        </ui-button>
      </ui-dialog-close>
    </div>
    <ui-dialog-description data-slot="dialog-description"
      style="margin-block: var(--ui-spacing); color: var(--ui-foreground)">
      Press Esc to close.
    </ui-dialog-description>
    <div data-slot="agility-mail-full-size" role="region" aria-label="Full-size email content" tabindex="0"
      style="overflow: auto; max-height: 65dvh; border: 1px solid var(--ui-input);"></div>
  </ui-dialog-content>
</ui-dialog>`;

/** @typedef {HTMLElement & { open?: boolean }} Dialog */

/** @param {HTMLIFrameElement} source @param {DOMParser} parser @param {() => void} focusPreview */
export function createMailFrameDialog(source, parser, focusPreview) {
  const doc = source.ownerDocument;
  const parsed = parser.parseFromString(MARKUP, 'text/html');
  const element = /** @type {Dialog} */ (doc.importNode(parsed.body.firstElementChild, true));
  const wrap = /** @type {HTMLElement} */ (element.querySelector('ui-dialog-trigger'));
  const trigger = element.querySelector('button');
  lowButton(trigger);
  const close = /** @type {HTMLButtonElement} */ (element.querySelector('ui-dialog-close button'));
  const content = /** @type {HTMLElement} */ (element.querySelector('ui-dialog-content'));
  const scroll = /** @type {HTMLElement} */ (element.querySelector('[data-slot=agility-mail-full-size]'));
  /** @type {HTMLIFrameElement | undefined} */ let frame;
  let wasOpen = false;

  function sync() {
    const srcdoc = source.getAttribute('srcdoc');
    trigger.disabled = !srcdoc;
    element.hidden = !srcdoc;
    // An email the page already draws at 100 % has no bigger view to open: the trigger shows only while it is scaled.
    wrap.hidden = !source.style.transform;
    if (!srcdoc && element.open) element.open = false;
    // Closed: bring the trigger focus returns to into view, or focus the preview when the trigger is gone.
    if (wasOpen && !element.open) {
      if (!srcdoc || wrap.hidden) focusPreview();
      else trigger.scrollIntoView({ block: 'nearest' });
    }
    wasOpen = Boolean(element.open);
    if (!element.open || !srcdoc) {
      frame?.remove();
      frame = undefined;
      return;
    }
    if (!frame) {
      // Copy the sandbox, referrer policy and document from the inline preview before mounting.
      frame = /** @type {HTMLIFrameElement} */ (source.cloneNode());
      frame.style.cssText = 'display: block; border: 0;';
      frame.tabIndex = -1;
      frame.addEventListener('focus', hold);
      scroll.append(frame);
    }
    // As wide and as tall as the inline frame: the email's own height, which needs no scaling here.
    frame.style.width = source.style.width;
    frame.style.height = source.style.height;
    frame.title = source.title;
    if (frame.srcdoc !== srcdoc) frame.srcdoc = srcdoc;
  }

  // The sandboxed email passes no keys on, so Esc there could not close the dialog. Focus never stays in it: a click
  // in the email hands focus to the region, which scrolls it, and Tab goes between Close and the region.
  function hold() {
    if (frame && doc.activeElement === frame) scroll.focus({ preventScroll: true });
  }
  doc.defaultView?.addEventListener('blur', () => setTimeout(hold));
  content.addEventListener('keydown', (event) => {
    const next = event.target === scroll ? close : event.target === close && scroll;
    if (!next || event.key !== 'Tab' || event.defaultPrevented) return;
    event.preventDefault();
    next.focus();
  }, { capture: true });
  new (doc.defaultView?.MutationObserver ?? MutationObserver)(sync).observe(source, { attributeFilter: ['style'] });
  element.addEventListener('openchange', () => queueMicrotask(sync));
  return { element, sync };
}
