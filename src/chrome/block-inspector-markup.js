import { IMAGE_URL_ERROR, LEVEL_ERROR, REQUIRED } from '../core/block-content.js';
import { isMetric } from '../model/block-words.js';
import { typeName } from '../model/block-type-name.js';
import { ANCHOR_SHAPE_ERROR } from '../model/heading-anchor.js';
import { figureOfWords, isReadOnlyType } from '../model/plain-block.js';
import { IMAGE_TYPES } from './image-file.js';

export { IMAGE_URL_ERROR };

export const IMAGE_HINT = 'Paste the address of an image: a web address starting with https://, '
  + 'or one on this site starting with /.';
export const ANCHOR_HINT = 'Optional. Links can jump here with #name.';
export const LINK_HINT = 'Paste a web address, mailto: or tel: link (a button in Email), # for the top of the page, '
  + '#name for a heading with that link target, or a /path (plain text in Email).';

/** Images share the figure fields, and metrics have their own labels.
 * @param {import('../model/types.js').Block | null} block */
export function inspectorKind(block) {
  if (block?.type === 'image') return 'figure';
  if (figureOfWords(block)) return undefined;
  return isMetric(block) ? 'metric' : block?.type;
}

/** What the inspector says with no block selected: where its fields come from, and how to type on the canvas. */
export const EMPTY_HINT = 'Select a block on the canvas to edit its content here. '
  + 'Double-click or press Enter to edit headings, paragraphs, quotes, image captions and action labels in place.';

const READ_ONLY = ' is read-only here. You can move or delete it. Its content is saved as it is.';
/** The same place while a block with no fields here is selected. Any other hint in that place stays, and nothing is
 * written that is there already.
 * @param {HTMLElement} place @param {import('../model/types.js').Block | null} block */
export function showEmptyHint(place, block) {
  const shown = place.textContent ?? '';
  const hint = isReadOnlyType(block) ? typeName(block.type) + READ_ONLY
    : shown.endsWith(READ_ONLY) ? EMPTY_HINT : shown;
  if (hint !== shown) place.textContent = hint;
}

// In the bottom sheet, Chrome can leave a text box's top and bottom edge unpainted after the page scrolls. Containing
// the box's paint keeps all four edges.
const PAINT = 'style="contain:paint"';

// The URL textarea keeps pasted line breaks available for validation.
export const MARKUP = `
<section data-slot="agility-block-inspector" aria-label="Block content" style="overflow-wrap:anywhere">
  <p data-slot="agility-block-empty">${EMPTY_HINT}</p>
  <div data-block-type="heading" hidden>
    <ui-field data-slot="field">
      <ui-field-label data-slot="field-label">Heading</ui-field-label>
      <ui-input>
        <input data-slot="input" ${PAINT} name="heading" aria-label="Heading" required>
      </ui-input>
      <ui-field-description data-slot="field-description" hidden></ui-field-description>
      <ui-field-error data-slot="field-error" hidden>${REQUIRED.heading}</ui-field-error>
    </ui-field>
    <ui-field data-slot="field">
      <ui-field-label data-slot="field-label">Level</ui-field-label>
      <ui-input>
        <input data-slot="input" ${PAINT} name="level" type="number" min="1" max="6" aria-label="Level" required>
      </ui-input>
      <ui-field-error data-slot="field-error" hidden>${LEVEL_ERROR}</ui-field-error>
    </ui-field>
    <ui-field data-slot="field">
      <ui-field-label data-slot="field-label">Link target</ui-field-label>
      <ui-input>
        <input data-slot="input" ${PAINT} name="anchor" aria-label="Link target" autocomplete="off" spellcheck="false">
      </ui-input>
      <ui-field-description data-slot="field-description">
        ${ANCHOR_HINT}
      </ui-field-description>
      <ui-field-error data-slot="field-error" hidden>${ANCHOR_SHAPE_ERROR}</ui-field-error>
    </ui-field>
  </div>
  <div data-block-type="paragraph" hidden>
    <ui-field data-slot="field">
      <ui-field-label data-slot="field-label">Text</ui-field-label>
      <ui-textarea>
        <textarea data-slot="textarea" name="text" aria-label="Text" required></textarea>
      </ui-textarea>
      <ui-field-description data-slot="field-description" hidden></ui-field-description>
      <ui-field-error data-slot="field-error" hidden>${REQUIRED.text}</ui-field-error>
    </ui-field>
  </div>
  <div data-block-type="figure" hidden>
    <ui-field data-slot="field">
      <ui-field-label data-slot="field-label">Image URL</ui-field-label>
      <ui-input>
        <input data-slot="input" ${PAINT} name="src" aria-label="Image URL">
      </ui-input>
      <ui-field-description data-slot="field-description">${IMAGE_HINT}</ui-field-description>
      <ui-field-error data-slot="field-error" hidden>${IMAGE_URL_ERROR}</ui-field-error>
    </ui-field>
    <ui-input hidden>
      <input data-slot="input" type="file" accept="${IMAGE_TYPES}" aria-label="Image file" tabindex="-1">
    </ui-input>
    <ui-field data-slot="field">
      <ui-field-label data-slot="field-label">Alt text</ui-field-label>
      <ui-input>
        <input data-slot="input" ${PAINT} name="alt" aria-label="Alt text" required>
      </ui-input>
      <ui-field-description data-slot="field-description">Describe what the image shows.</ui-field-description>
      <ui-field-error data-slot="field-error" hidden>${REQUIRED.alt}</ui-field-error>
    </ui-field>
    <ui-field data-slot="field">
      <ui-field-label data-slot="field-label">Caption</ui-field-label>
      <ui-input>
        <input data-slot="input" ${PAINT} name="caption" aria-label="Caption">
      </ui-input>
      <ui-field-description data-slot="field-description">Optional.</ui-field-description>
    </ui-field>
  </div>
  <div data-block-type="action" hidden>
    <ui-field data-slot="field">
      <ui-field-label data-slot="field-label">Link text</ui-field-label>
      <ui-input>
        <input data-slot="input" ${PAINT} name="label" aria-label="Link text" required>
      </ui-input>
      <ui-field-description data-slot="field-description" hidden></ui-field-description>
      <ui-field-error data-slot="field-error" hidden>${REQUIRED.label}</ui-field-error>
    </ui-field>
    <ui-field data-slot="field">
      <ui-field-label data-slot="field-label">Link URL</ui-field-label>
      <ui-textarea>
        <textarea data-slot="textarea" name="href" rows="1" inputmode="url" aria-label="Link URL" required
          style="field-sizing:content;min-block-size:calc(1lh + var(--ui-spacing)*4 + 2px);
            max-block-size:8rem"></textarea>
      </ui-textarea>
      <ui-field-description data-slot="field-description">
        ${LINK_HINT}
      </ui-field-description>
      <ui-field-error data-slot="field-error" hidden>${REQUIRED.href}</ui-field-error>
    </ui-field>
  </div>
  <div data-block-type="callout" hidden>
    <ui-field data-slot="field">
      <ui-field-label data-slot="field-label">Title</ui-field-label>
      <ui-input>
        <input data-slot="input" ${PAINT} name="title" aria-label="Title">
      </ui-input>
      <ui-field-description data-slot="field-description">Optional.</ui-field-description>
    </ui-field>
    <ui-field data-slot="field">
      <ui-field-label data-slot="field-label">Body</ui-field-label>
      <ui-textarea>
        <textarea data-slot="textarea" name="body" aria-label="Body" required></textarea>
      </ui-textarea>
      <ui-field-description data-slot="field-description" hidden></ui-field-description>
      <ui-field-error data-slot="field-error" hidden>${REQUIRED.body}</ui-field-error>
    </ui-field>
  </div>
  <div data-block-type="metric" hidden>
    <ui-field data-slot="field">
      <ui-field-label data-slot="field-label">Figure</ui-field-label>
      <ui-input>
        <input data-slot="input" ${PAINT} name="metricFigure" aria-label="Figure" required>
      </ui-input>
      <ui-field-description data-slot="field-description">The number or short fact, drawn large.</ui-field-description>
      <ui-field-error data-slot="field-error" hidden>${REQUIRED.metricFigure}</ui-field-error>
    </ui-field>
    <ui-field data-slot="field">
      <ui-field-label data-slot="field-label">Label</ui-field-label>
      <ui-textarea>
        <textarea data-slot="textarea" name="metricLabel" aria-label="Label" required></textarea>
      </ui-textarea>
      <ui-field-description data-slot="field-description" hidden></ui-field-description>
      <ui-field-error data-slot="field-error" hidden>${REQUIRED.metricLabel}</ui-field-error>
    </ui-field>
  </div>
  <div data-block-type="quote" hidden>
    <ui-field data-slot="field">
      <ui-field-label data-slot="field-label">Text</ui-field-label>
      <ui-textarea>
        <textarea data-slot="textarea" name="quote" aria-label="Text" required></textarea>
      </ui-textarea>
      <ui-field-description data-slot="field-description" hidden></ui-field-description>
      <ui-field-error data-slot="field-error" hidden>${REQUIRED.quote}</ui-field-error>
    </ui-field>
    <ui-field data-slot="field">
      <ui-field-label data-slot="field-label">Attribution</ui-field-label>
      <ui-input>
        <input data-slot="input" ${PAINT} name="attribution" aria-label="Attribution">
      </ui-input>
      <ui-field-description data-slot="field-description">Optional.</ui-field-description>
    </ui-field>
  </div>
  <p data-slot="agility-block-errors" style="color: var(--ui-foreground)" aria-live="polite"></p>
</section>`;
