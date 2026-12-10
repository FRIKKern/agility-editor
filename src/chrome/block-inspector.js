import {
  BODY, blockDeleteLock, fieldIssue, fieldSource, patchSet, patchValue, slotKey,
} from '../core/block-content.js';
import { cleanWords, isRichBody, isRichParagraph } from '../model/block-words.js';
import { boundField, boundSlots, displayBlock } from '../model/bound-display.js';
import { createAnchorTools } from './block-inspector-anchor.js';
import { createChromeButton } from './button.js';
import { createInspectorImage } from './block-inspector-image.js';
import { watchInspectorInput } from './block-inspector-input.js';
import { inspectorKind, MARKUP } from './block-inspector-markup.js';
import { createFormInspector } from './form-inspector.js';
import { bindingNote, setReadOnly } from './inspector-field.js';
import { unappliedNotice } from './inspector-notice.js';
import { createListInspector } from './list-inspector.js';

/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {{ op: 'patch-block', id: string, set: Record<string, unknown> }} Patch */

const RAW = new Set(['src', 'href', 'level', 'anchor']);
const inputWords = (key, value) => RAW.has(key) ? value : cleanWords(value, key === 'text' || BODY.has(key));
const editable = ({ bound, rich, image }) => !bound && !rich && !image?.embedded;
let nextDeleteNoteId = 0;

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
  const groups = [...panel.querySelectorAll('div[data-block-type]')].map((node) => ({
    node: /** @type {HTMLDivElement} */ (node),
    type: node.getAttribute('data-block-type'),
    fields: [...node.querySelectorAll('ui-field')].map((/** @type {HTMLElement} */ field) => {
      const input = /** @type {HTMLInputElement | HTMLTextAreaElement} */ (field.querySelector('input, textarea'));
      const error = /** @type {HTMLElement | null} */ (field.querySelector('ui-field-error'));
      const note = /** @type {HTMLElement | null} */ (field.querySelector('ui-field-description'));
      const hint = note?.textContent ?? '';
      const key = input.name;
      const show = onShowBinding && note ? createChromeButton(doc, 'Show field binding', onShowBinding) : null;
      if (show) {
        show.slot.dataset.size = 'sm';
        show.host.hidden = true;
        field.appendChild(doc.createElement('div')).append(show.host);
      }
      const draft = { field, input, error, note, hint, show, key, bound: false, rich: false, source: '', baseline: '' };
      if (key !== 'src') return { ...draft, image: undefined };
      return Object.assign(draft, { image: createInspectorImage(doc, draft, refresh, () => locked, composing) });
    }),
  }));

  /** @type {string | undefined} */ let id;
  /** @type {Block | null} */ let current = null;
  /** @type {typeof groups[number] | undefined} */ let active;
  let locked = true;
  let submitting = false, switching = false;
  const factories = { list: createListInspector, form: createFormInspector };
  /** @typedef {ReturnType<typeof createListInspector | typeof createFormInspector>} Collection */
  /** @type {Collection | undefined} */ let collection;
  /** @type {Map<string, { kind: string, values: Map<string, string>, collection?: Collection, notice: string }>} */
  const drafts = new Map();

  function showIssue({ field, input, error }, issue) {
    if (error) {
      if (issue && error.textContent !== issue) error.textContent = issue;
      error.hidden = !issue;
    }
    field.toggleAttribute('invalid', Boolean(issue));
    input.toggleAttribute('data-invalid', Boolean(issue));
  }

  function readPatch() {
    /** @type {Patch['set']} */ const set = {};
    const extra = collection?.read();
    Object.assign(set, extra?.set);
    let issues = extra?.issues ?? 0;
    for (const draft of active?.fields ?? []) {
      const { input, key, baseline } = draft;
      const value = inputWords(key, input.value);
      const changed = editable(draft) && value !== baseline;
      const issue = changed ? fieldIssue(key, value) || anchors.issue(key, value) : '';
      showIssue(draft, issue);
      if (issue) issues++;
      else if (changed && patchValue(key, value) !== patchValue(key, baseline))
        Object.assign(set, patchSet(current, key, value));
    }
    if (typeof set.src === 'string' && imageIssue) {
      const issue = imageIssue({ op: 'patch-block', id, set });
      showIssue(active.fields.find(({ key }) => key === 'src'), issue);
      if (issue) issues++;
    }
    return { set, issues };
  }

  function refresh() {
    const { set, issues } = readPatch();
    const message = issues === 1 ? 'Fix the marked field before applying.' : 'Fix the marked fields before applying.';
    const notice = [...drafts.values()].at(-1)?.notice;
    const status = [issues && message, notice].filter(Boolean).join(' ');
    if (summary.textContent !== status) summary.textContent = status;
    const ready = !locked && !composing.size && !issues && Object.keys(set).length > 0;
    apply.setDisabled(!ready);
    return { set, issues, ready };
  }

  function submit(explicit = false, { set, ready } = refresh()) {
    if (submitting || !ready) return false;
    submitting = true;
    const block = current;
    try {
      if (onPatch({ op: 'patch-block', id, set }, explicit) === false) return false;
      if (current === block) for (const draft of active?.fields ?? []) {
        if (editable(draft)) draft.baseline = inputWords(draft.key, draft.input.value);
      }
      return true;
    } finally { submitting = false; }
  }

  function leave() {
    const change = refresh();
    const { set, issues } = change;
    if ((!issues && !Object.keys(set).length && !composing.size) || submit(false, change)) return;
    const notice = unappliedNotice(active?.node ?? collection?.node, current, composing.size > 0, collection);
    const values = new Map(active?.fields.filter(editable)
      .filter(({ input, key, baseline }) => inputWords(key, input.value) !== baseline)
      .map(({ key, input }) => [key, input.value]));
    drafts.set(id, {
      kind: inspectorKind(current), values, collection, notice,
    });
  }

  const apply = createChromeButton(doc, 'Apply', () => submit(true));
  apply.slot.addEventListener('mousedown', (event) => event.preventDefault());
  const actions = doc.createElement('div');
  actions.dataset.slot = 'agility-block-actions';
  actions.append(apply.host);
  panel.append(actions);
  const remove = onDelete ? createChromeButton(doc, 'Delete block', onDelete) : null;
  const deleteNote = doc.createElement('p');
  if (remove) {
    remove.slot.dataset.variant = 'destructive';
    remove.host.setAttribute('focusable-when-disabled', '');
    deleteNote.id = `agility-delete-note-${++nextDeleteNoteId}`;
    actions.append(remove.host);
    actions.append(deleteNote);
  }

  const anchors = createAnchorTools(doc, panel, { page: linkPage, submit: () => !switching && submit() });
  const watchInput = watchInspectorInput({ composing, refresh, submit, canBlur: () => !switching && !submitting });
  const options = { refresh, submit: () => !switching && submit(), onShowBinding, watchInput };
  for (const { fields } of groups) {
    for (const { input } of fields) {
      input.addEventListener('input', refresh);
      watchInput(input);
    }
  }

  /** @param {{ block: Block | null, readOnly?: boolean, onlyBlock?: boolean, cancel?: boolean,
   fields?: import('../model/bound-display.js').FieldTitles }} state
   @param {ReadonlySet<string>} [available] */
  function sync({ block, readOnly = false, onlyBlock = false, fields, cancel }, available, selectionChanged = true) {
    if (switching || (cancel && composing.size)) return false;
    const kind = inspectorKind(block);
    const next = groups.find(({ type }) => type === kind);
    const changed = cancel || id !== block?.id || inspectorKind(current) !== kind;
    const saved = changed && !cancel && drafts.get(block?.id);
    const restore = saved && saved.kind === kind ? saved : undefined;
    if (changed) {
      switching = true;
      try {
        if (id && id !== block?.id && selectionChanged && (!available || available.has(id))) leave();
        if (!selectionChanged && !block) drafts.clear();
        composing.clear();
        collection?.node.remove();
        const factory = Object.hasOwn(factories, kind) && factories[kind];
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
    if (remove) {
      const reason = block ? blockDeleteLock(block, { readOnly, onlyBlock }) : '';
      remove.host.hidden = !block;
      remove.setDisabled(!block || Boolean(reason));
      deleteNote.hidden = !reason;
      deleteNote.textContent = reason;
      if (reason) remove.slot.setAttribute('aria-describedby', deleteNote.id);
      else remove.slot.removeAttribute('aria-describedby');
    }
    const field = boundField(block);
    const bound = boundSlots(block, active?.fields.map(({ key }) => slotKey(block, key)) ?? []);
    const shown = bound.size ? displayBlock(block, {}, fields) : block;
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
          draft.key === 'href' ? '. Unbind it to edit the URL here.' : undefined);
        draft.show?.setDisabled(!draft.bound || boundSource);
        if (draft.show) draft.show.host.hidden = !draft.bound || boundSource;
        if (changed || viewOnly || wasViewOnly || source !== draft.source) {
          draft.source = source;
          const singleLine = draft.input.getAttribute('data-slot') === 'input';
          draft.input.value = image?.value ?? (singleLine ? source.replace(/[\r\n]+/g, ' ') : source);
          draft.baseline = inputWords(draft.key, draft.input.value);
          if (!viewOnly && restoreValue !== undefined) draft.input.value = restoreValue;
        }
      }
    }
    anchors.sync(active ? block : null, locked);
    refresh();
    return true;
  }

  return { panel, sync };
}
