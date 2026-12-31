// A visit remembers a position, never a patch. On return only the editor can open the current words.
import { alike } from '../canvas/changed-words.js';
import { FORM } from '../canvas/open-form.js';
import { placeNow } from '../canvas/words-went.js';
import { STANDALONE_HISTORY } from '../history/stack.js';
import { openForm } from './panel-line.js';

const BLOCK = '[data-slot=agility-block]', TEXT = '[data-slot=agility-text]';
const ITEM = 'input[name=list-item]';
/** @typedef {HTMLInputElement | HTMLTextAreaElement} Box */
/** @typedef {HTMLElement & { selected?: string[], select?: (ids: string[]) => void,
 *   focusBlock?: (id: string) => boolean, section?: import('../model/types.js').Section,
 *   [STANDALONE_HISTORY]?: () => { page: number } }} Editor */
/** @typedef {ReturnType<typeof rememberPlace>} Place */

export const pageOf = (/** @type {Editor} */ editor) => editor[STANDALONE_HISTORY]?.().page;
const blocks = (/** @type {Editor} */ editor) => [...editor.querySelectorAll(BLOCK)];
const items = (/** @type {Element | null} */ aside) =>
  /** @type {HTMLInputElement[]} */ ([...aside?.querySelectorAll(ITEM) ?? []]);

/** Remember the ids above the destination while it still exists. @param {Editor} editor @param {string} id */
export function anchor(editor, id) {
  const page = editor.section?.blocks;
  const ids = page?.map((block) => block.id)
    ?? blocks(editor).map(b => b.getAttribute('data-block-id'));
  const at = ids.indexOf(id);
  return { id, type: page?.[at]?.type, before: ids.slice(0, Math.max(0, at)).reverse() };
}

/** @param {Editor} editor @param {Element | null} aside */
export function rememberPlace(editor, aside) {
  const doc = editor.ownerDocument, view = doc.defaultView;
  const active = doc.activeElement, block = active?.closest(BLOCK);
  const focused = editor.contains(block) && block.getAttribute('data-block-id');
  const selected = editor.selected, group = selected?.length > 1 ? selected : undefined;
  const chosen = selected?.[0]
    || editor.querySelector(BLOCK + '[aria-selected=true]')?.getAttribute('data-block-id');
  const id = (selected && focused) || chosen || focused || '';
  const rows = items(aside), row = rows.findIndex(input => input === active);
  const inline = editor.contains(active) && active?.matches(TEXT + ', ' + FORM + ' textarea');
  const box = /** @type {Box | null} */ (row >= 0 || inline ? active : null);
  const mark = box && { box, value: box.value, start: box.selectionStart, end: box.selectionEnd,
    direction: box.selectionDirection, row, words: row < 0 ? [] : rows.map(input => input.value),
    left: box.scrollLeft, top: box.scrollTop };
  const rect = blocks(editor).find(b => b.getAttribute('data-block-id') === id)?.getBoundingClientRect();
  const visible = rect?.height && rect.bottom > 0 && rect.top < view.innerHeight;
  return { ...anchor(editor, id), group, visible, page: pageOf(editor), mark, x: view?.scrollX, y: view?.scrollY,
    left: aside?.scrollLeft, top: aside?.scrollTop };
}

/** A draft borrows the block above it until the editor records where its words went.
 * @param {Editor} editor @param {Place} from */
export function afterDraft(editor, from) {
  const mark = from?.mark;
  if (!mark?.box.hasAttribute('data-draft')) return from;
  const { box, start, end, value } = mark;
  const { id, at } = placeNow(/** @type {HTMLTextAreaElement} */ (box), start, value);
  const block = id && editor.section?.blocks.find(b => b.id === id);
  if (at === undefined || block?.type !== 'paragraph' || block.binding || block.text !== value.trim()) {
    return { ...from, mark: null };
  }
  const skip = value.length - value.trimStart().length;
  return { ...from, ...anchor(editor, id), mark: { ...mark, value: value.trim(),
    start: Math.max(0, start - skip), end: Math.max(0, end - skip) } };
}

/** Follow a surviving row, or its unique words after a redraw. If just that row changed, its neighbours identify it.
 * @param {HTMLInputElement[]} rows @param {NonNullable<Place['mark']>} mark */
function sameRow(rows, { box, words, value, row }) {
  const kept = rows.find(input => input === box);
  if (kept) return kept;
  const matches = rows.filter(input => input.value === value);
  if (matches.length === 1 && words.indexOf(value) === words.lastIndexOf(value)) return matches[0];
  if (words.length === rows.length && rows.every((input, i) => i === row || input.value === words[i])) {
    return rows[row];
  }
}

/** As for a change under an open text, never mark new words for replacement by the next letter.
 * @param {Box} box @param {Place['mark']} mark */
function resume(box, mark) {
  box.focus({ preventScroll: true });
  if (!mark) return box.setSelectionRange(0, 0);
  const { value, start, end, direction } = mark;
  const { head, tail } = alike(value, box.value);
  const map = (/** @type {number} */ at) => at <= head ? at : box.value.length - Math.min(tail, value.length - at);
  const from = map(start), to = map(end);
  box.setSelectionRange(box.value.slice(from, to) === value.slice(start, end) ? from : to, to, direction);
  box.scrollLeft = mark.left;
  box.scrollTop = mark.top;
}

/** @param {Editor} editor @param {Element | null} aside @param {Place} from
 * @param {ReturnType<typeof anchor> | undefined} moved */
export function returnToPage(editor, aside, from, moved) {
  if (!from || pageOf(editor) !== from.page) return false;
  if (!moved) from = afterDraft(editor, from);
  const doc = editor.ownerDocument, view = doc.defaultView;
  const target = moved ?? from;
  const byId = new Map(blocks(editor).map(node => [node.getAttribute('data-block-id'), node]));
  // focusBlock selects just one. A visit without a step keeps the group, even across removals.
  const group = !moved && from.group?.filter(key => byId.has(key));
  const id = group ? (group.includes(target.id) ? target.id : group[0])
    : [target.id, ...target.before].find(key => key && byId.has(key));
  if (group) {
    const selected = editor.selected;
    if (selected?.length !== group.length || group.some((key, i) => selected[i] !== key)) editor.select?.(group);
    if (!id) {
      const canvas = /** @type {HTMLElement | null} */ (editor.querySelector('[data-slot=agility-canvas]'));
      canvas?.focus();
      return true;
    }
  }
  if (!id) return false;
  const same = !moved && id === from.id;
  const mark = same && !group ? from.mark : null;
  const node = /** @type {HTMLElement} */ (byId.get(id));
  if (!group && editor.focusBlock) {
    try {
      if (!editor.focusBlock(id) || (editor.selected && editor.selected[0] !== id)) return false;
    } catch { return false; }
  } else node.focus({ preventScroll: true });
  // A deleted block leaves focus on its predecessor. Don't put the next letter into somebody else's text.
  const type = editor.section?.blocks.find(b => b.id === id)?.type;
  if (id === target.id && target.type === type && (mark || moved)) {
    const rows = items(aside);
    if (mark ? mark.row >= 0 : type === 'list') {
      const input = mark ? sameRow(rows, mark) : rows[0];
      if (input && !input.readOnly && !input.disabled) {
        openForm(aside);
        if (!input.closest('[hidden]')) resume(input, mark);
      }
    } else {
      const canvas = /** @type {HTMLElement & { write?: (id: string) => boolean }} */ (
        editor.querySelector('[data-slot=agility-canvas]'));
      const current = () => /** @type {HTMLTextAreaElement | null} */ (node.querySelector(TEXT));
      if (current() || canvas?.write?.(id)) {
        const box = current();
        if (box && !box.hasAttribute('data-draft')) resume(box, mark);
      }
    }
  }
  if (!same) {
    node.scrollIntoView?.({ block: 'nearest', behavior: 'instant' });
    return true;
  }
  const focus = doc.activeElement;
  let interrupted = false;
  const stop = () => { interrupted = true; };
  const events = ['wheel', 'touchstart', 'pointerdown', 'keydown'];
  const restore = () => {
    if (interrupted || doc.activeElement !== focus || pageOf(editor) !== from.page) return;
    if (aside && mark?.row >= 0) {
      aside.scrollTop = from.top;
      aside.scrollLeft = from.left;
    }
    if (view && (view.scrollY !== from.y || view.scrollX !== from.x)) {
      view.scrollTo({ top: from.y, left: from.x, behavior: 'instant' });
    }
    // The block may now be on another screen.
    const rect = node.getBoundingClientRect();
    if (from.visible && rect.height && (rect.bottom <= 0 || rect.top >= view.innerHeight)) {
      node.scrollIntoView?.({ block: 'center', behavior: 'instant' });
    }
  };
  restore();
  // The narrow header retracts and the sheet sizes itself after the focus event.
  if (view?.requestAnimationFrame) {
    for (const event of events) view.addEventListener(event, stop, { capture: true, passive: true });
    view.requestAnimationFrame(() => {
      for (const event of events) view.removeEventListener(event, stop, true);
      restore();
    });
  }
  return true;
}
