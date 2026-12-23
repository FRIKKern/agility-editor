import { itemDraft, writeItem } from '../core/block-content.js';
import { cleanWords, paragraphWords } from '../model/block-words.js';
import { boundField, displayBlock } from '../model/bound-display.js';
import { listLines, listOf } from '../model/list-items.js';
import { createChromeButton } from './button.js';
import { COLUMNS, inspectorField, inspectorGroup } from './inspector-field.js';
import { check, checked, listCheckbox } from './list-checkbox.js';
import { inspectorRows } from './inspector-rows.js';

/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {import('../model/bound-display.js').FieldTitles} FieldTitles */
/** @typedef {import('./inspector-field.js').InspectorOptions} InspectorOptions */
/** @typedef {import('./inspector-rows.js').Row & { draft: ReturnType<typeof itemDraft>, added: boolean,
 *   box: ReturnType<typeof inspectorField>, done: ReturnType<typeof listCheckbox> | null }} ItemRow */

/** @param {Document} doc @param {InspectorOptions} options */
export function createListInspector(doc, options) {
  const { refresh } = options;
  const { node, stack } = inspectorGroup(doc, 'list');
  const binding = inspectorField(doc, 'bound-items', 'Items', options, { multiline: true, binding: true });
  const ordered = listCheckbox(doc, 'Ordered', refresh);
  const start = inspectorField(doc, 'list-start', 'Start number', options, { type: 'number' });
  const region = doc.createElement('div');
  const items = region.appendChild(doc.createElement('div'));
  items.style.cssText = `${COLUMNS};gap:calc(var(--ui-spacing)*4)`;
  const add = createChromeButton(doc, 'Add item', () => addAfter(rows.length - 1));
  add.slot.dataset.variant = 'outline';
  add.slot.style.justifySelf = 'start';
  // Blank items never block Apply: the note says which are left out, then how many were dropped.
  const note = doc.createElement('p');
  note.dataset.slot = 'agility-list-note';
  note.setAttribute('aria-live', 'polite');
  note.style.cssText = 'margin:0;color:var(--ui-foreground)';
  note.hidden = true;
  stack.append(binding.field, ordered, start.field, region, note, add.host);
  /** @type {ReturnType<typeof inspectorRows<ItemRow>>} */
  const rows = inspectorRows(doc, { node, items, add, note, noun: 'item', whole: 'list', typing: '[name=list-item]',
    options, make: () => makeRow('', list.task, true), blank: (row) => words(row).empty, controls,
    locked: () => locked });
  const { addAfter } = rows;
  /** @type {unknown[]} */ let stored = [];
  /** @type {ReturnType<typeof listOf>} */ let list = null;
  let source = '', shape = '', bound = '', locked = true;
  let storedJson = '', pendingJson = '';
  /** @type {import('./block-inspector-kept.js').Written[]} */ let written = [];

  /** @param {ReturnType<typeof makeRow>} row */
  function words(row) {
    const { box, draft } = row;
    const text = draft.rich ? draft.text : cleanWords(box.input.value);
    return { text, empty: !text && !draft.lists.length };
  }

  /** @param {unknown} value @param {boolean} task @returns {ItemRow} */
  function makeRow(value, task, added = false) {
    const draft = itemDraft(value);
    const node = doc.createElement('div');
    const box = inspectorField(doc, 'list-item', 'Item', options);
    const input = /** @type {HTMLInputElement} */ (box.input);
    input.value = draft.text;
    const done = task ? listCheckbox(doc, 'Completed', refresh) : null;
    if (done) check(done, draft.checked);
    node.append(box.field);
    if (done) node.append(done);
    for (const nested of draft.lists) {
      for (const { indent, marker, text } of listLines(nested, 1)) {
        const line = doc.createElement('p');
        line.style.cssText = `margin:0;padding-inline-start:${indent}em`;
        line.textContent = `${marker} ${text}`;
        node.append(line);
      }
    }
    const row = { draft, node, box, done, added, label: '' };
    rows.actions(row);
    rows.onEnter(row, input);
    return row;
  }

  function controls() {
    binding.field.hidden = !bound;
    ordered.hidden = start.field.hidden = region.hidden = add.host.hidden = Boolean(bound);
    const disabled = locked || Boolean(bound);
    ordered.toggleAttribute('read-only', disabled);
    start.lock(disabled || !checked(ordered));
    rows.hold(disabled);
    for (const { box, done, draft } of rows.all) {
      box.lock(disabled, '', undefined, draft.rich ? 'Rich text is view-only here.' : '');
      done?.toggleAttribute('read-only', disabled);
    }
  }

  /** @param {Block | null} block @param {boolean} readOnly @param {FieldTitles} fields */
  function sync(block, readOnly, fields) {
    locked = readOnly;
    bound = boundField(block);
    const shown = bound ? paragraphWords({ ...displayBlock(block, {}, fields), type: 'paragraph' }) ?? '' : '';
    list = listOf(block);
    const now = JSON.stringify([block?.id, bound, shown, block?.items, block?.ordered, block?.start, block?.task]);
    if (now !== source) {
      source = now;
      const items = Array.isArray(block?.items) ? block.items : [];
      const frame = JSON.stringify([block?.id, bound, shown, block?.task]);
      const itemsJson = JSON.stringify(items);
      // Redrawing would drop focus, so rows are rebuilt only for another list or a change from elsewhere.
      if (frame !== shape || (itemsJson !== storedJson && itemsJson !== pendingJson)) {
        rows.all = list ? items.map((item) => makeRow(item, list.task)) : [];
        binding.input.value = shown;
        rows.draw();
      } else if (itemsJson !== storedJson) {
        let kept = 0;
        rows.adopt((row) => { Object.assign(row, { draft: itemDraft(items[kept++]), added: false }); });
      }
      [shape, stored, storedJson] = [frame, items, itemsJson];
      check(ordered, list?.ordered ?? false);
      start.input.value = String(list?.start ?? 1);
    }
    rows.landed();
    binding.lock(true, bound, fields);
    controls();
  }

  function read() {
    /** @type {Record<string, unknown>} */ const set = {};
    if (!list) return { set, issues: 0 };
    const numbered = checked(ordered);
    start.lock(locked || !numbered);
    const first = Number(start.input.value);
    const invalid = !locked && numbered && (!start.input.value || !Number.isSafeInteger(first));
    let issues = start.issue(invalid ? 'Enter a whole start number.' : '');
    if (numbered !== list.ordered) set.ordered = numbered;
    if (numbered && !invalid && first !== list.start) set.start = first;
    let numberedItems = 0;
    /** @type {string[]} */ const left = [];
    /** @type {unknown[]} */ const values = [];
    written = [];
    for (const row of rows.all) {
      const { box, done, draft } = row;
      const { text, empty } = words(row);
      const label = empty ? `Blank item ${left.length + 1}` : `Item ${++numberedItems}`;
      if (rows.call(row, label)) {
        box.nameField(label);
        done?.setAttribute('aria-label', `${label} completed`);
      }
      const complete = done ? checked(done) : draft.checked;
      // A blank item is left out; an item that keeps a sublist still needs its own words.
      const unworded = !locked && !empty && !text && text !== draft.text;
      issues += box.issue(unworded ? 'Enter item text or remove this item.' : '');
      if (text && (row.added || text !== draft.text)) {
        written.push({ label, words: text });
      }
      if (empty) left.push(label);
      else values.push(writeItem(draft, text, complete));
    }
    if (locked) return { set: {}, issues: 0 };
    const kept = stored.filter((item) => { const { text, lists } = itemDraft(item); return text || lists.length; });
    const valuesJson = JSON.stringify(values);
    if (valuesJson !== JSON.stringify(kept)) set.items = values;
    pendingJson = set.items ? valuesJson : '';
    rows.say(left, Boolean(set.items));
    return { set, issues };
  }

  return { node, sync, read, edited: () => written[0]?.label ?? '', written: () => written };
}
