import { FRAME_HEIGHT } from './mail-frame.js';

const MARKUP = `
<ui-dialog data-slot="dialog" hidden>
  <ui-dialog-trigger>
    <ui-button aria-label="Open at 100 %">
      <button type="button" data-slot="button" aria-haspopup="dialog"
        style="margin-block-end: calc(var(--ui-spacing, 0.25rem)*3);">Open at 100 %</button>
    </ui-button>
  </ui-dialog-trigger>
  <ui-dialog-backdrop data-slot="dialog-backdrop" hidden></ui-dialog-backdrop>
  <ui-dialog-content data-slot="dialog-content" style="width: max-content; max-width: calc(100% - 2rem);" hidden>
    <div style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between;
      gap: calc(var(--ui-spacing, 0.25rem)*2);">
      <ui-dialog-title data-slot="dialog-title">Email preview at 100 %</ui-dialog-title>
      <ui-dialog-close>
        <ui-button aria-label="Close email preview">
          <button type="button" data-slot="button">Close</button>
        </ui-button>
      </ui-dialog-close>
    </div>
    <ui-dialog-description data-slot="dialog-description" style="margin-block: var(--ui-spacing, 0.25rem);">
      Press Esc to close, or Tab out of the email to reach Close.
    </ui-dialog-description>
    <div data-slot="agility-mail-full-size" role="region" aria-label="Full-size email content" tabindex="0"
      style="overflow: auto; outline: 1px solid var(--ui-border);"></div>
    <span data-mail-frame-exit tabindex="0" aria-hidden="true"
      style="position: absolute; width: 1px; height: 1px; opacity: 0; pointer-events: none;"></span>
  </ui-dialog-content>
</ui-dialog>`;

/** @typedef {HTMLElement & { open?: boolean }} Dialog */

/** @param {HTMLIFrameElement} source @param {DOMParser} parser @param {() => void} focusPreview */
export function createMailFrameDialog(source, parser, focusPreview) {
  const doc = source.ownerDocument;
  const parsed = parser.parseFromString(MARKUP, 'text/html');
  const element = /** @type {Dialog} */ (doc.importNode(parsed.body.firstElementChild, true));
  const trigger = element.querySelector('button');
  const close = /** @type {HTMLButtonElement} */ (element.querySelector('ui-dialog-close button'));
  const content = /** @type {HTMLElement} */ (element.querySelector('ui-dialog-content'));
  const exit = element.querySelector('[data-mail-frame-exit]');
  const scroll = /** @type {HTMLElement} */ (element.querySelector('[data-slot=agility-mail-full-size]'));
  /** @type {HTMLIFrameElement | undefined} */ let frame;

  function sync() {
    const srcdoc = source.getAttribute('srcdoc');
    trigger.disabled = !srcdoc;
    element.hidden = !srcdoc;
    if (!srcdoc && element.open) {
      element.open = false;
      focusPreview();
    }
    if (!element.open || !srcdoc) {
      frame?.remove();
      frame = undefined;
      return;
    }
    if (!frame) {
      // Copy the sandbox, referrer policy and document from the inline preview before mounting.
      frame = /** @type {HTMLIFrameElement} */ (source.cloneNode());
      frame.style.cssText = `display: block; border: 0; height: min(${FRAME_HEIGHT}px, 65dvh);`;
      scroll.append(frame);
    }
    frame.style.width = source.style.width;
    frame.title = source.title;
    if (frame.srcdoc !== srcdoc) frame.srcdoc = srcdoc;
  }

  // Keep a forward Tab stop after the iframe even while BarkUI is rebuilding its iframe guards.
  exit.addEventListener('focus', () => close.focus({ preventScroll: true }));
  // Chrome can skip an email with no links. Enter explicitly from either end of the dialog's tab order.
  content.addEventListener('keydown', (event) => {
    const entry = event.shiftKey ? close : scroll;
    if (event.target !== entry || event.key !== 'Tab' || event.defaultPrevented || !frame) return;
    event.preventDefault();
    frame.focus({ preventScroll: true });
  }, { capture: true });
  element.addEventListener('openchange', () => queueMicrotask(sync));
  return { element, sync };
}
