import { blockLabel } from '../canvas/grid.js';
import { createCommentAnchor } from '../ops/comment-anchors.js';
import { createChromeButton } from './button.js';

const FILTERS = {
  open: { label: 'Open', empty: 'No open comments.' },
  resolved: { label: 'Resolved', empty: 'No resolved comments.' },
  all: { label: 'All', empty: 'No comments yet.' },
};
const LABEL_LIMIT = 40;

const COMPOSER = `
<ui-field data-slot="field">
  <ui-field-label data-slot="field-label">Comment</ui-field-label>
  <ui-textarea data-slot="textarea">
    <textarea data-slot="textarea" aria-label="Comment" rows="3" disabled></textarea>
  </ui-textarea>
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

/** @param {string} label */
function shortLabel(label) {
  const characters = Array.from(label);
  return characters.length > LABEL_LIMIT ? `${characters.slice(0, LABEL_LIMIT - 1).join('')}…` : label;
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
  for (const [value, { label }] of Object.entries(FILTERS)) {
    const item = doc.createElement('ui-segmented-control-item');
    item.dataset.slot = 'segmented-control-item';
    item.setAttribute('value', value);
    item.textContent = label;
    control.append(item);
  }

  const Parser = doc.defaultView?.DOMParser ?? DOMParser;
  const parsed = new Parser().parseFromString(COMPOSER, 'text/html');
  const field = /** @type {HTMLElement} */ (doc.importNode(parsed.body.firstElementChild, true));
  const input = field.querySelector('textarea');
  const addStatus = doc.createElement('p');
  addStatus.dataset.slot = 'agility-comments-add-status';
  addStatus.setAttribute('role', 'status');
  const list = doc.createElement('ul');
  list.dataset.slot = 'agility-comments-list';
  list.setAttribute('aria-label', 'Comments');
  const empty = doc.createElement('p');
  empty.dataset.slot = 'agility-comments-empty';
  empty.setAttribute('role', 'status');

  /** @type {Filter} */ let activeFilter = 'open';
  /** @type {readonly Comment[]} */ let comments = [];
  /** @type {Map<string, Block>} */ let directBlocks = new Map();
  /** @type {Block | undefined} */ let selected;
  /** @type {string | undefined} */ let sectionId;
  let readOnly = false;
  let addIssue = '';

  const post = createChromeButton(doc, 'Post comment', () => {
    const text = input.value.trim();
    if (addIssue || !selected || !text) return;
    const request = { blockId: selected.id, text, anchor: createCommentAnchor(selected) };
    input.value = '';
    syncPost();
    onAddComment?.(request);
  });
  panel.append(control, list, empty, addStatus, field, post.host);

  function syncPost() {
    post.setDisabled(Boolean(addIssue) || !input.value.trim());
    post.slot.title = addIssue;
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
    status.textContent = orphaned ? 'Orphaned' : 'Attached';
    const toggle = createChromeButton(doc, resolved ? 'Reopen' : 'Resolve', () => onToggleResolve?.(id, !resolved));
    const issue = readOnly ? 'Read-only. Comments cannot be changed.'
      : !onToggleResolve ? 'Changing comment status is unavailable.' : '';
    toggle.setDisabled(Boolean(issue));
    toggle.host.title = toggle.slot.title = issue;
    row.append(byline, content, status, toggle.host);

    if (onSelectBlock && !orphaned) {
      const ids = anchor.kind === 'block' ? [anchor.blockId] : anchor.spans.map(({ blockId }) => blockId);
      const block = directBlocks.get(ids.find((blockId) => directBlocks.has(blockId)));
      if (block) {
        const label = blockLabel(block);
        const select = createChromeButton(doc, `Select ${shortLabel(label)}`, () => onSelectBlock(block.id));
        select.slot.title = `Select ${label}`;
        select.setDisabled(false);
        row.append(select.host);
      }
    }
    return row;
  }

  function renderList() {
    const visible = activeFilter === 'all' ? comments : comments.filter(({ resolved }) =>
      Boolean(resolved) === (activeFilter === 'resolved'));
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
  control.addEventListener('valuechange', (event) => {
    const value = /** @type {CustomEvent} */ (event).detail?.value;
    if (isFilter(value) && value !== activeFilter) setFilter(value);
  });

  /** @param {PanelState} state */
  function sync({ section, selectedIds = [], comments: nextComments = [], filter = activeFilter, readOnly: locked }) {
    comments = nextComments;
    readOnly = Boolean(locked);
    directBlocks = new Map((section?.blocks ?? []).map((block) => [block.id, block]));
    const next = selectedIds.length === 1 ? directBlocks.get(selectedIds[0]) : undefined;
    if (sectionId !== section?.id || selected?.id !== next?.id) input.value = '';
    sectionId = section?.id;
    selected = next;
    addIssue = readOnly ? 'Read-only. Comments cannot be added.'
      : !selected ? 'Select a block to add a comment.'
      : !onAddComment ? 'Adding comments is unavailable.' : '';
    input.disabled = Boolean(addIssue);
    field.toggleAttribute('disabled', input.disabled);
    addStatus.textContent = addIssue;
    addStatus.hidden = !addIssue;
    syncPost();

    setFilter(isFilter(filter) ? filter : 'open');
  }

  sync({});
  return { panel, sync };
}
