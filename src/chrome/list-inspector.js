import { itemDraft, writeItem } from '../core/block-content.js';
import { cleanWords, paragraphWords } from '../model/block-words.js';
import { boundField, displayBlock } from '../model/bound-display.js';
import { listLines, listOf } from '../model/list-items.js';
import { createChromeButton } from './button.js';
import { COLUMNS, inspectorField, inspectorGroup } from './inspector-field.js';
import { check, checked, listCheckbox } from './list-checkbox.js';
import { inspectorRows, itemPosition } from './inspector-rows.js';

/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {import('../model/bound-display.js').FieldTitles} FieldTitles */
/** @typedef {import('./inspector-field.js').InspectorOptions} InspectorOptions */
/** @typedef {import('./inspector-rows.js').Row & { draft: ReturnType<typeof itemDraft>, added: boolean,
 *   box: ReturnType<typeof inspectorField>, done: ReturnType<typeof listCheckbox> | null }} ItemRow */

const NOT_A_LIST = 'You can’t add items to this list. What is stored in their place isn’t a list. It stays as it is.';
const CANT_GO_IN = 'What is stored isn’t a list, so this item can’t go in. Remove it to apply other changes.';
/** By a list's node, the box for the item at a place on the page, for Show (difference-focus.js).
 * @type {WeakMap<Element, (place: number) => HTMLElement | undefined>} */
export const itemBoxes = new WeakMap();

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
    options, make: () => makeRow('', list.task, true), blank: (row) => words(row).empty, controls, follow,
    locked: () => locked });
  const { addAfter } = rows;
  /** @type {unknown[]} */ let stored = [];
  /** @type {ReturnType<typeof listOf>} */ let list = null;
  let source = '', shape = '', bound = '', locked = true, notAList = false;
  let storedJson = '', pendingJson = '';
  /** What the author has written, by name: '' for what was emptied. @type {[string, string][]} */ let written = [];
  /** What the rows are compared with, to see whether the author has changed them: what they were made from, or what is
   * stored, once the author has written the same and gone on. What somebody else has done is another
   * thing (theirs-since.js). @type {unknown[]} */ let from = [];
  /** What the author has changed here, and isn't in the page. It stays when the block is changed in another way. */
  let mine = { items: false, ordered: false, start: false };
  const frameOf = (/** @type {Block | null} */ block, shown = '') =>
    JSON.stringify([block?.id, boundField(block), shown, block?.task]);

  /** @param {ReturnType<typeof makeRow>} row */
  function words(row) {
    const { box, draft } = row;
    const text = draft.rich ? draft.text : cleanWords(box.input.value);
    return { text, empty: !text && !draft.lists.length };
  }

  // Two rows can say the same words. Prefer the item's own row while it still matches. If it is gone or changed,
  // try the words in the panel, then the words the rows started with.
  itemBoxes.set(node, (place) => {
    const item = stored[place], { text } = itemDraft(item);
    const row = text && (rows.all.find((each) => each.draft.stored === item && words(each).text === text)
      ?? rows.all.find((each) => words(each).text === text)
      ?? rows.all.find(({ draft }) => draft.text === text));
    return row ? row.box.input : undefined;
  });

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
    rows.hold(disabled, notAList ? NOT_A_LIST : '');
    for (const { box, done, draft } of rows.all) {
      box.lock(disabled, '', undefined, draft.rich ? 'Rich text is view-only here.' : '');
      done?.toggleAttribute('read-only', disabled);
    }
  }

  /** Whether somebody else has changed the items since. */
  const older = () => JSON.stringify(from) !== storedJson;
  /** They have, and the author has taken their own change back. */
  const behind = () => !mine.items && older();
  /** The rows say what is stored now. */ let level = false;
  let again = () => {};
  /** @param {boolean} inside the author goes on in another box here */
  function follow(inside) {
    if (!list || !behind()) return;
    if (!inside) again();
    else if (level) from = stored;
    refresh();
  }

  /** @param {Block | null} block @param {boolean} readOnly @param {FieldTitles} fields */
  function sync(block, readOnly, fields, history = false) {
    again = () => sync(block, readOnly, fields);
    locked = readOnly;
    bound = boundField(block);
    const shown = bound ? paragraphWords({ ...displayBlock(block, {}, fields), type: 'paragraph' }) ?? '' : '';
    list = listOf(block);
    // As stored now: it can come in while the author writes. A bound list shows its field, and has no Add item.
    notAList = Boolean(list) && !Array.isArray(block?.items ?? []);
    const now = JSON.stringify([block?.id, bound, shown, block?.items, block?.ordered, block?.start, block?.task]);
    if (now !== source || (behind() && !node.contains(doc.activeElement))) {
      source = now;
      const items = Array.isArray(block?.items) ? block.items : [];
      const frame = frameOf(block, shown), itemsJson = JSON.stringify(items), other = frame !== shape;
      const theirs = itemsJson !== storedJson && itemsJson !== pendingJson;
      // Keep the actual rows except for another list or a change from elsewhere.
      if (other || ((theirs || behind()) && !mine.items)) {
        const previous = other || locked ? [] : rows.all;
        from = items;
        rows.all = list ? items.map((item) => makeRow(item, list.task)) : [];
        binding.input.value = shown;
        rows.draw(previous, history ? undefined : at => previous[at].added ? -1
          : itemPosition(previous.map(row => row.draft.stored), items, at));
      } else if (itemsJson !== storedJson && !theirs) {
        let kept = 0;
        from = items;
        rows.adopt((row) => { Object.assign(row, { draft: itemDraft(items[kept++]), added: false }); });
      }
      [shape, stored, storedJson] = [frame, items, itemsJson];
      if (other || !mine.ordered) check(ordered, list?.ordered ?? false);
      const first = list?.start ?? 1;
      if (other || !mine.start || Number(start.input.value) === first) start.input.value = String(first);
    }
    rows.landed();
    binding.lock(true, bound, fields);
    controls();
  }

  function read() {
    /** @type {Record<string, unknown>} */ const set = {};
    if (!list) return { set, level: true, issues: 0, mine: [] };
    const numbered = checked(ordered);
    start.lock(locked || !numbered);
    const first = Number(start.input.value);
    const invalid = numbered && (!start.input.value || !Number.isSafeInteger(first));
    const issues = start.issue(invalid ? 'Enter a whole start number.' : '');
    if (numbered !== list.ordered) set.ordered = numbered;
    if (numbered && !invalid && first !== list.start) set.start = first;
    let numberedItems = 0, marked = 0;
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
      const unworded = !empty && !text && text !== draft.text;
      const wrote = Boolean(text) && (row.added || text !== draft.text);
      marked += box.issue(unworded ? 'Enter item text or remove this item.' : wrote && notAList ? CANT_GO_IN : '');
      if (wrote || text !== draft.text) written.push([label, text]);
      if (empty) left.push(label);
      else values.push(writeItem(draft, text, complete));
    }
    const full = (/** @type {unknown[]} */ all) => JSON.stringify(all.filter((item) => {
      const { text, lists } = itemDraft(item);
      return text || lists.length;
    }));
    const valuesJson = JSON.stringify(values);
    level = valuesJson === full(stored);
    if (valuesJson !== full(from) && !level && !notAList) set.items = values;
    pendingJson = set.items ? valuesJson : '';
    rows.say(left, Boolean(set.items));
    mine = { items: Boolean(set.items || marked), ordered: 'ordered' in set, start: invalid || 'start' in set };
    if (mine.start) written.push(['Start number', start.input.value]);
    return { set, level, issues: issues + marked,
      mine: Object.entries(mine).flatMap(([part, is]) => is ? [part] : []) };
  }

  return { node, sync, read, edited: () => written.find(([, said]) => said)?.[0] ?? '', written: () => written,
    /** On reload keep only the focus, never the draft. @param {Block | null} block */
    restart(block) {
      if (block?.type !== 'list' || frameOf(block) !== shape || !items.contains(doc.activeElement)) return false;
      source = storedJson = pendingJson = '';
      mine = { items: false, ordered: false, start: false };
      return true;
    },
    /** Puts back what is stored in one box. @param {Element} input */
    putBack(input) {
      const row = rows.all.find(({ box }) => box.input === input);
      if (row) row.box.input.value = row.draft.text;
      else if (input === start.input) start.input.value = String(list?.start ?? 1);
    },
    /** Whether its rows can stand for `block` as it is now. @param {Block} block */
    fits: (block) => frameOf(block) === shape };
}
