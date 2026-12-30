// Rows that an author adds, moves and removes in the block inspector: a list's items and a form's questions. All of it
// is the panel's own until the block is applied: with Apply, with Enter, or as the author leaves.
import { sameOwnData as same } from '../history/own-equal.js';
import { listItemKey } from '../model/list-items.js';
import { ownRecord } from '../model/own-data.js';
import { createChromeButton } from './button.js';

const PANEL = '[data-slot=agility-block-inspector]', HOLD = 'data-inspector-hold';
/** @typedef {ReturnType<typeof createChromeButton>} Button */
/** `box`: where the author writes it. `label`: what it is called now.
 * @typedef {{ node: HTMLElement, box: { input: HTMLElement }, up?: Button, down?: Button, remove?: Button,
 *   label: string, done?: HTMLElement }} Row */

// Items have no ids. Follow a unique whole item, or a single edit of its words in place.
/** @param {unknown[]} before @param {unknown[]} after @param {number} at */
export function itemPosition(before, after, at) {
  const item = before[at];
  if (before.some((other, i) => i !== at && same(other, item))) return -1;
  const found = after.findIndex(other => same(other, item));
  if (found >= 0) return after.some((other, i) => i !== found && same(other, item)) ? -1 : found;
  if (before.length !== after.length || before.some((old, i) => i !== at && !same(old, after[i]))) return -1;
  const next = after[at];
  if (after.some((other, i) => i !== at && same(other, next))) return -1;
  const plain = (/** @type {unknown} */ value) => typeof value === 'string' || Number.isFinite(value);
  if (plain(item) && plain(next)) return at;
  const key = listItemKey(item), was = ownRecord(item), now = ownRecord(next);
  return key === listItemKey(next) && plain(was[key]) && plain(now[key])
    && same({ ...was, [key]: now[key] }, now) ? at : -1;
}

let nextLine = 0;
/** A line of words among the rows, with an id a button can name. @param {Document} doc @param {string} [text] */
export function rowsLine(doc, text = '') {
  const line = doc.createElement('p');
  line.id = `agility-rows-line-${++nextLine}`;
  line.textContent = text;
  line.style.cssText = 'grid-column:1/-1;margin:0;color:var(--ui-foreground)';
  return line;
}

/** @template {Row} R @param {Document} doc @param {{ node: HTMLElement, items: HTMLElement, add: Button,
 *   note: HTMLElement, noun: string, whole: string, typing: string, make: () => R, blank: (row: R) => boolean,
 *   follow: (inside: boolean) => void, controls: () => void, locked: () => boolean,
 *   options: import('./inspector-field.js').InspectorOptions }} how
 *   `typing`: the boxes a press on a button may leave; `follow`: a box is left, and focus is still `inside` these rows,
 *   or shows the page's */
export function inspectorRows(doc, { node, items, add, note, noun, whole, typing, make, blank, follow, controls,
  locked, options: { refresh, submit = () => false, applying = () => false, drawn = () => {} } }) {
  /** @type {R[]} */ let rows = [];
  let drawing = false, dropped = '';
  /** Why no row can be added, beside the button. @type {HTMLElement | null} */ let closed = null;
  /** @type {Element | null} */ let next = null;
  const blanks = (/** @type {number} */ n) => n === 1 ? `1 blank ${noun}` : `${n} blank ${noun}s`;

  /** @type {Element | null} */ let held = null;
  // A pointer press from a box onto a row action applies after its click: applying on mousedown redraws the
  // canvas above, which can move the action out from under the pointer before the click lands.
  node.addEventListener('pointerdown', (event) => {
    held?.removeAttribute(HOLD);
    const control = /** @type {Element} */ (event.target).closest('ui-button, ui-checkbox');
    held = control && doc.activeElement?.matches(typing) ? control : null;
    held?.setAttribute(HOLD, '');
  }, true);
  node.addEventListener('click', () => {
    if (!held) return;
    held.removeAttribute(HOLD);
    held = null;
    submit();
  });
  // An apply from a field's blur runs before focus lands, so remember where focus is going.
  node.addEventListener('blur', (event) => { next = /** @type {Element | null} */ (event.relatedTarget); }, true);
  // Leaving the inspector from a row action or a checkbox applies the draft, as leaving a field does.
  node.addEventListener('focusout', (event) => {
    // Rows that another block has taken the place of are read again when they come back, and not before: what they
    // show then says nothing of the block that is shown now.
    setTimeout(() => { if (node.isConnected) follow(node.contains(doc.activeElement)); });
    const target = /** @type {Element} */ (event.target);
    const to = /** @type {Element | null} */ (event.relatedTarget);
    if (drawing || locked() || target.matches('input, textarea') || to?.closest(PANEL)) return;
    if (!node.contains(doc.activeElement)) submit();
  });

  /** @param {R[]} [previous] @param {(at: number) => number} [locate] Omitted for Undo and Redo. */
  function draw(previous = [], locate = undefined) {
    const was = doc.activeElement, at = previous.findIndex(row => row.node.contains(was));
    const old = previous[at], shown = rows;
    const row = rows[old && locate ? locate(at) : at];
    const box = /** @type {HTMLInputElement} */ (old && old.box.input === was ? was : null);
    const start = box?.selectionStart, end = box?.selectionEnd, direction = box?.selectionDirection;
    if (box) box.readOnly = true; // Removing the old field must not apply on blur.
    const moving = drawing;
    drawing = moving || !!old;
    try { items.replaceChildren(...rows.map((row) => row.node)); } finally { drawing = moving; }
    controls();
    if (!old || (locate && !row)) return;
    // The SDK makes the new slots focusable in its connection microtask.
    queueMicrotask(() => {
      if (locked() || shown !== rows || !items.isConnected || doc.activeElement !== doc.body) return;
      if (!row) return (rows.at(-1)?.box.input ?? add.slot).focus();
      const action = ['up', 'down', 'remove'].find(key => old[key].slot === was);
      const target = action ? row[action].slot : box ? row.box.input : row.done;
      const move = [row.up, row.down].find(button => !button.slot.hasAttribute('data-disabled'));
      (target && (locate || !target.hasAttribute('data-disabled')) ? target : move?.slot ?? row.box.input).focus();
      if (box) /** @type {HTMLInputElement} */ (row.box.input).setSelectionRange(start, end, direction);
    });
  }

  /** @param {number} index */
  function addAfter(index) {
    const row = make();
    rows.splice(index + 1, 0, row);
    draw();
    row.box.input.focus();
    refresh();
  }

  /** @param {R} row @param {number} by 0 takes it out */
  function move(row, by) {
    const from = rows.indexOf(row);
    rows.splice(from, 1);
    if (by) rows.splice(from + by, 0, row);
    drawing = true;
    try { draw(); } finally { drawing = false; }
    if (by) {
      const [same, other] = by < 0 ? [row.up, row.down] : [row.down, row.up];
      (same.slot.hasAttribute('data-disabled') ? other.slot : same.slot).focus();
    } else {
      (rows[Math.min(from, rows.length - 1)]?.box.input ?? add.slot).focus();
    }
    refresh();
  }

  // Enter applies the block, as it does in every inspector, then opens the next row.
  // Enter on a blank row drops it instead, so a run of rows ends without leaving a blank behind.
  /** @param {R} row @param {HTMLInputElement} input */
  function onEnter(row, input) {
    input.setAttribute('data-inspector-row', '');
    input.addEventListener('keydown', (event) => {
      if (event.defaultPrevented || event.key !== 'Enter' || event.isComposing || event.keyCode === 229
        || input.readOnly) return;
      event.preventDefault();
      if (!blank(row)) {
        submit();
        if (!closed) addAfter(rows.indexOf(row));
        return;
      }
      const from = rows.indexOf(row);
      rows.splice(from, 1);
      (rows[from]?.box.input ?? add.slot).focus();
      row.node.remove();
      dropped = `Removed the blank ${noun}.`;
      controls();
      if (!submit()) refresh();
    });
  }

  return {
    draw, addAfter, onEnter,
    get all() { return rows; },
    get length() { return rows.length; },
    /** Other rows, or another version of them. @param {R[]} made */
    set all(made) {
      rows = made;
      dropped = '';
      drawn(`${noun}s`);
    },
    /** Move up, Move down and Remove, under the row's boxes. @param {R} row */
    actions(row) {
      const actions = doc.createElement('div');
      actions.style.cssText = 'display:flex;flex-wrap:wrap;gap:var(--agility-gap-s, calc(var(--ui-spacing)*2))';
      const [up, down, remove] = [['Move up', -1], ['Move down', 1], ['Remove', 0]].map(([name, by]) => {
        const action = createChromeButton(doc, `${name}`, () => { move(row, Number(by)); });
        Object.assign(action.slot.dataset, { variant: 'ghost', size: 'sm' });
        actions.append(action.host);
        return action;
      });
      row.node.append(actions);
      Object.assign(row, { up, down, remove });
    },
    /** @param {boolean} disabled @param {string} [why] no row can be added, also when the rest is open */
    hold(disabled, why = '') {
      if (closed?.textContent !== why) {
        closed?.remove();
        closed = why ? rowsLine(doc, why) : null;
      }
      if (closed) {
        // It can still be reached by key, and then says why.
        if (add.host.nextSibling !== closed) add.host.after(closed);
        add.slot.setAttribute('aria-describedby', closed.id);
      } else add.slot.removeAttribute('aria-describedby');
      add.host.toggleAttribute('focusable-when-disabled', Boolean(closed) && !disabled);
      add.setDisabled(disabled || Boolean(closed));
      rows.forEach(({ up, down, remove }, i) => {
        up.setDisabled(disabled || i === 0);
        down.setDisabled(disabled || i === rows.length - 1);
        remove.setDisabled(disabled);
      });
    },
    /** Whether the row is called something else now. @param {R} row @param {string} label */
    call(row, label) {
      if (row.label === label) return false;
      row.label = label;
      for (const { host, slot } of [row.up, row.down, row.remove]) {
        const name = `${slot.textContent} ${label.toLowerCase()}`;
        host.setAttribute('aria-label', name);
        slot.setAttribute('aria-label', name);
      }
      return true;
    },
    /** The rows this inspector just applied came back: keep them, focus and typing; drop the blank ones,
     * but not one the author is on the way to. When the app answers after the apply is over, they can also have gone
     * into one, or have opened it with Enter: that one stays too.
     * @param {(row: R) => void} take */
    adopt(take) {
      let gone = 0;
      rows = rows.filter((row) => {
        if (!blank(row)) {
          take(row);
          return true;
        }
        if (row.node.contains(next) || (!applying() && row.node.contains(doc.activeElement))) return true;
        row.node.remove();
        gone++;
        return false;
      });
      if (gone) dropped = `Dropped ${blanks(gone)} when the ${whole} was applied.`;
    },
    /** Focus has landed. */
    landed() { next = null; },
    /** What the note says of blank rows. @param {string[]} left @param {boolean} changed */
    say(left, changed) {
      if (changed) dropped = '';
      const leftOut = left.length === 1 ? `${left[0]} is empty, so it` : `${blanks(left.length)} are empty, so they`;
      const text = left.length ? `${leftOut} will be dropped when the ${whole} is applied.` : dropped;
      if (note.textContent !== text) note.textContent = text;
      note.hidden = !text;
    },
  };
}
