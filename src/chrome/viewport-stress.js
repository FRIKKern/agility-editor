// The Canvas text control's words and markup, and which values are its cases.

/** @typedef {ReturnType<typeof import('../core/copy-stress.js').synthesizeCopyStressVariants>[number]['name']} Case */
/** @typedef {'off' | Case} StressMode */

/** @type {Record<StressMode, string>} */
export const STRESS_LABELS = {
  off: 'Your own text',
  'text+40%': 'Text 40% longer',
  'heading-3x': 'Headings 3× longer',
  rtl: 'Right-to-left text',
  'unbroken-tokens': 'Long unbroken words',
  missing: 'Missing values',
  empty: 'Empty values',
};

export const STRESS_MARKUP = `
<ui-field data-slot="field">
  <ui-field-label data-slot="field-label">Canvas text</ui-field-label>
  <ui-select data-slot="select" aria-label="Canvas text">
    <ui-select-trigger>
      <button type="button" data-slot="select-trigger">
        <ui-select-value></ui-select-value>
      </button>
    </ui-select-trigger>
  </ui-select>
</ui-field>`;

/** @param {unknown} value @returns {value is StressMode} */
export function isStressMode(value) {
  return typeof value === 'string' && Object.hasOwn(STRESS_LABELS, value);
}
