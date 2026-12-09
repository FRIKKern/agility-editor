import { instantiateTemplate, listBlockTemplates } from '../core/block-templates.js';
import { OpRefused } from '../ops/place.js';
import { createChromeButton } from './button.js';

/** @typedef {Parameters<typeof instantiateTemplate>[1]} TemplateState */
/** @typedef {Parameters<typeof instantiateTemplate>[2]} TemplateOptions */
/** @typedef {ReturnType<typeof instantiateTemplate>} Insertion */
/** @typedef {Partial<Omit<TemplateState, 'section'>> & { section?: TemplateState['section'] | null,
 * frame?: TemplateOptions['frame'], readOnly?: boolean }} View */

const FILTER_LABEL = 'Filter blocks';
const DETAILS = {
  hero: { category: 'Introduction', description: 'A headline, opening text, and an action link.' },
  'split-feature': { category: 'Media', description: 'Feature text alongside an image.' },
  'callout-card': { category: 'Highlights', description: 'A card that draws attention to a key detail.' },
  'metric-strip': { category: 'Data', description: 'Three columns for numbers or short facts.' },
  list: { category: 'Text', description: 'Short points as a bulleted list.' },
  'bound-form-group': {
    title: 'Form group', category: 'Forms', description: 'A form with an editable title and instructions.',
  },
};

/** @param {Document} doc */
function createFilter(doc) {
  const field = doc.createElement('ui-field');
  field.dataset.slot = 'field';
  const label = doc.createElement('ui-field-label');
  label.dataset.slot = 'field-label';
  label.textContent = FILTER_LABEL;
  const host = doc.createElement('ui-input');
  host.setAttribute('aria-label', FILTER_LABEL);
  const input = /** @type {HTMLInputElement} */ (doc.createElementNS('http://www.w3.org/1999/xhtml', 'input'));
  input.dataset.slot = 'input';
  input.type = 'search';
  input.setAttribute('aria-label', FILTER_LABEL);
  host.append(input);
  field.append(label, host);
  return { field, input };
}

/**
 * Builds a controlled palette. Commit the insertion plan as one edit, then sync the committed state.
 * Supply the current document values and schema when the section has document fields.
 * @param {Document} doc
 * @param {{ onInsert: (insertion: Insertion) => void }} options
 */
export function createBlockPalette(doc, { onInsert }) {
  const panel = doc.createElement('section');
  panel.dataset.slot = 'agility-block-palette';
  panel.setAttribute('aria-label', 'Block palette');
  const { field, input } = createFilter(doc);
  const list = doc.createElement('ul');
  list.dataset.slot = 'agility-block-palette-list';
  const status = doc.createElement('p');
  status.dataset.slot = 'agility-block-palette-status';
  status.setAttribute('role', 'status');
  panel.append(field, list, status);

  /** @type {TemplateState | null} */ let target = null;
  /** @type {TemplateOptions['frame']} */ let activeFrame;
  let availabilityMessage = '';

  /** @param {string} id @param {string} title */
  function insert(id, title) {
    if (!target) return;
    let insertion;
    try {
      insertion = instantiateTemplate(id, target, { frame: activeFrame });
    } catch (error) {
      if (!(error instanceof OpRefused)) throw error;
      status.textContent = `Could not add ${title} to this section.`;
      return;
    }
    status.textContent = '';
    onInsert(insertion);
  }

  const entries = listBlockTemplates().map(({ id, title: catalogTitle }) => {
    const { title = catalogTitle, category = 'Layouts', description = 'A reusable block layout.' } = DETAILS[id] ?? {};
    const item = doc.createElement('li');
    item.dataset.templateId = id;
    const heading = doc.createElement('h3');
    heading.textContent = title;
    const summary = doc.createElement('p');
    summary.textContent = description;
    const add = createChromeButton(doc, `Add ${title}`, () => insert(id, title));
    item.append(heading, summary, add.host);
    list.append(item);
    return { item, add, searchText: `${title} ${category} ${description}`.toLowerCase() };
  });

  function refresh() {
    const terms = input.value.trim().toLowerCase().split(/\s+/);
    let hasMatches = false;
    for (const { item, add, searchText } of entries) {
      const matches = terms.every((term) => searchText.includes(term));
      item.hidden = !matches;
      add.setDisabled(!target || !matches);
      hasMatches ||= matches;
    }
    list.hidden = !hasMatches;
    const filterMessage = hasMatches ? '' : 'No blocks match your filter.';
    const message = [availabilityMessage, filterMessage].filter(Boolean).join(' ');
    if (status.textContent !== message) status.textContent = message;
  }

  /** @param {View} [view] */
  function sync({ section, frame, readOnly = false, doc: values = {}, schema = { type: 'page', fields: [] } } = {}) {
    target = section && !readOnly ? { section, doc: values, schema } : null;
    activeFrame = frame;
    if (readOnly) availabilityMessage = 'Read-only. Blocks cannot be added.';
    else availabilityMessage = section ? '' : 'Select a section to add blocks.';
    refresh();
  }

  input.addEventListener('input', refresh);
  sync();
  return { panel, sync };
}
