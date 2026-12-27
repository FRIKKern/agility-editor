import { frameStyle } from './tui-frame-style.js';

export const DEFAULT_TUI_COLS = 80;
export const COMPACT_COLS = 48;
export const TUI_WIDTHS = Object.freeze([COMPACT_COLS, DEFAULT_TUI_COLS, 100, 120]);

/** @param {string} hintId */
export const panelMarkup = (hintId) => `
<section data-slot="agility-tui-preview-panel" aria-label="Terminal preview">
  <ui-field data-slot="field" style="--bark-field-width: fit-content">
    <ui-field-label data-slot="field-label">Terminal width</ui-field-label>
    <ui-segmented-control data-slot="segmented-control" aria-label="Terminal width" value="${DEFAULT_TUI_COLS}"
      style="flex-wrap: wrap;">
      <ui-segmented-control-indicator data-slot="segmented-control-indicator"></ui-segmented-control-indicator>
      ${TUI_WIDTHS.map((n) => `<ui-segmented-control-item data-slot="segmented-control-item"
        value="${n}" aria-label="${n} characters">${n}</ui-segmented-control-item>`).join('')}
    </ui-segmented-control>
    <ui-field-description data-slot="field-description">Characters per line. 48 is compact.</ui-field-description>
  </ui-field>
  <p data-slot="agility-tui-focus" aria-live="polite" aria-atomic="true"></p>
  <div data-slot="agility-tui-focus-actions" role="group" aria-label="Preview block navigation"></div>
  <p id="${hintId}"
    data-slot="agility-tui-hint">Up and Down move between blocks. Tab leaves the frame.</p>
  <pre data-slot="agility-tui-frame" role="region" tabindex="-1" aria-label="Rendered terminal preview"
    aria-describedby="${hintId}" style="${frameStyle(DEFAULT_TUI_COLS)}"></pre>
  <p data-slot="agility-tui-audit" role="status" aria-live="polite"></p>
</section>`;
