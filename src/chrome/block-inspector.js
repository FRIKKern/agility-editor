import { BODY, fieldIssue, fieldSource, patchSet, patchValue, slotKey } from '../core/block-content.js';
import { isRichBody, isRichParagraph } from '../model/block-words.js';
import { createAnchorTools } from './block-inspector-anchor.js';
import { createChromeButton } from './button.js';
import { COLLECTIONS } from './block-inspector-collections.js';
import { createDelete } from './block-inspector-delete.js';
import { createInspectorImage, picturePlace } from './block-inspector-image.js';
import { reveal, revealIssues, showIssue, watchInspectorInput } from './block-inspector-input.js';
import { keptWords, unapplied } from './block-inspector-kept.js';
import { inspectorKind, MARKUP } from './block-inspector-markup.js';
import { editable, inputWords, oneChange, putBack } from './block-inspector-one.js';
import { bindingNote, inspectorBinding, setInspectorTextDirection, setReadOnly } from './inspector-field.js';

/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {{ op: 'patch-block', id: string, set: Record<string, unknown> }} Patch */

/**
 * @param {Document} doc @param {{ onPatch: (patch: Patch, explicit: boolean) => unknown, onShowBinding?: () => void,
 *   onDelete?: () => void, imageIssue?: (patch: Patch) => string,
 *   linkPage?: () => import('./block-inspector-anchor.js').LinkPage }} options
 */
export function createBlockInspector(doc, { onPatch, onShowBinding, onDelete, imageIssue, linkPage }) {
  const parsed = new DOMParser().parseFromString(MARKUP, 'text/html');
  const panel = /** @type {HTMLElement} */ (doc.importNode(parsed.body.firstElementChild, true));
  const empty = /** @type {HTMLElement} */ (panel.querySelector('[data-slot="agility-block-empty"]'));
  const summary = /** @type {HTMLElement} */ (panel.querySelector('[data-slot="agility-block-errors"]'));
  const composing = new Set();
  const place = picturePlace({ onPatch, imageIssue, linkPage }, () => current);
  const groups = [...panel.querySelectorAll('div[data-block-type]')].map((node) => ({
    node: /** @type {HTMLDivElement} */ (node),
    type: node.getAttribute('data-block-type'),
    fields: [...node.querySelectorAll('ui-field')].map((/** @type {HTMLElement} */ field) => {
      const input = /** @type {HTMLInputElement | HTMLTextAreaElement} */ (field.querySelector('input, textarea'));
      setInspectorTextDirection(input);
      const error = /** @type {HTMLElement | null} */ (field.querySelector('ui-field-error'));
      const note = /** @type {HTMLElement | null} */ (field.querySelector('ui-field-description'));
      const hint = note?.textContent ?? '';
      const key = input.name;
      const show = onShowBinding && note ? createChromeButton(doc, 'Show document field', onShowBinding) : null;
      if (show) {
        show.host.hidden = true;
        field.appendChild(doc.createElement('div')).append(show.host);
      }
      const draft = { field, input, error, note, hint, show, key, bound: false, rich: false, source: '', baseline: '' };
      if (key !== 'src') return { ...draft, image: undefined };
      return Object.assign(draft, { image: createInspectorImage(doc, draft, refresh, () => locked, composing, place) });
    }),
  }));

  /** @type {string | undefined} */ let id;
  /** @type {Block | null} */ let current = null;
  /** @type {typeof groups[number] | undefined} */ let active;
  let locked = true, submitting = false, switching = false;
  /** @type {import('./block-inspector-kept.js').Collection | undefined} */ let collection;
  const kept = keptWords(), { drafts } = kept;

  function readPatch() {
    /** @type {Patch['set']} */ const set = {};
    const extra = collection?.read();
    Object.assign(set, extra?.set);
    let issues = extra?.issues ?? 0, marked = issues;
    for (const draft of active?.fields ?? []) {
      const { input, key, baseline } = draft;
      const value = inputWords(key, input.value);
      const changed = editable(draft) && value !== baseline;
      const issue = changed ? fieldIssue(key, value) || anchors.issue(key, value) : '';
      marked += showIssue(draft, issue);
      if (issue) issues++;
      else if (changed && patchValue(key, value) !== patchValue(key, baseline))
        Object.assign(set, patchSet(current, key, value));
    }
    if (typeof set.src === 'string' && imageIssue) {
      const issue = imageIssue({ op: 'patch-block', id, set });
      marked += showIssue(active.fields.find(({ key }) => key === 'src'), issue, true);
      if (issue) issues++;
    }
    return { set, issues, marked };
  }

  function refresh() {
    const { set, issues, marked } = readPatch();
    const message = `Fix the marked field${marked === 1 ? '' : 's'} before applying.`;
    const { from, notice } = kept.last();
    summary.dataset.left = from; // the block the words were left with (panel-line-said.js)
    const status = [marked && message, notice].filter(Boolean).join(' ');
    if (summary.textContent !== status) summary.textContent = status;
    const ready = !locked && !composing.size && !issues && Object.keys(set).length > 0;
    apply.setDisabled(!ready);
    return { set, issues, ready };
  }

  /** @param {Element} [input] the field it is about, which the closed line takes on its own */
  function submit(explicit = false, { set, ready } = refresh(), input = undefined) {
    const own = active?.fields ?? [];
    const change = ready ? { drafts: own, set } : !locked && !composing.size && oneChange(own, input, current);
    if (submitting || !change) return false;
    submitting = true;
    const block = current;
    try {
      if (place.onPatch({ op: 'patch-block', id, set: change.set }, explicit) === false) return false;
      if (current === block) for (const draft of change.drafts) {
        if (editable(draft)) draft.baseline = inputWords(draft.key, draft.input.value);
      }
      return true;
    } finally { submitting = false; }
  }

  /** What stands in the fields and isn't in the page, and why. */
  function unfinished({ set, issues } = refresh()) {
    if (!issues && !Object.keys(set).length && !composing.size) return null;
    return unapplied(active?.node ?? collection?.node, current, composing.size > 0, collection);
  }

  /** Applies what stands in the fields. @returns what couldn't be, and why */
  function finish() {
    const change = refresh();
    return submit(false, change) ? null : unfinished(change);
  }

  function leave(left = finish()) {
    if (left) kept.keep(current, left, active?.fields ?? [], collection);
  }

  const apply = createChromeButton(doc, 'Apply', () => submit(true));
  apply.host.setAttribute('focusable-when-disabled', '');
  apply.slot.addEventListener('mousedown', (e) => {
    e.preventDefault();
    revealIssues(panel);
    refresh();
  });
  const actions = doc.createElement('div');
  actions.dataset.slot = 'agility-block-actions';
  actions.append(apply.host);
  panel.append(actions);
  const remove = createDelete(doc, actions, onDelete);

  const anchors = createAnchorTools(doc, panel, { page: linkPage, submit: () => !switching && submit() });
  const watchInput = watchInspectorInput({ composing, refresh,
    submit: (input) => submit(false, refresh(), input), canBlur: () => !switching && !submitting });
  const options = { refresh, submit: () => !switching && submit(), onShowBinding, watchInput };
  for (const { fields } of groups) {
    for (const { input } of fields) {
      input.addEventListener('input', refresh);
      watchInput(input);
    }
  }

  /** @param {{ block: Block | null, readOnly?: boolean, onlyBlock?: boolean, cancel?: boolean,
   fields?: import('../model/bound-display.js').FieldTitles, values?: object }} state
   @param {ReadonlySet<string>} [available] */
  function sync({ block, readOnly = false, onlyBlock = false, fields, values, cancel },
    available, selectionChanged = true) {
    if (switching || (cancel && composing.size)) return false;
    const kind = inspectorKind(block);
    const next = groups.find(({ type }) => type === kind);
    const changed = cancel || drafts.has(block?.id) || id !== block?.id || inspectorKind(current) !== kind;
    const saved = changed && !cancel && drafts.get(block?.id);
    const restore = saved && saved.kind === kind ? saved : undefined;
    if (changed) {
      switching = true;
      try {
        if (id && id !== block?.id && selectionChanged && (!available || available.has(id))) leave();
        if (!selectionChanged && !block) drafts.clear();
        composing.clear();
        collection?.node.remove();
        const factory = Object.hasOwn(COLLECTIONS, kind) && COLLECTIONS[kind];
        collection = restore?.collection ?? (factory ? factory(doc, options) : undefined);
        if (collection) {
          collection.node.hidden = false;
          summary.before(collection.node);
        }
        drafts.delete(block?.id);
      } finally { switching = false; }
    }
    if (available) for (const key of drafts.keys()) if (!available.has(key)) drafts.delete(key);
    id = block?.id;
    current = block;
    active = next;
    locked = readOnly || !(active || collection);
    empty.hidden = Boolean(active || collection);
    apply.host.hidden = !(active || collection);
    actions.hidden = apply.host.hidden && !(remove && block);
    collection?.sync(block, locked, fields);
    remove?.sync(block, { readOnly, onlyBlock });
    const keys = active?.fields.map(({ key }) => slotKey(block, key)) ?? [];
    const { field, bound, shown } = inspectorBinding(block, keys, fields, values);
    const rich = isRichParagraph(block), richBody = isRichBody(block);
    for (const group of groups) {
      const visible = group === active;
      group.node.hidden = !visible;
      for (const draft of group.fields) {
        const wasViewOnly = !editable(draft);
        const boundSource = draft.key === 'src' && Boolean(field);
        draft.field.toggleAttribute('hidden', boundSource);
        draft.bound = visible && (boundSource || bound.has(slotKey(block, draft.key)));
        draft.rich = visible && ((draft.key === 'text' && rich) || (BODY.has(draft.key) && richBody));
        const source = visible ? fieldSource(draft.bound ? shown : block, draft.key) : '';
        const restoreValue = visible ? restore?.values.get(draft.key) : undefined;
        const image = draft.image?.sync(source, changed || source !== draft.source, restoreValue !== undefined);
        const viewOnly = !editable(draft);
        setReadOnly(draft.input, locked || !visible || viewOnly, viewOnly);
        if (draft.note) bindingNote(draft.note, draft.bound ? field : '', fields,
          draft.rich ? 'Rich text is view-only here.' : image?.hint ?? draft.hint,
          draft.key === 'href' ? '. Stop filling this block to edit the URL here.' : undefined);
        draft.show?.setDisabled(!draft.bound || boundSource);
        if (draft.show) draft.show.host.hidden = !draft.bound || boundSource;
        if (changed || viewOnly || wasViewOnly || source !== draft.source) {
          draft.source = source;
          const singleLine = draft.input.dataset.slot === 'input';
          draft.input.value = image?.value ?? (singleLine ? source.replace(/[\r\n]+/g, ' ') : source);
          draft.baseline = inputWords(draft.key, draft.input.value);
          // The words come back with the reason they were kept for.
          if (!viewOnly && restoreValue !== undefined) {
            draft.input.value = restoreValue;
            reveal(draft.input);
          }
        }
      }
    }
    anchors.sync(active ? block : null, locked);
    refresh();
    return true;
  }

  return { panel, sync, submit, finish, unfinished,
    giveBack: kept.giveBack,
    /** Puts aside what isn't in the page, in the fields or kept. @param {(id: string) => boolean} gone */
    letGo(gone) {
      const left = id ? unfinished() : null;
      if (left && gone(id)) leave(left);
      return kept.letGo(gone);
    },
    /** Puts back one field, and then applies what it held back: later that would draw the block anew just as it gets
     * the focus. Words still being composed stay. @param {Element} input */
    putBack(input) {
      if (composing.size) return false;
      putBack(active?.fields ?? [], input, refresh);
      submit();
      return true;
    } };
}
