import { itemDraft, writeItem } from '../core/block-content.js';
import { cleanWords, paragraphWords } from '../model/block-words.js';
import { boundField, displayBlock } from '../model/bound-display.js';
import { listLines, listOf } from '../model/list-items.js';
import { createChromeButton } from './button.js';
import { inspectorField, inspectorGroup } from './inspector-field.js';

/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {import('../model/bound-display.js').FieldTitles} FieldTitles */
/** @typedef {import('./inspector-field.js').InspectorOptions} InspectorOptions */
/** @typedef {HTMLElement & { checked?: boolean }} Checkbox */

/** @param {Document} doc @param {InspectorOptions} options */
export function createListInspector(doc, options) {
  const { refresh } = options;
  const { node, stack } = inspectorGroup(doc, 'list');
  const binding = inspectorField(doc, 'bound-items', 'Items', options, { multiline: true, binding: true });
  const ordered = checkbox('Ordered', refresh);
  const start = inspectorField(doc, 'list-start', 'Start number', options, { type: 'number' });
  const region = doc.createElement('div');
  const items = region.appendChild(doc.createElement('div'));
  items.style.cssText = 'display:grid;gap:var(--agility-gap-m, calc(var(--ui-spacing)*4))';
  const add = createChromeButton(doc, 'Add item', () => addAfter(rows.length - 1));
  Object.assign(add.slot.dataset, { variant: 'outline', size: 'sm' });
  stack.append(binding.field, ordered, start.field, region, add.host);
  /** @type {ReturnType<typeof makeRow>[]} */ let rows = [];
  /** @type {unknown[]} */ let stored = [];
  /** @type {ReturnType<typeof listOf>} */ let list = null;
  let source = '', bound = '', locked = true;

  /** @param {number} index */
  function addAfter(index) {
    const row = makeRow('', list.task, true);
    rows.splice(index + 1, 0, row);
    draw();
    row.box.input.focus();
    refresh();
  }

  /** @param {string} label @param {() => void} changed @returns {Checkbox} */
  function checkbox(label, changed) {
    const el = /** @type {Checkbox} */ (doc.createElement('ui-checkbox'));
    el.dataset.slot = 'checkbox';
    el.textContent = label;
    el.addEventListener('checkedchange', changed);
    return el;
  }

  /** @param {Checkbox} box @param {boolean} value */
  function check(box, value) {
    box.toggleAttribute('default-checked', value);
    if ('checked' in box) box.checked = value;
  }

  const checked = (/** @type {Checkbox} */ box) => box.checked ?? box.hasAttribute('default-checked');

  /** @param {unknown} value @param {boolean} task */
  function makeRow(value, task, added = false) {
    const draft = itemDraft(value);
    const node = doc.createElement('div');
    const box = inspectorField(doc, 'list-item', 'Item', options);
    const input = /** @type {HTMLInputElement} */ (box.input);
    input.value = draft.text;
    const done = task ? checkbox('Completed', refresh) : null;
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
    input.addEventListener('keydown', (event) => {
      if (event.defaultPrevented || event.key !== 'Enter' || event.isComposing || event.keyCode === 229
        || input.readOnly) return;
      event.preventDefault();
      addAfter(rows.indexOf(row));
    });
    function move(/** @type {number} */ by) {
      const from = rows.indexOf(row);
      rows.splice(from, 1);
      if (by) rows.splice(from + by, 0, row);
      draw();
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

  /** @param {Block | null} block @param {boolean} readOnly @param {FieldTitles} fields */
  function sync(block, readOnly, fields) {
    locked = readOnly;
    bound = boundField(block);
    const shown = bound ? paragraphWords({ ...displayBlock(block, {}, fields), type: 'paragraph' }) ?? '' : '';
    list = listOf(block);
    const next = JSON.stringify([block?.id, bound, shown, block?.items, block?.ordered, block?.start, block?.task]);
    if (next !== source) {
      source = next;
      stored = Array.isArray(block?.items) ? block.items : [];
      rows = list ? stored.map((item) => makeRow(item, list.task)) : [];
      binding.input.value = shown;
      check(ordered, list?.ordered ?? false);
      start.input.value = String(list?.start ?? 1);
      draw();
    }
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
    let numberedItems = 0, blankItems = 0;
    const values = rows.map((row) => {
      const { box, done, draft, added, up, down, remove } = row;
      const text = draft.rich ? draft.text : cleanWords(box.input.value);
      const empty = !text && !draft.lists.length;
      const label = empty ? `Blank item ${++blankItems}` : `Item ${++numberedItems}`;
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
      const blankEdit = !text && (added || text !== draft.text || (empty && complete !== draft.checked));
      issues += box.issue(!locked && blankEdit ? 'Enter item text or remove this item.' : '');
      return writeItem(draft, text, complete);
    });
    if (locked) return { set: {}, issues: 0 };
    if (values.length !== stored.length || values.some((value, i) => value !== stored[i])) set.items = values;
    return { set, issues };
  }

  return { node, sync, read };
}
