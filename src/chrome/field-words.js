// The words of the field a block is filled from, in a box of their own under the line that names it: the one place to
// write them, whichever block shows them. The box says first how many other blocks a change reaches. Block content's
// Show document field and Enter or a double-click on the canvas lead here; a paragraph also opens in place.
import { fieldIssue } from '../core/block-content.js';
import { cleanWords } from '../model/block-words.js';
import { shortFieldTitle } from '../model/bound-display.js';
import { paragraphRuns, portableParagraph } from '../model/paragraph-runs.js';
import { revise } from '../ops/paragraph-edit.js';
import { createChromeButton } from './button.js';
import { fillTypes, modeOf } from './filled-block.js';
import { inspectorField, setReadOnly } from './inspector-field.js';

/** @typedef {import('../model/paragraph-runs.js').Run} Run */
/** @typedef {{ id: string, name: string, title: string, link: boolean, lines: boolean, others: number,
 *   source: string, fallback: string, runs?: Run[], closed?: boolean }} Words */

const EMPTY_WORDS = 'Write some words, or press Stop filling this block.';
const CLOSED = 'These words have formatting that can’t be changed here.';

/** What the box says under itself. @param {Words} words */
export function wordsNote({ title, link, others, source, fallback }) {
  const reach = others > 1 ? `${others} other blocks` : 'one other block';
  if (!source) {
    const start = [link ? 'Paste the link here.' : 'Write the words here.'];
    if (fallback) start.push(`Until then this block shows “${fallback}”.`);
    if (others) start.push(`${link ? 'It works' : 'They show'} in this block and in ${reach}.`);
    if (start.length < 2) start.push('Readers don’t see this block until you do.');
    return start.join(' ');
  }
  const what = link ? 'this link' : 'these words';
  return others ? `The field ${title} keeps ${what}. A change here also changes ${reach}.`
    : `The field ${title} keeps ${what}. Only this block ${link ? 'uses it' : 'shows them'}.`;
}

/** @param {import('./binding-mount.js').Editor} editor @param {HTMLElement} panel
 * @param {ReturnType<typeof import('./field-flow.js').fieldFlow>} flow
 * @param {import('../model/doc-fields.js').DocField[]} fields
 * @param {() => boolean} saving whether `readOnly` only stands for a save that ends */
export function mountFieldWords(editor, panel, flow, fields, saving) {
  const doc = panel.ownerDocument, root = doc.createElement('div');
  root.dataset.slot = 'agility-field-words';
  root.hidden = true;
  const box = inspectorField(doc, 'field-words', 'Words', { refresh }, { multiline: true });
  // The box narrows with the panel at large text, where a text box's own width would push the page sideways.
  box.field.style.gridTemplateColumns = 'minmax(0, 1fr)';
  root.style.gridTemplateColumns = 'minmax(0, 1fr)';
  root.style.justifyItems = 'start';
  root.style.overflowWrap = 'anywhere';
  box.field.style.maxInlineSize = '100%';
  for (const part of [root, box.field, box.input.parentElement, box.input]) part.style.minInlineSize = '0';
  box.input.style.inlineSize = '100%';
  box.input.style.boxSizing = 'border-box';
  const { input } = box, note = /** @type {HTMLElement} */ (box.field.querySelector('ui-field-description'));
  const save = createChromeButton(doc, 'Save words', () => { commit(); }, true);
  // The button takes the press before the box's own blur saves, so it stays on until it has done its work.
  save.slot.addEventListener('mousedown', (event) => event.preventDefault());
  save.host.style.cssText = 'display:inline-block;margin-block-start:calc(var(--ui-spacing)*2)';
  const closed = doc.createElement('p');
  closed.textContent = CLOSED;
  root.append(box.field, save.host, closed);
  panel.querySelector('[data-slot=agility-current-binding]')?.after(root);

  /** @type {Words | null} */ let now = null;
  /** Changes made while a save runs, by field: each waits its turn. @type {Map<string, { id: string, value: string }>} */
  const waiting = new Map();
  /** Words the box could not save when its block was left, by field. @type {Map<string, string>} */
  const kept = new Map();
  const dirty = () => Boolean(now && !now.closed && input.value !== now.source);

  /** @returns {Words | null} */
  function read() {
    const [id, other] = editor.selected, block = id && !other ? flow.target(id) : undefined;
    const name = block?.binding?.field, field = fields.find((each) => each.name === name);
    if (!block || !field || editor.accept || !fillTypes(block).includes(field.type)) return null;
    const mode = modeOf(field.type), live = flow.valueOf(field.name);
    if (!mode || mode === 'media') return null;
    const runs = mode !== 'rich' ? undefined : live == null ? [{ text: '' }] : paragraphRuns(live);
    const fallback = live == null ? block.binding.fallback ?? '' : '';
    const others = editor.section.blocks.filter((each) => each.binding?.field === field.name).length - 1;
    return { id: block.id, name: field.name, title: shortFieldTitle(field.name, fields), link: mode === 'link',
      lines: mode !== 'link' && block.type !== 'heading', others, fallback, runs,
      source: runs ? runs.map(({ text }) => text).join('') : typeof live === 'string' ? live : '',
      closed: mode === 'rich' ? !runs : live != null && typeof live !== 'string' };
  }

  /** @param {Words} words @param {string} value */
  const issue = (words, value) => words.link ? fieldIssue('href', value) : value ? '' : EMPTY_WORDS;
  /** @param {Words} words */
  const clean = (words, value = input.value) => words.link ? value.trim() : cleanWords(value, words.lines);

  /** @param {{ id: string, name: string }} words @param {string} value @returns {string} why it was not saved, or '' */
  function send({ id, name }, value) {
    if (editor.readOnly) {
      waiting.set(name, { id, value });
      return '';
    }
    waiting.delete(name);
    if (flow.target(id)?.binding?.field !== name) return 'This block is no longer filled from the field.';
    try {
      const live = flow.valueOf(name), rich = modeOf(fields.find((field) => field.name === name).type) === 'rich';
      // Formatting stays on the words around the change, read from what the field holds now.
      const runs = rich ? live == null ? [{ text: '' }] : paragraphRuns(live) : undefined;
      const next = runs ? portableParagraph(revise(runs, runs.map(({ text }) => text).join(''), value)) : value;
      if (!flow.edit(id, next)) return 'The editor refused the change.';
      kept.delete(name);
      return '';
    } catch (error) { return error.message; }
  }

  /** Once a save has ended, sends the next change that waited; its own save then holds back the rest. */
  function drain() {
    for (const [name, { id, value }] of [...waiting]) {
      if (editor.readOnly || editor.hasAttribute('draft-unsaved')) return;
      // Its block may have stopped showing the field since, and another still show it.
      const block = [flow.target(id), ...editor.section?.blocks ?? []].find((each) => each?.binding?.field === name);
      if (send({ id: block?.id ?? id, name }, value)) kept.set(name, value);
    }
  }

  function commit() {
    if (!now || !dirty()) return;
    const value = clean(now);
    let wrong = value === now.source ? '' : issue(now, value);
    if (!wrong) {
      input.value = value;
      if (dirty()) wrong = send(now, value);
    }
    box.issue(wrong);
    refresh();
  }

  function refresh() {
    if (now && box.field.hasAttribute('invalid')) box.issue(dirty() ? issue(now, clean(now)) : '');
    save.setDisabled(!dirty());
    // Leaving the page asks first while it holds words no save has (open-words.js says what the attribute means).
    root.setAttribute('data-agility-unsaved', String(dirty() || waiting.size + kept.size > 0));
  }

  function focus() {
    if (!now || now.closed) return false;
    setReadOnly(input, false, false);
    input.focus({ preventScroll: true });
    root.scrollIntoView?.({ block: 'center', behavior: 'instant' });
    return doc.activeElement === input;
  }

  function sync() {
    const next = read(), moved = next?.id !== now?.id || next?.name !== now?.name, unsaved = dirty();
    if (moved && now && unsaved) {
      const left = now, value = clean(now);
      now = null;
      if (issue(left, value) || send(left, value)) kept.set(left.name, value);
    }
    now = moved && unsaved ? read() : next;
    // A field that Undo or Reset took away takes its unsaved words with it.
    for (const held of [kept, waiting]) {
      for (const name of held.keys()) if (!fields.some((field) => field.name === name)) held.delete(name);
    }
    // After the shell has settled its controls: each change starts a save.
    if (waiting.size && !editor.readOnly) queueMicrotask(() => { drain(); refresh(); });
    root.hidden = !now;
    root.style.display = now ? 'grid' : 'none';
    if (!now) return refresh();
    box.field.toggleAttribute('hidden', Boolean(now.closed));
    save.host.hidden = Boolean(now.closed);
    closed.hidden = !now.closed;
    box.nameField(`${now.link ? 'Link' : 'Words'} in ${now.title}`);
    const said = wordsNote(now), action = now.link ? 'Save link' : 'Save words';
    if (note.textContent !== said) note.textContent = said;
    note.hidden = false;
    if (save.slot.textContent !== action) save.slot.textContent = action;
    save.host.setAttribute('aria-label', action);
    if (moved || !unsaved) {
      const shown = waiting.get(now.name)?.value ?? kept.get(now.name) ?? now.source;
      kept.delete(now.name);
      if (input.value !== shown) input.value = shown;
      box.issue('');
    }
    // While a save runs the author goes on writing: what they write waits for it.
    setReadOnly(input, editor.readOnly && !saving() && doc.activeElement !== input && !dirty(), false);
    refresh();
  }

  input.addEventListener('blur', commit);
  input.addEventListener('keydown', (/** @type {KeyboardEvent} */ event) => {
    if (event.isComposing || event.keyCode === 229 || !now) return;
    if (event.key === 'Enter' && (!now.lines || event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      commit();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      input.value = now.source;
      refresh();
      /** @type {any} */ (editor).focusBlock?.(now.id);
    }
  });
  // Enter on a filled block goes to its words. A paragraph opens in place (paragraph-editor.js).
  const request = (/** @type {CustomEvent} */ event) => {
    const id = event.detail?.id;
    if (!now || now.closed || id !== now.id || flow.prose(flow.target(id)) || !focus()) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  editor.addEventListener('bp-agility:edit-block', request, true);
  // So does a double-click. The canvas opens a text box where a block has words of its own and leaves a filled one be,
  // so this asks as Enter does. A press captures the pointer, so the event can name the canvas: look under the pointer.
  const pressed = (/** @type {MouseEvent} */ event) => {
    const canvas = editor.querySelector('[data-slot=agility-canvas]'), Element = doc.defaultView?.HTMLElement;
    const at = event.target === canvas ? doc.elementFromPoint?.(event.clientX, event.clientY) : event.target;
    if (event.defaultPrevented || !Element || !(at instanceof Element) || !canvas?.contains(at)
      || at.closest('[data-resize], textarea, input, ui-button')) return;
    const node = /** @type {HTMLElement | null} */ (at.closest('[data-block-id]')), id = node?.dataset.blockId;
    if (!now || id !== now.id || editor.selected.length !== 1) return;
    const ask = new doc.defaultView.CustomEvent('bp-agility:edit-block', { bubbles: true, cancelable: true,
      detail: { id, label: node.getAttribute('aria-label') ?? '' } });
    if (!node.dispatchEvent(ask)) event.preventDefault();
  };
  editor.addEventListener('dblclick', pressed);
  return {
    sync, focus,
    /** Whether the selected block is filled from a field with nothing in it. */
    get empty() { return Boolean(now && !now.closed && !now.source && !now.fallback); },
    destroy() {
      editor.removeEventListener('bp-agility:edit-block', request, true);
      editor.removeEventListener('dblclick', pressed);
    },
  };
}
