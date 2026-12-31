import { blockLabel } from '../canvas/grid.js';
import { createCommentAnchor } from '../ops/comment-anchors.js';
import { createChromeButton } from './button.js';

const FILTERS = {
  open: { label: 'Open', empty: 'No open comments.' },
  resolved: { label: 'Resolved', empty: 'No resolved comments.' },
  all: { label: 'All', empty: 'No comments yet.' },
};
const LABEL_LIMIT = 40;
const letters = globalThis.Intl?.Segmenter && new Intl.Segmenter('und', { granularity: 'grapheme' });
let nextDescriptionId = 0;

const COMPOSER = `
<ui-field data-slot="field">
  <ui-field-label data-slot="field-label">Comment</ui-field-label>
  <ui-textarea>
    <textarea data-slot="textarea" aria-label="Comment" placeholder="Write a comment…" rows="3" disabled></textarea>
  </ui-textarea>
  <ui-field-description data-slot="field-description" role="status"></ui-field-description>
</ui-field>`;

/** @typedef {keyof typeof FILTERS} Filter */
/** @typedef {import('../model/binding.js').BindingBlock} Block */
/** @typedef {import('../ops/comment-anchors.js').Comment & {author?: string, body?: string, text?: string}} Comment */
/** @typedef {{blockId: string, text: string, anchor: ReturnType<typeof createCommentAnchor>}} AddComment */
/**
 * @typedef {object} PanelOptions
 * @property {(blockId: string) => void} [onSelectBlock]
 * @property {(request: AddComment) => void} [onAddComment]
 * @property {(commentId: string, resolved: boolean) => void} [onToggleResolve]
 */
/**
 * @typedef {object} PanelState
 * @property {{id?: string, blocks: readonly Block[]} | null} [section]
 * @property {readonly string[]} [selectedIds]
 * @property {readonly Comment[]} [comments]
 * @property {Filter} [filter]
 * @property {boolean} [readOnly]
 */

/** @param {unknown} value @returns {value is Filter} */
function isFilter(value) {
  return typeof value === 'string' && Object.hasOwn(FILTERS, value);
}

/** @param {Block} block */
function editorialLabel(block) {
  const label = blockLabel(block);
  return label === block.id ? '' : label.replace(/\s+/g, ' ');
}

/** @param {string} label */
function shortLabel(label) {
  if (label.length <= LABEL_LIMIT) return label;
  if (letters) {
    let count = 0, end = 0;
    for (const { index } of letters.segment(label)) {
      if (++count === LABEL_LIMIT) end = index;
      if (count > LABEL_LIMIT) return label.slice(0, end).trimEnd() + '…';
    }
    return label;
  }
  const characters = Array.from(label);
  return characters.length > LABEL_LIMIT ? `${characters.slice(0, LABEL_LIMIT - 1).join('').trimEnd()}…` : label;
}

/**
 * Builds a comments panel. The host supplies comment snapshots and applies action requests.
 * A filter passed to sync overrides the panel's current filter.
 * @param {Document} doc @param {PanelOptions} options
 */
export function createCommentsPanel(doc, { onSelectBlock, onAddComment, onToggleResolve } = {}) {
  const panel = doc.createElement('section');
  panel.dataset.slot = 'agility-comments-panel';
  panel.setAttribute('aria-label', 'Comments');

  const control = /** @type {HTMLElement & {value?: string | null}} */ (doc.createElement('ui-segmented-control'));
  control.dataset.slot = 'segmented-control';
  control.setAttribute('aria-label', 'Filter comments');
  const indicator = doc.createElement('ui-segmented-control-indicator');
  indicator.dataset.slot = 'segmented-control-indicator';
  control.append(indicator);
  const filterItems = Object.entries(FILTERS).map(([value, { label }]) => {
    const item = doc.createElement('ui-segmented-control-item');
    item.dataset.slot = 'segmented-control-item';
    item.setAttribute('value', value);
    control.append(item);
    return { value, label, item };
  });

  const Parser = doc.defaultView?.DOMParser ?? DOMParser;
  const parsed = new Parser().parseFromString(COMPOSER, 'text/html');
  const field = /** @type {HTMLElement} */ (doc.importNode(parsed.body.firstElementChild, true));
  const textarea = field.querySelector('ui-textarea');
  const input = textarea.querySelector('textarea');
  const addStatus = /** @type {HTMLElement} */ (field.querySelector('ui-field-description'));
  const descriptionId = `agility-comment-description-${++nextDescriptionId}`;
  addStatus.setAttribute('id', descriptionId);
  input.setAttribute('aria-describedby', descriptionId);
  const list = doc.createElement('ul');
  list.dataset.slot = 'agility-comments-list';
  const empty = doc.createElement('p');
  empty.dataset.slot = 'agility-comments-empty';
  empty.setAttribute('role', 'status');

  /** @type {Filter} */ let activeFilter = 'open';
  /** @type {readonly Comment[]} */ let comments = [];
  /** @type {Map<string, Block>} */ let directBlocks = new Map();
  /** @type {Block | undefined} */ let selected;
  /** @type {PanelState['section']} */ let prevSection;
  /** @type {string | undefined} */ let prevSectionId;
  /** @type {ReturnType<typeof createChromeButton>[]} */ const rowButtons = [];
  const present = new Set();
  let currentGen = 0;
  let destroyed = false;
  let readOnly = false;
  let addIssue = '';

  const post = createChromeButton(doc, 'Post comment', submitComment);
  panel.append(control, list, empty, field, post.host);

  function submitComment() {
    if (destroyed || !panel.isConnected || post.host.parentNode !== panel) return;
    if (post.slot.parentNode !== post.host || field.parentNode !== panel) return;
    if (textarea.parentNode !== field || input.parentNode !== textarea) return;
    const text = input.value.trim();
    if (addIssue || !selected || !text) return;
    const request = { blockId: selected.id, text, anchor: createCommentAnchor(selected) };
    input.value = '';
    syncPost();
    onAddComment?.(request);
  }

  function syncPost() {
    const issue = addIssue || (input.value.trim() ? '' : 'Write a comment before posting.');
    post.setDisabled(destroyed || Boolean(issue));
    post.host.title = post.slot.title = issue || 'Post comment (⌘↩ / Ctrl+Enter)';
  }

  function invalidateRows() {
    currentGen++;
    for (const button of rowButtons) button.setDisabled(true);
    rowButtons.length = 0;
  }

  /**
   * @param {HTMLElement} row @param {string} label @param {string} name
   * @param {() => void} onPress
   */
  function rowButton(row, label, name, onPress, mutates = false) {
    const gen = currentGen;
    const button = createChromeButton(doc, label, () => {
      if (gen !== currentGen || destroyed || !panel.isConnected || list.parentNode !== panel) return;
      if (row.parentNode !== list || button.host.parentNode !== row || button.slot.parentNode !== button.host) return;
      if (!mutates || !readOnly) onPress();
    });
    button.host.setAttribute('aria-label', name);
    button.slot.setAttribute('aria-label', name);
    rowButtons.push(button);
    return button;
  }

  /** @param {Comment} comment */
  function commentRow({ id, anchor, orphaned, resolved, author, body, text }) {
    const row = doc.createElement('li');
    row.dataset.commentId = id;
    const byline = doc.createElement('strong');
    byline.textContent = author || 'Unknown author';
    const content = doc.createElement('p');
    content.textContent = body ?? text ?? '';
    const status = doc.createElement('p');
    const textGone = orphaned === 'range-missing' && anchor.kind === 'range'
      && anchor.spans.some(({ blockId }) => present.has(blockId));
    const missing = textGone ? 'Original text was removed.' : 'Original block was removed.';
    const notes = [resolved && 'Resolved', orphaned && missing];
    status.textContent = notes.filter(Boolean).join(' · ');
    status.hidden = !status.textContent;
    const action = resolved ? 'Reopen' : 'Resolve';
    const name = `${action} comment by ${byline.textContent}`;
    const toggle = rowButton(row, action, name, () => onToggleResolve?.(id, !resolved), true);
    const issue = readOnly ? 'This document is read-only. Comments cannot be changed.'
      : !onToggleResolve ? 'Changing comment status is unavailable.' : '';
    toggle.setDisabled(Boolean(issue));
    toggle.host.title = toggle.slot.title = issue || `${action} this comment`;
    row.append(byline, content, status, toggle.host);

    if (onSelectBlock && !orphaned) {
      const ids = anchor.kind === 'block' ? [anchor.blockId] : anchor.spans.map(({ blockId }) => blockId);
      const block = directBlocks.get(ids.find((blockId) => directBlocks.has(blockId)));
      if (block) {
        const label = editorialLabel(block);
        const name = label ? `Select block “${shortLabel(label)}”` : 'Select block';
        const select = rowButton(row, 'Select block', name, () => onSelectBlock(block.id));
        select.host.title = select.slot.title = label ? `Select block “${label}”` : 'Select block';
        select.setDisabled(false);
        row.append(select.host);
      }
    }
    return row;
  }

  function renderList() {
    invalidateRows();
    const resolved = comments.filter((comment) => comment.resolved).length;
    const counts = { open: comments.length - resolved, resolved, all: comments.length };
    for (const { value, label, item } of filterItems) {
      item.textContent = `${label} (${counts[value]})`;
    }
    const visible = activeFilter === 'all' ? comments : comments.filter(({ resolved }) =>
      Boolean(resolved) === (activeFilter === 'resolved'));
    list.setAttribute('aria-label', `${FILTERS[activeFilter].label} comments`);
    list.replaceChildren(...visible.map(commentRow));
    list.hidden = visible.length === 0;
    empty.hidden = !list.hidden;
    empty.textContent = list.hidden ? FILTERS[activeFilter].empty : '';
  }

  /** @param {Filter} value */
  function setFilter(value) {
    activeFilter = value;
    if (control.getAttribute('value') !== value) control.setAttribute('value', value);
    if ('value' in control && control.value !== value) control.value = value;
    renderList();
  }

  input.addEventListener('input', syncPost);
  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey)
      || event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    if (!event.repeat) submitComment();
  });
  control.addEventListener('valuechange', (event) => {
    if (destroyed || !panel.isConnected || control.parentNode !== panel || event.target !== control) return;
    const value = /** @type {CustomEvent} */ (event).detail?.value;
    if (!isFilter(value) || value === activeFilter) return;
    if (filterItems.some(({ value: key, item }) => key === value && item.parentNode === control)) setFilter(value);
  });

  /** @param {PanelState} state */
  function sync({ section, selectedIds = [], comments: nextComments = [], filter = activeFilter, readOnly: locked }) {
    if (destroyed) return;
    comments = nextComments;
    readOnly = Boolean(locked);
    directBlocks = new Map((section?.blocks ?? []).map((block) => [block.id, block]));
    present.clear();
    if (comments.some(c => c.orphaned === 'range-missing')) {
      const all = new Set(directBlocks.values());
      for (const block of all) {
        present.add(block.id);
        if (block.type !== 'section' || !Array.isArray(block.blocks)) continue;
        for (const child of block.blocks) if (child) all.add(child);
      }
    }
    const next = selectedIds.length === 1 ? directBlocks.get(selectedIds[0]) : undefined;
    const sectionId = section?.id;
    const sectionChanged = sectionId == null || prevSectionId == null
      ? section !== prevSection : sectionId !== prevSectionId;
    if (sectionChanged || selected?.id !== next?.id) input.value = '';
    prevSection = section;
    prevSectionId = sectionId;
    selected = next;
    addIssue = readOnly ? 'This document is read-only. Comments cannot be added.'
      : selectedIds.length > 1 ? 'Select a single block to add a comment.'
      : !selected ? 'Select a block to add a comment.'
      : !onAddComment ? 'Adding comments is unavailable.' : '';
    input.disabled = Boolean(addIssue);
    field.toggleAttribute('disabled', input.disabled);
    const label = selected ? editorialLabel(selected) : '';
    const context = label ? `Commenting on “${shortLabel(label)}”` : 'Commenting on this block.';
    addStatus.textContent = addIssue || context;
    syncPost();

    setFilter(isFilter(filter) ? filter : 'open');
  }

  function destroy() {
    destroyed = true;
    invalidateRows();
    input.disabled = true;
    field.setAttribute('disabled', '');
    syncPost();
  }

  sync({});
  return { panel, sync, destroy };
}
