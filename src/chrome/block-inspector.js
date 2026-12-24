import { fieldIssue, fieldSource, patchSet, patchValue, slotKey, wordsLocked } from '../core/block-content.js';
import { createAnchorTools } from './block-inspector-anchor.js';
import { createChromeButton } from './button.js';
import { COLLECTIONS } from './block-inspector-collections.js';
import { createDelete } from './block-inspector-delete.js';
import { inspectorFields } from './block-inspector-fields.js';
import { createInspectorImage, picturePlace } from './block-inspector-image.js';
import { reveal, revealIssues, showIssue, watchInspectorInput } from './block-inspector-input.js';
import { keptWords, unapplied } from './block-inspector-kept.js';
import { inspectorKind, MARKUP } from './block-inspector-markup.js';
import { editable, inputWords, oneChange, orOwnWords } from './block-inspector-one.js';
import { bindingNote, inspectorBinding, setReadOnly } from './inspector-field.js';
import { LOCKED } from './save-lock.js';

/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {{ op: 'patch-block', id: string, set: Record<string, unknown> }} Patch */

/**
 * @param {Document} doc @param {{ onPatch: (patch: Patch, explicit: boolean) => unknown, onShowBinding?: () => void,
 *   onDelete?: () => void, imageIssue?: (patch: Patch) => string,
 *   onReplace?: (patch: Patch, on: Record<string, unknown>) => () => void,
 *   linkPage?: () => import('./block-inspector-anchor.js').LinkPage }} options
 */
export function createBlockInspector(doc, { onPatch, onShowBinding, onDelete, imageIssue, onReplace, linkPage }) {
  const parsed = new DOMParser().parseFromString(MARKUP, 'text/html');
  const panel = /** @type {HTMLElement} */ (doc.importNode(parsed.body.firstElementChild, true));
  const empty = /** @type {HTMLElement} */ (panel.querySelector('[data-slot="agility-block-empty"]'));
  const summary = /** @type {HTMLElement} */ (panel.querySelector('[data-slot="agility-block-errors"]'));
  const composing = new Set();
  const place = picturePlace({ onPatch, imageIssue, linkPage }, () => current);
  const groups = inspectorFields(doc, panel, onShowBinding,
    (draft) => createInspectorImage(doc, draft, refresh, () => locked, composing, place));

  /** @type {string | undefined} */ let id;
  /** @type {Block | null} */ let current = null;
  /** @type {typeof groups[number] | undefined} */ let active;
  let locked = true, switching = false;
  /** What is being applied. @type {import('./block-inspector-one.js').Draft[] | null} */ let submitting = null;
  /** Each part of the block as it was when the author began. @type {Record<string, unknown>} */
  let on = {};
  /** @type {import('./block-inspector-kept.js').Collection | undefined} */ let collection;
  const kept = keptWords(place), { drafts } = kept;

  function readPatch() {
    /** @type {Patch['set']} */ const set = {};
    const extra = collection?.read();
    Object.assign(set, extra?.set);
    let issues = extra?.issues ?? 0, marked = issues;
    const mine = new Set(extra?.mine);
    for (const draft of active?.fields ?? []) {
      const { input, key, baseline } = draft;
      const value = inputWords(key, input.value);
      const changed = editable(draft) && value !== baseline;
      const issue = changed ? fieldIssue(key, value) || anchors.issue(key, value) : '';
      marked += showIssue(draft, issue);
      const own = changed ? patchSet(current, key, value) : {};
      for (const part of Object.keys(own)) mine.add(part);
      if (issue) issues++;
      else if (changed && patchValue(key, value) !== patchValue(key, baseline)) Object.assign(set, own);
    }
    on = { ...current, ...Object.fromEntries([...mine].map((part) => [part, on[part]])) };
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
    const some = Object.keys(set).length > 0;
    const status = [locked && (issues || some) && LOCKED, marked && message, notice].filter(Boolean).join(' ');
    if (summary.textContent !== status) summary.textContent = status;
    const ready = !locked && !composing.size && !issues && some;
    apply.setDisabled(!ready);
    return { set, issues, ready };
  }

  /** @param {Element} [input] the field it is about, which the closed line takes on its own */
  function submit(explicit = false, { set, ready } = refresh(), input = undefined) {
    const own = active?.fields ?? [];
    const change = ready ? { drafts: own, set } : !locked && !composing.size && oneChange(own, input, current);
    if (submitting || !change) return false;
    if (!id) return false; // it is deleted
    submitting = [...change.drafts];
    const block = current, patch = /** @type {Patch} */ ({ op: 'patch-block', id, set: change.set });
    try {
      const replaced = onReplace?.(patch, on);
      if (place.onPatch(patch, explicit) === false) return false;
      if (current === block) for (const draft of change.drafts) {
        if (editable(draft)) draft.baseline = inputWords(draft.key, draft.input.value);
      }
      replaced?.();
      return true;
    } finally { submitting = null; }
  }

  /** What isn't in the page, and why. */
  function unfinished({ set, issues } = refresh()) {
    if (!id || (!issues && !Object.keys(set).length && !composing.size)) return null;
    return unapplied(active?.node ?? collection?.node, current, composing.size > 0, collection);
  }

  /** Applies what stands in the fields. @returns what couldn't be, and why */
  function finish() {
    const change = refresh();
    return submit(false, change) ? null : unfinished(change);
  }

  function leave(left = finish()) {
    if (left) kept.keep(current, left, active?.fields ?? [], collection, on);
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

  /** @param {{ block: Block | null, readOnly?: boolean, onlyBlock?: boolean,
   fields?: import('../model/bound-display.js').FieldTitles, values?: object }} state
   @param {ReadonlySet<string>} [available] */
  function sync({ block, readOnly = false, onlyBlock = false, fields, values }, available, selectionChanged = true) {
    if (switching) return false;
    const kind = inspectorKind(block);
    const next = groups.find(({ type }) => type === kind);
    const changed = drafts.has(block?.id) || id !== block?.id || inspectorKind(current) !== kind;
    const saved = changed && drafts.get(block?.id);
    const restore = saved && saved.kind === kind ? saved : undefined;
    if (changed) {
      switching = true;
      try {
        if (id && id !== block?.id && selectionChanged && (!available || available.has(id))) leave();
        composing.clear();
        collection?.node.remove();
        const factory = Object.hasOwn(COLLECTIONS, kind) && COLLECTIONS[kind];
        collection = restore?.collection ?? (factory ? factory(doc, options) : undefined);
        if (collection) {
          collection.node.hidden = false;
          summary.before(collection.node);
        }
        drafts.delete(block?.id);
        on = restore?.on ?? {};
      } finally { switching = false; }
    }
    id = block?.id;
    current = block;
    kept.tidy(available);
    active = next;
    locked = readOnly || !(active || collection);
    empty.hidden = Boolean(active || collection);
    apply.host.hidden = !(active || collection);
    actions.hidden = apply.host.hidden && !(remove && block);
    collection?.sync(block, locked, fields);
    remove?.sync(block, { readOnly, onlyBlock });
    const keys = active?.fields.map(({ key }) => slotKey(block, key)) ?? [];
    const { field, bound, shown } = inspectorBinding(block, keys, fields, values);
    for (const group of groups) {
      const visible = group === active;
      group.node.hidden = !visible;
      for (const draft of group.fields) {
        const wasViewOnly = !editable(draft), words = draft.input.value;
        // They stay when the block is changed otherwise. Applied, they replace it.
        const writes = visible && !changed && !wasViewOnly && !submitting?.includes(draft)
          && inputWords(draft.key, words) !== draft.baseline;
        const boundSource = draft.key === 'src' && Boolean(field);
        draft.field.toggleAttribute('hidden', boundSource);
        draft.bound = visible && (boundSource || bound.has(slotKey(block, draft.key)));
        draft.rich = visible && wordsLocked(block, draft.key);
        const source = visible ? fieldSource(draft.bound ? shown : block, draft.key) : '';
        const older = draft.key === 'src' && place.came(id, on.src);
        const own = older || !visible ? undefined : writes ? words : restore?.values.get(draft.key);
        const image = draft.image?.sync(source, changed || source !== draft.source, own !== undefined);
        const viewOnly = !editable(draft);
        setReadOnly(draft.input, locked || !visible || viewOnly, viewOnly);
        if (draft.note) bindingNote(draft.note, draft.bound ? field : '', fields,
          draft.rich ? 'Rich text is view-only here.' : image?.hint ?? draft.hint,
          draft.key === 'href' ? '. Stop filling this block to edit the URL here.' : undefined);
        draft.show?.setDisabled(!draft.bound || boundSource);
        if (draft.show) draft.show.host.hidden = !draft.bound || boundSource;
        if (changed || viewOnly || wasViewOnly || source !== draft.source) {
          draft.source = source;
          const flat = draft.input.dataset.slot === 'input';
          const stored = image?.value ?? source.replace(flat ? /[\r\n]+/g : /\r\n?/g, flat ? ' ' : '\n');
          const base = inputWords(draft.key, stored);
          const keeps = !viewOnly && own !== undefined && inputWords(draft.key, own) !== base;
          if (!keeps || !writes) draft.input.value = keeps ? own : stored;
          draft.baseline = keeps ? base : inputWords(draft.key, draft.input.value);
          // The words come back with the reason they were kept for.
          if (keeps && !writes) reveal(draft.input);
        }
      }
    }
    anchors.sync(active ? block : null, locked);
    refresh();
    return true;
  }

  return { panel, sync, submit, finish, unfinished, readPatch,
    giveBack: kept.giveBack,
    /** Puts aside what isn't in the page. @param {Parameters<typeof kept.letGo>[0]} gone */
    letGo(gone) {
      const left = submitting ? null : unfinished();
      if (left) leave(left);
      const lost = kept.letGo(gone);
      if (left && !drafts.delete(id)) id = undefined;
      return lost;
    },
    /** Another page is put in. */
    forget() { drafts.clear(); id = undefined; },
    /** Escape: the words go in before the block gets the focus. What can't go in stays.
     * @param {Element} input @returns {boolean} false: a letter is being composed */
    escape(input) {
      if (composing.size) return false;
      orOwnWords(active?.fields ?? [], input, refresh, collection);
      submit(false, refresh(), input);
      return true;
    } };
}
