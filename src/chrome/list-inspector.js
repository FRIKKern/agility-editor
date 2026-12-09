import { itemDraft, writeItem } from '../core/block-content.js';
import { paragraphWords, hasText } from '../model/block-words.js';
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
  const add = createChromeButton(doc, 'Add item', () => {
    const row = makeRow('', list.task, true);
    rows.push(row);
    draw();
    row.box.input.focus();
    refresh();
  });
  Object.assign(add.slot.dataset, { variant: 'outline', size: 'sm' });
  stack.append(binding.field, ordered, start.field, region, add.host);
  /** @type {ReturnType<typeof makeRow>[]} */ let rows = [];
  /** @type {unknown[]} */ let stored = [];
  /** @type {ReturnType<typeof listOf>} */ let list = null;
  let source = '', bound = '', locked = true;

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
    const box = inspectorField(doc, 'list-item', 'Item', options, { multiline: true });
    box.input.value = draft.text;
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
    const row = { draft, node, box, done, up, down, remove, added };
    function move(/** @type {number} */ by) {
      const from = rows.indexOf(row);
      rows.splice(from, 1);
      if (by) rows.splice(from + by, 0, row);
      draw();
      const focus = by ? box.input : rows[Math.min(from, rows.length - 1)]?.box.input ?? add.slot;
      focus.focus();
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
      box.nameField(`Item ${i + 1}`);
      box.lock(disabled, '', draft.rich ? 'Rich text is view-only here.' : '');
      done?.toggleAttribute('read-only', disabled);
      done?.setAttribute('aria-label', `Item ${i + 1} completed`);
      // Names stay distinct in the accessibility tree even though button text is short.
      for (const action of [up, down, remove]) {
        const label = `${action.slot.textContent} item ${i + 1}`;
        action.host.setAttribute('aria-label', label);
        action.slot.setAttribute('aria-label', label);
      }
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
    binding.lock(true, bound);
    controls();
  }

  function read() {
    /** @type {Record<string, unknown>} */ const set = {};
    if (!list || locked) return { set, issues: 0 };
    const numbered = checked(ordered);
    start.lock(!numbered);
    const first = Number(start.input.value);
    const invalid = numbered && (!start.input.value || !Number.isSafeInteger(first));
    let issues = start.issue(invalid ? 'Enter a whole start number.' : '');
    if (numbered !== list.ordered) set.ordered = numbered;
    if (numbered && !invalid && first !== list.start) set.start = first;
    const values = rows.map(({ box, done, draft, added }) => {
      const text = box.input.value;
      const complete = done ? checked(done) : draft.checked;
      const edited = added || (!draft.rich && text !== draft.text);
      const empty = !hasText(draft.rich ? draft.text : text);
      const blank = empty && (edited || (complete !== draft.checked && !draft.lists.length));
      issues += box.issue(blank ? 'Enter item text or remove this item.' : '');
      return writeItem(draft, text, complete);
    });
    if (values.length !== stored.length || values.some((value, i) => value !== stored[i])) set.items = values;
    return { set, issues };
  }

  return { node, sync, read };
}
