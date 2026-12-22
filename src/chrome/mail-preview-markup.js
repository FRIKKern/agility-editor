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
// little stands above it. First what changes how it is drawn, on one row where there is room, then the email, then what
// tells about it. Read and tabbed in that order; in two columns (index.html) all but the email stands beside it.
const ROOM = `margin-block: 0 ${SPACE}*3);`;
const LINE = `display: flex; flex-wrap: wrap; gap: ${SPACE}*2) ${SPACE}*3);`;

export const MAIL_PREVIEW_MARKUP = `
<section data-slot="agility-mail-preview-panel" aria-label="Email preview">
  <div data-slot="agility-mail-settings" style="${LINE} align-items: end; margin-block-end: ${SPACE}*2);">
    <ui-segmented-control data-slot="segmented-control" aria-label="Email width" value="desktop"
      style="flex-wrap: wrap;">
      <ui-segmented-control-indicator data-slot="segmented-control-indicator"></ui-segmented-control-indicator>
      <ui-segmented-control-item data-slot="segmented-control-item" value="desktop">Desktop</ui-segmented-control-item>
      <ui-segmented-control-item data-slot="segmented-control-item" value="mobile">Mobile</ui-segmented-control-item>
    </ui-segmented-control>
    <ui-field data-slot="field" title="Show the email dark and check dark-mode client support and color contrast"
      style="flex: 1 1 7.25rem; width: auto; max-width: var(--bark-field-width, 16rem);">
      <ui-field-label data-slot="field-label">Dark-mode checks</ui-field-label>
      <ui-segmented-control data-slot="segmented-control" aria-label="Dark-mode checks" value="off"
        style="width: 100%;">
        <ui-segmented-control-indicator data-slot="segmented-control-indicator"></ui-segmented-control-indicator>
        <ui-segmented-control-item data-slot="segmented-control-item" value="off">Off</ui-segmented-control-item>
        <ui-segmented-control-item data-slot="segmented-control-item" value="on">On</ui-segmented-control-item>
      </ui-segmented-control>
    </ui-field>
  </div>
  <div data-slot="agility-mail-sheet" hidden>
    <div style="${LINE} align-items: center; margin-block-end: ${SPACE}*2);">
      <h3 style="${H3} flex: 1 1 8rem; margin: 0; text-wrap: balance;"></h3>
    </div>
    <div data-slot="agility-mail-content" role="region" aria-label="Email content preview"></div>
    <div data-slot="agility-mail-source" hidden style="position: relative; ${ROOM}">
      <pre hidden style="white-space: pre-wrap; overflow-wrap: anywhere;"></pre>
    </div>
  </div>
  <p data-slot="agility-mail-dark-description" hidden style="${ROOM}"></p>
  <p role="status" aria-live="polite" style="${ROOM}"></p>
  <div data-slot="agility-mail-images" hidden style="${LINE} align-items: center; ${ROOM}">
    <p style="flex: 1 1 16rem; margin: 0;"></p>
  </div>
  <div data-slot="agility-mail-inbox" style="${ROOM}">
    <div data-slot="agility-mail-snippet" role="group" aria-label="Inbox preview" style="${ROW}">
      <p data-slot="agility-mail-subject" style="margin: 0; font-weight: 600; ${ONE_LINE}"></p>
      <p data-slot="agility-mail-preheader" style="margin: 0; color: var(--ui-foreground); ${TWO_LINES}"></p>
    </div>
    <p data-slot="agility-mail-inbox-note" style="margin: 0; color: var(--ui-foreground); font-size: 0.875em;"></p>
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
