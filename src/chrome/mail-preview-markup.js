import { DARK_DESCRIPTION } from './mail-preview-view.js';

const DARK_NOTE = 'Text contrast in dark mode isn’t checked here: it depends on the colors each mail app picks. ' +
  'To check it, send yourself a test email and open it in dark mode.';

// The inbox row: as a mail list draws a message before it is opened, the subject on one line over the preview text.
const SPACE = 'calc(var(--ui-spacing, 0.25rem)';
const ROW = `display: grid; gap: ${SPACE}*0.5); min-width: 0; padding: ${SPACE}*2) ${SPACE}*3);`
  + ` margin-block-end: ${SPACE}*2); border: 1px solid var(--ui-border); border-radius: var(--ui-radius, 0.375rem);`;
// Each h3 here sits under the region's h2 (1rem, as every panel's), so it is drawn smaller than that.
export const H3 = 'font-size: 0.875rem;';
const ONE_LINE = 'overflow: hidden; white-space: nowrap; text-overflow: ellipsis;';
const TWO_LINES = 'overflow: hidden; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2;';

// The preview's box is about a third of the window (preview-dock.js), so the author sees the email itself only if
// little stands above it: what changes how it is drawn, in two rows, each note beside its control. What tells about the
// email comes after it. In two columns (index.html) all but the sheet stands to its left.
const ROOM = `margin-block: 0 ${SPACE}*3);`;
const LINE = 'display: flex; flex-wrap: wrap;';
// Dark mode's field ends at the row's right edge, so its note starts at the left one and takes the whole row.
const NOTE = 'margin: 0; font-size: 0.8125rem; line-height: 1.4;';
const WHOLE_ROW = `${NOTE} width: 100cqi; margin-inline-start: calc(100% - 100cqi);`;
const UNSEEN = 'position: absolute; inline-size: 1px; block-size: 1px; overflow: hidden; clip-path: inset(50%);'
  + ' white-space: nowrap;';

/** The sheet's heading, "Desktop preview (600 px)". The width switch above it shows the first words, so only the
 * number is drawn, and the heading shares its row with the email's buttons on a phone.
 * @param {HTMLElement} heading @param {string} mode @param {number} [width] none: no email */
export function fillSheetHeading(heading, mode, width) {
  const words = width ? [`${mode === 'mobile' ? 'Mobile' : 'Desktop'} preview (`, `${width} px`, ')'] : [];
  heading.replaceChildren(...words.map((text, i) => {
    const part = heading.ownerDocument.createElement('span');
    part.textContent = text;
    if (i !== 1) part.style.cssText = UNSEEN;
    return part;
  }));
}

/** Load images and its note are parts of the heading's row: the note goes last there, under the buttons on a phone.
 * @param {HTMLElement} images @param {boolean} shown */
export function showImages(images, shown) {
  images.hidden = !shown;
  images.style.display = shown ? 'contents' : 'none';
}

/** A button in that row, as tall as a choice in the switches above it, and narrow enough that the heading and both
 * buttons share one row in the narrowest column beside the settings (303 px), so the note is always next.
 * @param {HTMLElement} slot */
export function lowButton(slot) {
  Object.assign(slot.style, { minHeight: '1.75rem', paddingBlock: '0.125rem', paddingInline: '0.5rem' });
}

export const MAIL_PREVIEW_MARKUP = `
<section data-slot="agility-mail-preview-panel" aria-label="Email preview">
  <div data-slot="agility-mail-settings"
    style="${LINE} gap: ${SPACE}*2) ${SPACE}*3); align-items: start;
    container-type: inline-size; max-width: 28rem; margin-block: 0 ${SPACE}*2);">
    <ui-field data-slot="field" style="flex: 0 1 auto; width: auto;">
      <ui-field-label data-slot="field-label">Email width</ui-field-label>
      <ui-segmented-control data-slot="segmented-control" aria-label="Email width" value="desktop"
        style="flex-wrap: wrap;">
        <ui-segmented-control-indicator data-slot="segmented-control-indicator"></ui-segmented-control-indicator>
        <ui-segmented-control-item data-slot="segmented-control-item"
          value="desktop">Desktop</ui-segmented-control-item>
        <ui-segmented-control-item data-slot="segmented-control-item" value="mobile">Mobile</ui-segmented-control-item>
      </ui-segmented-control>
    </ui-field>
    <ui-field data-slot="field" title="Show the email dark and check dark-mode client support and color contrast"
      style="flex: 1 1 7.25rem; width: auto; min-width: 0;">
      <ui-field-label data-slot="field-label">Dark-mode checks</ui-field-label>
      <ui-segmented-control data-slot="segmented-control" aria-label="Dark-mode checks" value="off"
        style="width: min(100%, var(--bark-field-width, 16rem));">
        <ui-segmented-control-indicator data-slot="segmented-control-indicator"></ui-segmented-control-indicator>
        <ui-segmented-control-item data-slot="segmented-control-item" value="off">Off</ui-segmented-control-item>
        <ui-segmented-control-item data-slot="segmented-control-item" value="on">On</ui-segmented-control-item>
      </ui-segmented-control>
      <p data-slot="agility-mail-dark-description" hidden style="${WHOLE_ROW}">${DARK_DESCRIPTION}</p>
    </ui-field>
  </div>
  <div data-slot="agility-mail-sheet" hidden>
    <div style="${LINE} gap: ${SPACE}*1) ${SPACE}*2); align-items: center; margin-block-end: ${SPACE}*1.5);">
      <h3 style="${H3} margin: 0;"></h3>
      <div data-slot="agility-mail-images" hidden>
        <p style="${NOTE} order: 1;"></p>
      </div>
    </div>
    <div data-slot="agility-mail-content" role="region" aria-label="Email content preview"></div>
    <div data-slot="agility-mail-source" hidden style="position: relative; ${ROOM}">
      <pre hidden style="white-space: pre-wrap; overflow-wrap: anywhere;"></pre>
    </div>
  </div>
  <p role="status" aria-live="polite" style="${ROOM}"></p>
  <div data-slot="agility-mail-inbox" style="margin: 0;">
    <div data-slot="agility-mail-snippet" role="group" aria-label="Inbox preview" style="${ROW}">
      <p data-slot="agility-mail-subject" style="margin: 0; font-weight: 600; ${ONE_LINE}"></p>
      <p data-slot="agility-mail-preheader" style="margin: 0; color: var(--ui-foreground); ${TWO_LINES}"></p>
    </div>
    <p data-slot="agility-mail-inbox-note"
      style="${ROOM} color: var(--ui-foreground); font-size: 0.875em;"></p>
  </div>
  <div data-slot="agility-mail-controls"></div>
  <section aria-label="Email checks" hidden>
    <h3 style="${H3}">Client support</h3>
    <ul data-slot="agility-mail-clients"></ul>
    <p data-slot="agility-mail-budget"></p>
    <p data-slot="agility-mail-dark-note" hidden>${DARK_NOTE}</p>
    <ul data-slot="agility-mail-findings" aria-label="Email checks to review"></ul>
  </section>
</section>`;
