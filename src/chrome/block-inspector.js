import { isRichParagraph, paragraphWords } from '../model/block-words.js';
import { boundField, boundSlots, displayBlock } from '../model/bound-display.js';
import { coerceFieldValue } from '../model/field-infer.js';
import { actionTextKey } from '../ops/patch-block.js';
import { createChromeButton } from './button.js';

const REQUIRED = {
  heading: 'Heading cannot be empty.',
  text: 'Text cannot be empty.',
  alt: 'Alt text cannot be empty.',
  label: 'Link text cannot be empty.',
  href: 'Link URL cannot be empty.',
};
const LEVEL_ERROR = 'Level must be 1 to 6.';
/** @param {string} field */
const boundNote = (field) => `Bound to the field ${field}. Unbind it to edit these words here.`;

// The URL textarea keeps pasted line breaks available for validation.
const MARKUP = `
<section data-slot="agility-block-inspector" aria-label="Block content">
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
  <p data-slot="agility-block-errors" aria-live="polite"></p>
</section>`;

/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {{ op: 'patch-block', id: string, set: Record<string, string | number> }} Patch */

// A link keeps its text under whichever key it already stores, the one the canvas shows.
/** @param {Block} block @param {string} key */
const blockKey = (block, key) => key === 'label' ? actionTextKey(block) : key;

/** @param {Block} block @param {string} key */
function fieldSource(block, key) {
  if (key === 'text') return paragraphWords(block) ?? '';
  const value = block[blockKey(block, key)];
  if (key === 'level') return String(value ?? 2);
  if (typeof value === 'string') return value;
  if (key === 'heading' && typeof block.text === 'string') return block.text;
  if (key === 'heading' && typeof block.content === 'string') return block.content;
  return '';
}

/** @param {string} key @param {string} value */
function fieldIssue(key, value) {
  if (key === 'level') {
    const level = Number(value);
    return Number.isInteger(level) && level >= 1 && level <= 6 ? '' : LEVEL_ERROR;
  }
  if (key !== 'href') return value.trim() ? '' : REQUIRED[key] ?? '';
  if (!value) return REQUIRED.href;
  if (!/[\s\p{Cc}\p{Cf}\p{Cs}]/u.test(value) && /^(?:#|\/(?!\/)|https?:\/\/)/i.test(value)) {
    try {
      coerceFieldValue('url', value);
      return '';
    } catch {
      // The shared URL rules also check the destination after the prefix.
    }
  }
  return 'Link URL must start with #, /, http://, or https://.';
}

/** @param {string} key @param {string} value */
function patchValue(key, value) {
  return key === 'level' ? Number(value) : value;
}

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
      else if (changed) {
        const value = patchValue(key, input.value);
        if (value !== patchValue(key, baseline)) set[blockKey(current, key)] = value;
      }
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

  /** @param {{ block: Block | null, readOnly?: boolean }} state */
  function sync({ block, readOnly = false }) {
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
    const bound = boundSlots(block, active?.fields.map(({ key }) => blockKey(block, key)) ?? []);
    const shown = bound.size ? displayBlock(block) : block;
    const rich = isRichParagraph(block);
    for (const group of groups) {
      const visible = group === active;
      group.node.hidden = !visible;
      for (const draft of group.fields) {
        draft.bound = visible && bound.has(blockKey(block, draft.key));
        const richText = visible && draft.key === 'text' && rich;
        const richChanged = draft.rich !== richText;
        draft.rich = richText;
        draft.input.readOnly = locked || !visible || draft.bound || draft.rich;
        // BarkUI's read-only look keys on this mark, which UI SDK writes only at mount. Its muted ground barely shows
        // in dark, so bound words also take its muted text: still a focusable, selectable read-only box.
        draft.input.toggleAttribute('data-readonly', draft.input.readOnly);
        draft.input.toggleAttribute('data-disabled', draft.bound && !draft.rich);
        if (richChanged) draft.input.setAttribute('style', draft.rich ? 'color: var(--ui-muted-foreground)' : '');
        const note = draft.bound ? boundNote(field) : draft.rich ? 'Rich text is view-only here.' : draft.hint;
        if (draft.note && draft.note.textContent !== note) draft.note.textContent = note;
        if (draft.note) draft.note.hidden = !note;
        draft.show?.setDisabled(!draft.bound);
        if (draft.show) draft.show.host.hidden = !draft.bound;
        const source = visible ? fieldSource(draft.bound ? shown : block, draft.key) : '';
        if (changed || richChanged || source !== draft.source) {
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
