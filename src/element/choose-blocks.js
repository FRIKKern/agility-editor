// In an article, Shift+Up and Shift+Down choose more blocks, as in other programs, and Escape goes back to one.
// The end the author last went to is the one that moves, so the opposite key takes that block back. A free grid,
// also a phone layout arranged by hand, keeps Shift+arrows for the size.
import { articleFlow } from '../canvas/article-flow.js';
import { partName } from '../canvas/article-said.js';
import { wideFlow } from '../canvas/frames.js';
import { selectionFocusTarget } from '../canvas/grid.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('./keyboard.js').Key} Key */

/** The selection after one step and the end it went to; null when no block is left that way. Blocks chosen with a
 * gap between them keep the gap. When every block is chosen and no end was gone to, a step leaves one out.
 * @param {string[]} order @param {string[]} ids @param {number} step @param {string} went the end last gone to */
export function chooseStep(order, ids, step, went) {
  const chosen = order.filter(id => ids.includes(id)), last = chosen.length - 1;
  const ahead = step > 0 ? last : 0, behind = step > 0 ? 0 : last;
  const all = chosen.length === order.length && went !== chosen[ahead];
  if (last > 0 && (went === chosen[behind] || all)) {
    return { ids: chosen.filter((_, i) => i !== behind), end: chosen[behind + step] };
  }
  const end = order[order.indexOf(chosen[ahead]) + step];
  return end === undefined ? null : { ids: [...chosen, end], end };
}

/** @param {import('./host-local.js').SayNote} say @param {(ids: string[]) => void} select */
export function blockChooser(say, select) {
  // The latest choice made with the keys and the end it went to. It counts only while just those blocks are chosen.
  let latest = { ids: '', end: '' };
  const nameOf = (/** @type {string[]} */ ids) => ids.join('\0');

  /** The editor a key came through, or null for a key that came from somewhere else. @param {Key} ev */
  function editorOf(ev) {
    const editor = /** @type {import('./bp-agility.js').BpAgility | undefined} */ (
      /** @type {Partial<KeyboardEvent>} */ (ev).currentTarget);
    const canvas = /** @type {HTMLElement | null | undefined} */ (
      editor?.querySelector?.('[data-slot="agility-canvas"]'));
    return canvas ? { editor, canvas } : null;
  }

  /** Selects as a press does, not as the app's own `select`, and says it once: the hidden count beside the canvas would
   * tell a screen reader the same again. The block at `end` takes focus, which also brings it into the window.
   * @param {NonNullable<ReturnType<typeof editorOf>>} at @param {string[]} ids @param {string} end
   * @param {string} words @param {Section} [section] the one the words hold for */
  function choose({ editor, canvas }, ids, end, words, section) {
    select(ids);
    latest = { ids: nameOf(editor.selected), end };
    selectionFocusTarget(canvas, end, null)?.focus();
    const count = editor.querySelector('[data-slot="agility-count"]');
    if (count) count.textContent = '';
    say(words, section && { section, short: `${ids.length} blocks selected.`, keys: true });
  }

  return {
    /** A choice made any other way, by Undo or Redo, or on another page has no end the author went to. */
    reset() { latest = { ids: '', end: '' }; },
    /** Shift+Up or Shift+Down in an article. @param {Key} ev
     * @param {{ section: Section, frame: string, ids: string[], movable: boolean }} state */
    step(ev, { section, frame, ids, movable }) {
      const step = ev.key === 'ArrowDown' ? 1 : ev.key === 'ArrowUp' ? -1 : 0;
      if (!step || !ev.shiftKey || ev.altKey || ev.metaKey || ev.ctrlKey) return false;
      // Beside a block that stands aside these keys keep the size, as on a free grid.
      const at = articleFlow(section, frame, ids) && wideFlow(section, ids, true) && editorOf(ev);
      if (!at) return false;
      const next = chooseStep(section.blocks.map(block => block.id), ids, step,
        latest.ids === nameOf(ids) ? latest.end : '');
      if (!next) { say(`The ${step < 0 ? 'first' : 'last'} block is already selected.`); return true; }
      const count = next.ids.length;
      const along = movable && articleFlow(section, frame, next.ids);
      const words = count < 2 ? '1 block selected.' : `${count} blocks selected.`;
      if (count < 2 || !along) choose(at, next.ids, next.end, words);
      else choose(at, next.ids, next.end, words + ' Alt+Up or Alt+Down moves them together.', section);
      return true;
    },
    /** Escape with several blocks chosen: only the one with focus stays. @param {Key} ev
     * @param {{ section: Section, ids: string[], fields?: import('../model/bound-display.js').FieldTitles }} state */
    one(ev, { section, ids, fields }) {
      if (ev.key !== 'Escape' || ev.shiftKey || ev.altKey || ev.metaKey || ev.ctrlKey || ids.length < 2) return false;
      const at = editorOf(ev);
      if (!at) return false;
      const target = /** @type {Element | undefined} */ (/** @type {Partial<KeyboardEvent>} */ (ev).target);
      const focused = target?.closest?.('[data-slot="agility-block"]')?.getAttribute('data-block-id') ?? '';
      const id = ids.includes(focused) ? focused : ids[0];
      choose(at, [id], id, `Only ${partName(section, [id], fields)} is selected now.`);
      return true;
    },
  };
}
