import { instantiateTemplate, listBlockTemplates } from '../core/block-templates.js';
import { OpRefused } from '../ops/place.js';
import { blockDrawing } from './block-drawings.js';
import { createChromeButton } from './button.js';

/** @typedef {Parameters<typeof instantiateTemplate>[1]} TemplateState */
/** @typedef {Parameters<typeof instantiateTemplate>[2]} TemplateOptions */
/** @typedef {ReturnType<typeof instantiateTemplate>} Insertion */
/** @typedef {Partial<Omit<TemplateState, 'section'>> & { section?: TemplateState['section'] | null,
 * frame?: TemplateOptions['frame'], readOnly?: boolean, unavailableReason?: string }} View */

const FILTER_LABEL = 'Filter blocks';
// The words stay the same while the author types on, so the status line isn't read out at every key.
export const NO_MATCH = 'No block matches that. Clear the filter to see every block.';
// The basics show as one row of named buttons; their categories and descriptions only feed the filter.
// Two and three columns stand between them, two buttons under one line of words.
const GROUPS = [['basics', 'Basics'], ['side', 'Side by side', 'Each with an image, a heading and text.'],
  ['layouts', 'Layouts']];
const SIDE = ['two-columns', 'three-columns'];
const DETAILS = {
  heading: { category: 'Text', description: 'A title for a part of the page.' },
  paragraph: { category: 'Text', description: 'A block of running text.' },
  image: { category: 'Media', description: 'A picture with a caption.' },
  quote: { category: 'Text', description: 'Quoted words and who said them.' },
  action: { category: 'Links', description: 'A link styled as a button.' },
  'two-columns': { category: 'Columns', description: 'Two beside each other.', also: 'image picture heading text' },
  'three-columns': { category: 'Columns', description: 'Three beside each other.', also: 'image picture heading text' },
  hero: { category: 'Introduction', description: 'A headline, opening text, and an action link.' },
  'split-feature': { category: 'Media', description: 'A heading, a text and an image.', also: 'feature alongside' },
  'callout-card': { category: 'Highlights', description: 'A card that draws attention to a key detail.' },
  'metric-strip': { category: 'Data', description: 'Three numbers or short facts, each with a label.',
    also: 'columns' },
  list: { category: 'Text', description: 'Short points as a bulleted list.' },
  'form-group': { category: 'Forms', description: 'A form with an editable title and instructions.' },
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
 * @param {Document} doc
 * @param {{ onInsert: (insertion: Insertion) => void, refresh?: () => void }} options `refresh` syncs the palette with
 *   the page as a block is chosen: a save, a photo or someone else's step can have changed it since the last sync
 */
export function createBlockPalette(doc, { onInsert, refresh: read }) {
  const panel = doc.createElement('section');
  panel.dataset.slot = 'agility-block-palette';
  panel.setAttribute('aria-label', 'Block palette');
  const { field, input } = createFilter(doc);
  const status = doc.createElement('p');
  status.dataset.slot = 'agility-block-palette-status';
  status.setAttribute('role', 'status');
  const groups = GROUPS.map(([name, title, words]) => {
    const node = doc.createElement('div');
    node.dataset.slot = 'agility-block-palette-group';
    node.dataset.group = name;
    const heading = doc.createElement('h3');
    heading.textContent = title;
    const list = doc.createElement('ul');
    list.dataset.slot = 'agility-block-palette-list';
    list.setAttribute('aria-label', title);
    const line = words ? [doc.createElement('p')] : [];
    for (const node of line) node.textContent = words;
    node.append(heading, ...line, list);
    return { name, title, node, list };
  });
  // the status sits under the filter, where a refusal is seen without scrolling the list
  panel.append(field, status, ...groups.map(({ node }) => node));

  /** @type {TemplateState | null} */ let target = null;
  /** @type {TemplateOptions['frame']} */ let activeFrame;
  let availabilityMessage = '';

  /** @param {string} id @param {string} title */
  function insert(id, title) {
    read?.();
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

  const entries = listBlockTemplates().map(({ id, title: catalogTitle, group }) => {
    const { title = catalogTitle, category = 'Layouts', description = 'A reusable block layout.',
      also = '' } = DETAILS[id] ?? {};
    const item = doc.createElement('li');
    item.dataset.templateId = id;
    const add = createChromeButton(doc, `Add ${title}`, () => insert(id, title));
    const drawing = blockDrawing(doc, id);
    const owner = groups.find(({ name }) => name === (SIDE.includes(id) ? 'side' : group)) ?? groups[2];
    if (owner !== groups[2]) {
      // one word on the button; its name still says what it does
      add.slot.textContent = title;
      if (drawing) add.slot.prepend(drawing);
      item.append(add.host);
    } else {
      const heading = doc.createElement('h4');
      heading.textContent = title;
      if (drawing) heading.prepend(drawing);
      const summary = doc.createElement('p');
      summary.textContent = description;
      item.append(heading, summary, add.host);
    }
    owner.list.append(item);
    return { item, add, owner, name: title.toLowerCase(),
      searchText: `${title} ${category} ${owner.title} ${description} ${also}`.toLowerCase() };
  });

  function refresh() {
    const terms = input.value.trim().toLowerCase().split(/\s+/);
    let hasMatches = false;
    for (const group of groups) group.node.hidden = true;
    for (const { item, add, owner, searchText } of entries) {
      const matches = terms.every((term) => searchText.includes(term));
      item.hidden = !matches;
      add.setDisabled(!target || !matches);
      if (matches) owner.node.hidden = false;
      hasMatches ||= matches;
    }
    const filterMessage = hasMatches ? '' : NO_MATCH;
    const message = [availabilityMessage, filterMessage].filter(Boolean).join(' ');
    if (status.textContent !== message) status.textContent = message;
  }

  /** @param {View} [view] */
  function sync(view = {}) {
    const { section, frame, readOnly = false, unavailableReason = '', doc: values = {},
      schema = { type: 'page', fields: [] } } = view;
    target = section && !readOnly && !unavailableReason ? { section, doc: values, schema } : null;
    activeFrame = frame;
    if (readOnly) availabilityMessage = 'Read-only. Blocks cannot be added.';
    else availabilityMessage = section ? unavailableReason : 'Select a section to add blocks.';
    refresh();
  }

  // Enter adds the first block the filter leaves that can be added, one whose name starts with the filter first:
  // "par" is a Paragraph, though Heading's "part of the page" matches too. ArrowDown moves focus to it instead.
  input.addEventListener('keydown', (event) => {
    if ((event.key !== 'Enter' && event.key !== 'ArrowDown') || event.isComposing || event.keyCode === 229) return;
    const shown = entries.filter(({ item, add }) => !item.hidden && !add.host.hasAttribute('disabled'));
    const typed = input.value.trim().toLowerCase();
    const first = shown.find(({ name }) => name.startsWith(typed)) ?? shown[0];
    if (!first) return;
    event.preventDefault();
    if (event.key === 'ArrowDown') first.add.slot.focus();
    else first.add.slot.dispatchEvent(new Event('click'));
  });
  input.addEventListener('input', refresh);
  sync();
  return { panel, sync };
}
