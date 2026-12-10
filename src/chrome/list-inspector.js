import { itemDraft, writeItem } from '../core/block-content.js';
import { cleanWords, paragraphWords } from '../model/block-words.js';
import { boundField, displayBlock } from '../model/bound-display.js';
import { listLines, listOf } from '../model/list-items.js';
import { createChromeButton } from './button.js';
import { inspectorField, inspectorGroup } from './inspector-field.js';
import { check, checked, listCheckbox } from './list-checkbox.js';

/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {import('../model/bound-display.js').FieldTitles} FieldTitles */
/** @typedef {import('./inspector-field.js').InspectorOptions} InspectorOptions */

const PANEL = '[data-slot=agility-block-inspector]';
const blanks = (/** @type {number} */ n) => n === 1 ? '1 blank item' : `${n} blank items`;

/** @param {Document} doc @param {InspectorOptions} options */
export function createListInspector(doc, options) {
  const { refresh, submit = () => false } = options;
  const { node, stack } = inspectorGroup(doc, 'list');
  const binding = inspectorField(doc, 'bound-items', 'Items', options, { multiline: true, binding: true });
  const ordered = listCheckbox(doc, 'Ordered', refresh);
  const start = inspectorField(doc, 'list-start', 'Start number', options, { type: 'number' });
  const region = doc.createElement('div');
  const items = region.appendChild(doc.createElement('div'));
  items.style.cssText = 'display:grid;gap:var(--agility-gap-m, calc(var(--ui-spacing)*4))';
  const add = createChromeButton(doc, 'Add item', () => addAfter(rows.length - 1));
  Object.assign(add.slot.dataset, { variant: 'outline', size: 'sm' });
  // Blank items never block Apply: the note says which are left out, then how many were dropped.
  const note = doc.createElement('p');
  note.dataset.slot = 'agility-list-note';
  note.setAttribute('aria-live', 'polite');
  note.style.cssText = 'margin:0;color:var(--ui-muted-foreground)';
  note.hidden = true;
  stack.append(binding.field, ordered, start.field, region, note, add.host);
  /** @type {ReturnType<typeof makeRow>[]} */ let rows = [];
  /** @type {unknown[]} */ let stored = [];
  /** @type {ReturnType<typeof listOf>} */ let list = null;
  let source = '', shape = '', bound = '', locked = true, drawing = false;
  let storedJson = '', pendingJson = '', dropped = '', edited = '';
  /** @type {Element | null} */ let next = null;

  /** @type {Element | null} */ let held = null;
  // A pointer press from an item onto a row action applies after its click: applying on mousedown redraws the
  // canvas above, which can move the action out from under the pointer before the click lands.
  node.addEventListener('pointerdown', (event) => {
    held?.removeAttribute('data-inspector-hold');
    const control = /** @type {Element} */ (event.target).closest('ui-button, ui-checkbox');
    held = control && doc.activeElement?.matches('[name=list-item]') ? control : null;
    held?.setAttribute('data-inspector-hold', '');
  }, true);
  node.addEventListener('click', () => {
    if (!held) return;
    held.removeAttribute('data-inspector-hold');
    held = null;
    submit();
  });
  // An apply from a field's blur runs before focus lands, so remember where focus is going.
  node.addEventListener('blur', (event) => { next = /** @type {Element | null} */ (event.relatedTarget); }, true);
  // Leaving the inspector from a row action or a checkbox applies the draft, as leaving a field does.
  node.addEventListener('focusout', (event) => {
    const target = /** @type {Element} */ (event.target);
    const to = /** @type {Element | null} */ (event.relatedTarget);
    if (drawing || locked || target.matches('input, textarea') || to?.closest(PANEL)) return;
    if (!node.contains(doc.activeElement)) submit();
  });

  /** @param {string} text */
  function say(text) {
    if (note.textContent !== text) note.textContent = text;
    note.hidden = !text;
  }

  /** @param {number} index */
  function addAfter(index) {
    const row = makeRow('', list.task, true);
    rows.splice(index + 1, 0, row);
    draw();
    row.box.input.focus();
    refresh();
  }

  /** @param {ReturnType<typeof makeRow>} row */
  function words(row) {
    const { box, draft } = row;
    const text = draft.rich ? draft.text : cleanWords(box.input.value);
    return { text, empty: !text && !draft.lists.length };
  }

  /** @param {unknown} value @param {boolean} task */
  function makeRow(value, task, added = false) {
    const draft = itemDraft(value);
    const node = doc.createElement('div');
    const box = inspectorField(doc, 'list-item', 'Item', options);
    const input = /** @type {HTMLInputElement} */ (box.input);
    input.value = draft.text;
    const done = task ? listCheckbox(doc, 'Completed', refresh) : null;
    if (done) check(done, draft.checked);
    const actions = doc.createElement('div');
    actions.style.cssText = 'display:flex;flex-wrap:wrap;gap:var(--agility-gap-s, calc(var(--ui-spacing)*2))';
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
    const up = createChromeButton(doc, 'Move up', () => move(-1));
    const down = createChromeButton(doc, 'Move down', () => move(1));
    const remove = createChromeButton(doc, 'Remove', () => move(0));
    for (const action of [up, down, remove]) {
      Object.assign(action.slot.dataset, { variant: 'ghost', size: 'sm' });
      actions.append(action.host);
    }
    node.append(actions);
    const row = { draft, node, box, done, up, down, remove, added, label: '' };
    // Enter applies the list, as it does in every inspector, then opens the next item.
    // Enter on a blank item drops it instead, so a run of items ends without leaving a blank behind.
    input.addEventListener('keydown', (event) => {
      if (event.defaultPrevented || event.key !== 'Enter' || event.isComposing || event.keyCode === 229
        || input.readOnly) return;
      event.preventDefault();
      if (!words(row).empty) {
        submit();
        addAfter(rows.indexOf(row));
        return;
      }
      const from = rows.indexOf(row);
      rows.splice(from, 1);
      (rows[from]?.box.input ?? add.slot).focus();
      node.remove();
      dropped = 'Removed the blank item.';
      controls();
      if (!submit()) refresh();
    });
    function move(/** @type {number} */ by) {
      const from = rows.indexOf(row);
      rows.splice(from, 1);
      if (by) rows.splice(from + by, 0, row);
      drawing = true;
      try { draw(); } finally { drawing = false; }
      if (by) {
        const [same, other] = by < 0 ? [up, down] : [down, up];
        (same.slot.hasAttribute('data-disabled') ? other.slot : same.slot).focus();
      } else {
        (rows[Math.min(from, rows.length - 1)]?.box.input ?? add.slot).focus();
      }
      refresh();
    }
    return row;
  }

  function controls() {
    binding.field.hidden = !bound;
    ordered.hidden = start.field.hidden = region.hidden = add.host.hidden = Boolean(bound);
    const disabled = locked || Boolean(bound);
    ordered.toggleAttribute('read-only', disabled);
    start.lock(disabled || !checked(ordered));
    add.setDisabled(disabled);
    rows.forEach(({ box, done, draft, up, down, remove }, i) => {
      box.lock(disabled, '', undefined, draft.rich ? 'Rich text is view-only here.' : '');
      done?.toggleAttribute('read-only', disabled);
      up.setDisabled(disabled || i === 0);
      down.setDisabled(disabled || i === rows.length - 1);
      remove.setDisabled(disabled);
    });
  }

  function draw() {
    items.replaceChildren(...rows.map((row) => row.node));
    controls();
  }

  /** The list this inspector just applied came back: keep the rows, focus and typing; drop blank rows.
   * @param {unknown[]} items */
  function adopt(items) {
    let kept = 0, gone = 0;
    rows = rows.filter((row) => {
      if (!words(row).empty) {
        Object.assign(row, { draft: itemDraft(items[kept++]), added: false });
        return true;
      }
      if (next && row.node.contains(next)) return true;
      row.node.remove();
      gone++;
      return false;
    });
    if (gone) dropped = `Dropped ${blanks(gone)} when the list was applied.`;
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
        rows = list ? items.map((item) => makeRow(item, list.task)) : [];
        dropped = '';
        binding.input.value = shown;
        draw();
      } else if (itemsJson !== storedJson) adopt(items);
      [shape, stored, storedJson] = [frame, items, itemsJson];
      check(ordered, list?.ordered ?? false);
      start.input.value = String(list?.start ?? 1);
    }
    next = null;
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
    edited = '';
    for (const row of rows) {
      const { box, done, draft, up, down, remove } = row;
      const { text, empty } = words(row);
      const label = empty ? `Blank item ${left.length + 1}` : `Item ${++numberedItems}`;
      if (row.label !== label) {
        row.label = label;
        box.nameField(label);
        done?.setAttribute('aria-label', `${label} completed`);
        for (const action of [up, down, remove]) {
          const name = `${action.slot.textContent} ${label.toLowerCase()}`;
          action.host.setAttribute('aria-label', name);
          action.slot.setAttribute('aria-label', name);
        }
      }
      const complete = done ? checked(done) : draft.checked;
      // A blank item is left out; an item that keeps a sublist still needs its own words.
      const unworded = !locked && !empty && !text && text !== draft.text;
      issues += box.issue(unworded ? 'Enter item text or remove this item.' : '');
      if (!edited && text && (row.added || text !== draft.text)) edited = label;
      if (empty) left.push(label);
      else values.push(writeItem(draft, text, complete));
    }
    if (locked) return { set: {}, issues: 0 };
    const kept = stored.filter((item) => { const { text, lists } = itemDraft(item); return text || lists.length; });
    const valuesJson = JSON.stringify(values);
    if (valuesJson !== JSON.stringify(kept)) set.items = values;
    pendingJson = set.items ? valuesJson : '';
    if (set.items) dropped = '';
    const leftOut = left.length === 1 ? `${left[0]} is empty, so it` : `${blanks(left.length)} are empty, so they`;
    say(left.length ? `${leftOut} will be dropped when the list is applied.` : dropped);
    return { set, issues };
  }

  return { node, sync, read, edited: () => edited };
}
