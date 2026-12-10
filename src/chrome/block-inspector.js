import {
  BODY, blockDeleteLock, fieldIssue, fieldSource, patchSet, patchValue, slotKey,
} from '../core/block-content.js';
import { cleanWords, isRichBody, isRichParagraph } from '../model/block-words.js';
import { boundField, boundSlots, displayBlock } from '../model/bound-display.js';
import { embeddedImageWords } from '../model/embedded-image.js';
import { safePageUrl } from '../model/page-url.js';
import { createChromeButton } from './button.js';
import { MARKUP } from './block-inspector-markup.js';
import { createFormInspector } from './form-inspector.js';
import { bindingNote, setReadOnly } from './inspector-field.js';
import { createListInspector } from './list-inspector.js';

/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {{ op: 'patch-block', id: string, set: Record<string, unknown> }} Patch */

// An image saved in the page shows as its description (embedded-image.js), never its data URL, until Replace image.
const EMBEDDED_NOTE = 'Saved inside the page. Replace it with a URL or an image data URL.';
const embeddedNote = (source) => safePageUrl(source, true) ? EMBEDDED_NOTE
  : "This embedded image can't be shown. Replace it with a URL or a supported image data URL.";
const inputWords = (key, value) => key === 'src' || key === 'href' || key === 'level'
  ? value : cleanWords(value, key === 'text' || BODY.has(key));
let nextDeleteNoteId = 0;

/**
 * `onShowBinding` moves focus to the binding panel's control for the bound field; without it, no button shows.
 * @param {Document} doc @param {{ onPatch: (patch: Patch) => void, onShowBinding?: () => void,
 *   onDelete?: () => void, imageIssue?: (patch: Patch) => string }} options
 */
export function createBlockInspector(doc, { onPatch, onShowBinding, onDelete, imageIssue }) {
  const parsed = new DOMParser().parseFromString(MARKUP, 'text/html');
  const panel = /** @type {HTMLElement} */ (doc.importNode(parsed.body.firstElementChild, true));
  const empty = /** @type {HTMLElement} */ (panel.querySelector('[data-slot="agility-block-empty"]'));
  const summary = /** @type {HTMLElement} */ (panel.querySelector('[data-slot="agility-block-errors"]'));
  const groups = [...panel.querySelectorAll('div[data-block-type]')].map((node) => ({
    node: /** @type {HTMLDivElement} */ (node),
    type: node.getAttribute('data-block-type'),
    fields: [...node.querySelectorAll('ui-field')].map((/** @type {HTMLElement} */ field) => {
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
      const replace = key === 'src' ? createChromeButton(doc, 'Replace image', () => replaceImage(draft)) : null;
      const cancel = replace && createChromeButton(doc, 'Cancel', () => replaceImage(draft, false));
      if (replace) {
        const row = doc.createElement('div');
        for (const button of [replace, cancel]) {
          Object.assign(button.slot.dataset, { variant: 'ghost', size: 'sm' });
          button.host.hidden = true;
          row.append(button.host);
        }
        field.append(row);
        field.addEventListener('keydown', (event) => {
          if (event.key !== 'Escape' || event.isComposing || !draft.replacing) return;
          event.preventDefault();
          event.stopPropagation();
          replaceImage(draft, false);
        });
      }
      const draft = { field, input, error, note, hint, show, replace, cancel, key, bound: false, rich: false,
        embedded: false, replacing: false, source: '', baseline: '' };
      return draft;
    }),
  }));

  /** @type {string | undefined} */ let id;
  /** @type {Block | null} */ let current = null;
  /** @type {typeof groups[number] | undefined} */ let active;
  let locked = true;
  const refresh = () => apply.setDisabled(!readPatch());
  const options = { refresh, onShowBinding };
  const factories = { list: createListInspector, form: createFormInspector };
  /** @type {Map<string, ReturnType<typeof createListInspector | typeof createFormInspector>>} */
  const editors = new Map();
  /** @type {ReturnType<typeof createListInspector | typeof createFormInspector> | undefined} */ let collection;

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
      const { input, key, bound, rich, embedded, baseline } = draft;
      const value = inputWords(key, input.value);
      const changed = !bound && !rich && !embedded && value !== baseline;
      const issue = changed ? fieldIssue(key, value) : '';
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
    const message = issues === 1 ? 'Fix the marked field before applying.' : 'Fix the marked fields before applying.';
    const status = issues ? message : '';
    if (summary.textContent !== status) summary.textContent = status;
    if (!locked && !issues && Object.keys(set).length) return set;
    return null;
  }

  function imageButtons(draft) {
    if (!draft.replace) return;
    draft.replace.host.hidden = !draft.embedded;
    draft.replace.setDisabled(locked || !draft.embedded);
    draft.cancel.host.hidden = !draft.replacing;
    draft.cancel.setDisabled(!draft.replacing);
  }

  /** Toggles between the stored image description and an empty replacement field. @param {any} draft */
  function replaceImage(draft, replacing = true) {
    const words = replacing ? '' : embeddedImageWords(draft.source);
    Object.assign(draft, { embedded: Boolean(words), replacing, baseline: words });
    draft.input.value = words;
    setReadOnly(draft.input, locked || !replacing, !replacing);
    bindingNote(draft.note, '', [], replacing ? draft.hint : embeddedNote(draft.source));
    imageButtons(draft);
    const focus = replacing ? draft.input : draft.replace.slot;
    focus.focus();
    refresh();
  }

  function submit() {
    const set = readPatch();
    apply.setDisabled(!set);
    if (set) onPatch({ op: 'patch-block', id, set });
  }

  const apply = createChromeButton(doc, 'Apply', submit);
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
    panel.append(deleteNote);
  }

  for (const { fields } of groups) {
    for (const { input, key } of fields) {
      input.addEventListener('input', refresh);
      if (key !== 'href') continue;
      const textarea = /** @type {HTMLTextAreaElement} */ (input);
      textarea.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter' || event.isComposing) return;
        event.preventDefault();
        submit();
      });
    }
  }

  /** @param {{ block: Block | null, readOnly?: boolean, onlyBlock?: boolean,
   fields?: import('../model/bound-display.js').FieldTitles }} state */
  function sync({ block, readOnly = false, onlyBlock = false, fields }) {
    // patch-block edits an image block as a figure; a metric callout names its parts Figure and Label.
    const kind = block?.type === 'image' ? 'figure'
      : block?.type === 'callout' && block.tone === 'metric' ? 'metric' : block?.type;
    const next = groups.find(({ type }) => type === kind);
    const changed = id !== block?.id || active !== next;
    id = block?.id;
    current = block;
    active = next;
    if (Object.hasOwn(factories, kind) && !editors.has(kind)) {
      const editor = factories[kind](doc, options);
      summary.before(editor.node);
      editors.set(kind, editor);
    }
    collection = editors.get(kind);
    locked = readOnly || !(active || collection);
    empty.hidden = Boolean(active || collection);
    for (const editor of editors.values()) {
      editor.node.hidden = editor !== collection;
      editor.sync(editor === collection ? block : null, locked, fields);
    }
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
        const wasViewOnly = draft.bound || draft.rich || draft.embedded;
        const boundSource = draft.key === 'src' && Boolean(field);
        draft.field.toggleAttribute('hidden', boundSource);
        draft.bound = visible && (boundSource || bound.has(slotKey(block, draft.key)));
        draft.rich = visible && ((draft.key === 'text' && rich) || (BODY.has(draft.key) && richBody));
        const source = visible ? fieldSource(draft.bound ? shown : block, draft.key) : '';
        if (changed || locked || draft.bound || source !== draft.source) draft.replacing = false;
        const words = draft.key === 'src' && !draft.bound && !draft.replacing ? embeddedImageWords(source) : '';
        draft.embedded = Boolean(words);
        const viewOnly = draft.bound || draft.rich || draft.embedded;
        setReadOnly(draft.input, locked || !visible || viewOnly, viewOnly);
        if (draft.note) bindingNote(draft.note, draft.bound ? field : '', fields,
          draft.rich ? 'Rich text is view-only here.' : words ? embeddedNote(source) : draft.hint,
          draft.key === 'href' ? '. Unbind it to edit the URL here.' : undefined);
        draft.show?.setDisabled(!draft.bound || boundSource);
        if (draft.show) draft.show.host.hidden = !draft.bound || boundSource;
        imageButtons(draft);
        if (changed || viewOnly || wasViewOnly || source !== draft.source) {
          draft.source = source;
          const singleLine = draft.input.getAttribute('data-slot') === 'input';
          draft.input.value = words || (singleLine ? source.replace(/[\r\n]+/g, ' ') : source);
          draft.baseline = inputWords(draft.key, draft.input.value);
        }
      }
    }
    apply.setDisabled(!readPatch());
  }

  return { panel, sync };
}
