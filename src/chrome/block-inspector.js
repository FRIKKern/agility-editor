import {
  BODY, LEVEL_ERROR, REQUIRED, fieldIssue, fieldSource, patchSet, patchValue, slotKey,
} from '../core/block-content.js';
import { isRichBody, isRichParagraph } from '../model/block-words.js';
import { boundField, boundSlots, displayBlock } from '../model/bound-display.js';
import { createChromeButton } from './button.js';
import { fieldPathText } from './field-path-text.js';

const BOUND_NOTE_START = 'Bound to the field ';
const BOUND_NOTE_END = '. Unbind it to edit these words here.';

// The URL textarea keeps pasted line breaks available for validation.
const MARKUP = `
<section data-slot="agility-block-inspector" aria-label="Block content" style="overflow-wrap:anywhere">
  <p data-slot="agility-block-empty">Select a block on the canvas to edit its content.</p>
  <div data-block-type="heading" hidden>
    <ui-field data-slot="field">
      <ui-field-label data-slot="field-label">Heading</ui-field-label>
      <ui-input>
        <input data-slot="input" name="heading" aria-label="Heading" required>
      </ui-input>
      <ui-field-description data-slot="field-description" hidden></ui-field-description>
      <ui-field-error data-slot="field-error" hidden>${REQUIRED.heading}</ui-field-error>
    </ui-field>
    <ui-field data-slot="field">
      <ui-field-label data-slot="field-label">Level</ui-field-label>
      <ui-input>
        <input data-slot="input" name="level" type="number" min="1" max="6" aria-label="Level" required>
      </ui-input>
      <ui-field-error data-slot="field-error" hidden>${LEVEL_ERROR}</ui-field-error>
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
      <ui-field-label data-slot="field-label">Alt text</ui-field-label>
      <ui-input>
        <input data-slot="input" name="alt" aria-label="Alt text" required>
      </ui-input>
      <ui-field-description data-slot="field-description">Describe what the image shows.</ui-field-description>
      <ui-field-error data-slot="field-error" hidden>${REQUIRED.alt}</ui-field-error>
    </ui-field>
    <ui-field data-slot="field">
      <ui-field-label data-slot="field-label">Caption</ui-field-label>
      <ui-input>
        <input data-slot="input" name="caption" aria-label="Caption">
      </ui-input>
      <ui-field-description data-slot="field-description">Optional.</ui-field-description>
    </ui-field>
  </div>
  <div data-block-type="action" hidden>
    <ui-field data-slot="field">
      <ui-field-label data-slot="field-label">Link text</ui-field-label>
      <ui-input>
        <input data-slot="input" name="label" aria-label="Link text" required>
      </ui-input>
      <ui-field-description data-slot="field-description" hidden></ui-field-description>
      <ui-field-error data-slot="field-error" hidden>${REQUIRED.label}</ui-field-error>
    </ui-field>
    <ui-field data-slot="field">
      <ui-field-label data-slot="field-label">Link URL</ui-field-label>
      <ui-textarea>
        <textarea data-slot="textarea" name="href" rows="1" inputmode="url" aria-label="Link URL" required></textarea>
      </ui-textarea>
      <ui-field-description data-slot="field-description">Use #, /, http://, or https://.</ui-field-description>
      <ui-field-error data-slot="field-error" hidden>${REQUIRED.href}</ui-field-error>
    </ui-field>
  </div>
  <div data-block-type="callout" hidden>
    <ui-field data-slot="field">
      <ui-field-label data-slot="field-label">Title</ui-field-label>
      <ui-input>
        <input data-slot="input" name="title" aria-label="Title">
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
        <input data-slot="input" name="attribution" aria-label="Attribution">
      </ui-input>
      <ui-field-description data-slot="field-description">Optional.</ui-field-description>
    </ui-field>
  </div>
  <p data-slot="agility-block-errors" aria-live="polite"></p>
</section>`;

/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {{ op: 'patch-block', id: string, set: Record<string, unknown> }} Patch */

/**
 * `onShowBinding` moves focus to the binding panel's control for the bound field; without it, no button shows.
 * @param {Document} doc @param {{ onPatch: (patch: Patch) => void, onShowBinding?: () => void }} options
 */
export function createBlockInspector(doc, { onPatch, onShowBinding }) {
  const parsed = new DOMParser().parseFromString(MARKUP, 'text/html');
  const panel = /** @type {HTMLElement} */ (doc.importNode(parsed.body.firstElementChild, true));
  const empty = /** @type {HTMLElement} */ (panel.querySelector('[data-slot="agility-block-empty"]'));
  const summary = /** @type {HTMLElement} */ (panel.querySelector('[data-slot="agility-block-errors"]'));
  const groups = [...panel.querySelectorAll('div[data-block-type]')].map((node) => ({
    node: /** @type {HTMLDivElement} */ (node),
    type: node.getAttribute('data-block-type'),
    fields: [...node.querySelectorAll('ui-field')].map((field) => {
      const input = /** @type {HTMLInputElement | HTMLTextAreaElement} */ (field.querySelector('input, textarea'));
      const error = /** @type {HTMLElement | null} */ (field.querySelector('ui-field-error'));
      const note = /** @type {HTMLElement | null} */ (field.querySelector('ui-field-description'));
      const hint = note?.textContent ?? '';
      const key = input.name;
      // After the description, so focus goes from the read-only words to the way to change them; quiet and small,
      // in a row of its own so it sizes to its words and never outranks Apply.
      const show = onShowBinding && note ? createChromeButton(doc, 'Show field binding', onShowBinding) : null;
      if (show) {
        Object.assign(show.slot.dataset, { variant: 'ghost', size: 'sm' });
        show.host.hidden = true;
        field.appendChild(doc.createElement('div')).append(show.host);
      }
      return { field, input, error, note, hint, show, key, bound: false, rich: false, source: '', baseline: '' };
    }),
  }));

  /** @type {string | undefined} */ let id;
  /** @type {Block | null} */ let current = null;
  /** @type {typeof groups[number] | undefined} */ let active;
  let locked = true;

  function readPatch() {
    /** @type {Patch['set']} */ const set = {};
    let issues = 0;
    for (const { field, input, error, key, bound, rich, baseline } of active?.fields ?? []) {
      const changed = !bound && !rich && input.value !== baseline;
      const issue = changed ? fieldIssue(key, input.value) : '';
      if (error) {
        if (issue && error.textContent !== issue) error.textContent = issue;
        error.hidden = !issue;
      }
      field.toggleAttribute('invalid', Boolean(issue));
      input.toggleAttribute('data-invalid', Boolean(issue));
      if (issue) issues++;
      else if (changed && patchValue(key, input.value) !== patchValue(key, baseline))
        Object.assign(set, patchSet(current, key, input.value));
    }
    const message = issues === 1 ? 'Fix the marked field before applying.' : 'Fix the marked fields before applying.';
    const status = issues ? message : '';
    if (summary.textContent !== status) summary.textContent = status;
    if (!locked && !issues && Object.keys(set).length) return set;
    return null;
  }

  function submit() {
    const set = readPatch();
    apply.setDisabled(!set);
    if (set) onPatch({ op: 'patch-block', id, set });
  }

  const apply = createChromeButton(doc, 'Apply', submit);
  panel.append(apply.host);

  for (const { fields } of groups) {
    for (const { input, key } of fields) {
      input.addEventListener('input', () => apply.setDisabled(!readPatch()));
      if (key !== 'href') continue;
      const textarea = /** @type {HTMLTextAreaElement} */ (input);
      textarea.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter' || event.isComposing) return;
        event.preventDefault();
        submit();
      });
    }
  }

  /** @param {{ block: Block | null, readOnly?: boolean,
   fields?: import('../model/bound-display.js').FieldTitles }} state */
  function sync({ block, readOnly = false, fields }) {
    // patch-block edits an image block as a figure.
    const kind = block?.type === 'image' ? 'figure' : block?.type;
    const next = groups.find(({ type }) => type === kind);
    const changed = id !== block?.id || active !== next;
    id = block?.id;
    current = block;
    active = next;
    locked = readOnly || !active;
    empty.hidden = Boolean(active);
    const field = boundField(block);
    const bound = boundSlots(block, active?.fields.map(({ key }) => slotKey(block, key)) ?? []);
    const shown = bound.size ? displayBlock(block, {}, fields) : block;
    const rich = isRichParagraph(block), richBody = isRichBody(block);
    for (const group of groups) {
      const visible = group === active;
      group.node.hidden = !visible;
      for (const draft of group.fields) {
        const wasViewOnly = draft.bound || draft.rich;
        draft.bound = visible && bound.has(slotKey(block, draft.key));
        draft.rich = visible && ((draft.key === 'text' && rich) || (BODY.has(draft.key) && richBody));
        const viewOnly = draft.bound || draft.rich;
        draft.input.readOnly = locked || !visible || viewOnly;
        // UI SDK writes BarkUI's read-only marker only at mount.
        draft.input.toggleAttribute('data-readonly', draft.input.readOnly);
        const foreground = viewOnly ? 'var(--ui-muted-foreground)' : '';
        draft.input.style.setProperty(`--bark-${draft.input.getAttribute('data-slot')}-fg`, foreground);
        const note = draft.bound ? `${BOUND_NOTE_START}${field}${BOUND_NOTE_END}`
          : draft.rich ? 'Rich text is view-only here.' : draft.hint;
        if (draft.note && draft.note.textContent !== note) {
          if (draft.bound && field.includes('.'))
            draft.note.replaceChildren(BOUND_NOTE_START, fieldPathText(doc, field), BOUND_NOTE_END);
          else draft.note.textContent = note;
        }
        if (draft.note) draft.note.hidden = !note;
        draft.show?.setDisabled(!draft.bound);
        if (draft.show) draft.show.host.hidden = !draft.bound;
        const source = visible ? fieldSource(draft.bound ? shown : block, draft.key) : '';
        if (changed || viewOnly || wasViewOnly || source !== draft.source) {
          draft.source = source;
          draft.input.value = source;
          draft.baseline = draft.input.value;
        }
      }
    }
    apply.setDisabled(!readPatch());
  }

  return { panel, sync };
}
