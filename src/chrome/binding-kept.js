// A new document field that is typed under Details and not added yet: its name, its title and a type the author picked.
// It belongs to its block, and is there again when the block is chosen again. When the block is deleted, or can't take
// a new field any more, the bar names the words, and they come back when it can (docs/TEXT-OWNER.md). A new block can
// get the id of one that is deleted. It is another block, and gets nothing.
import { shortLabel } from '../model/short-label.js';
import { goneNotice } from './inspector-notice.js';

export { fieldsSaid } from './fields-said.js';
export { holdTyped } from './lost-words.js';

/** The SDK reads the current panel's drafts without adding them to /fields.
 * @type {WeakMap<Element, ReturnType<typeof keptFields>>} */
export const panelFields = new WeakMap();

/** `type`: '' when the author picked none. `label`: the block's name.
 * @typedef {{ id: string, label: string, name: string, title: string, type: string }} NewField */
/** `stored`: the block itself, as it is stored.
 * @typedef {{ label: string, binding?: string | null, compatibleTypes: string[], stored?: string }} Taker */
/** Words that are gone, and their block. `seen`: how it was stored last. `there`: whether a block has its id now.
 * `way`: how many times one with that id came or went after it did, less those that Undo took back; null: it is on
 * the page. `home`: the `way` that brings it back.
 * @typedef {{ field: NewField, seen?: string, there: boolean, way: number | null, home: number }} Aside */

/** What the panel says of a new field that waits at another block. @param {NewField} field */
function waits({ label, name, title, type }) {
  const what = name.trim() || title.trim();
  if (what) return `Your new field “${what}” on “${label}” isn’t added.`;
  return type && `The field type you picked on “${label}” isn’t used yet.`;
}

/** @param {Document} doc @param {Pick<import('./fields-said.js').Said, 'page' | 'gone' | 'back'>
 * & { step?: () => string | null }} told `step`: Undo or Redo, while the page changes by it. '': another step. null:
 * the editor tells what changed the page right after this
 * @param {(id: string) => Taker | null} at the block as it is now */
export function keptFields(doc, told, at) {
  /** @type {Map<string, NewField>} by block */ const drafts = new Map();
  /** @type {Aside[]} */ let aside = [];
  /** How each block with a field, and the chosen one, was stored last. @type {Map<string, string | undefined>} */
  const seen = new Map();
  let page = told.page();
  /** The block the boxes are for. @type {string | undefined} */ let chosen;
  /** All that is begun and not added. @type {NewField[]} */ let begun = [];
  const line = doc.createElement('p');
  line.dataset.slot = 'agility-field-kept';
  line.setAttribute('role', 'status');
  line.style.overflowWrap = 'anywhere';
  // BarkUI leaves the margin of anything with a data-slot, and an empty line would take up room.
  line.style.margin = '0';
  const takes = (/** @type {string} */ id) => {
    const block = at(id);
    return !!block && !block.binding && block.compatibleTypes.length > 0;
  };
  /** Whether the very block is on the page: only the step that takes its going back brings it. @param {Aside} each */
  function there(each) {
    const block = at(each.field.id), side = told.step?.();
    if (each.there !== !!block && side !== null) {
      each.there = !!block;
      if (each.way === null) [each.way, each.home] = [0, side === 'undo' ? 1 : -1];
      else {
        each.way += side === 'undo' ? -1 : 1;
        // After a new step there is nothing to redo.
        if (!side && each.home > 0) each.home = NaN;
        if (each.way === each.home && block?.stored === each.seen) each.way = null;
      }
    }
    if (block && each.way === null) each.seen = block.stored;
    return each.way === null;
  }
  /** @param {string | undefined} id the block that is chosen */
  function show(id) {
    const all = [...drafts.values()].filter((each) => each.id !== id);
    const words = [...all.map(waits), all.length > 1 ? 'Select a block to return to its field.'
      : all.length ? 'Select the block to return to it.' : ''].filter(Boolean).join(' ');
    if (line.textContent !== words) line.textContent = words;
  }
  const hasWords = (/** @type {NewField | null} */ field) => Boolean(field?.name.trim() || field?.title.trim());
  return {
    /** Where the panel says what waits at other blocks. */
    line,
    /** Marks the line while a name or a title is begun and not added, for the chosen block or another: leaving asks
     * then, and publishing waits (../element/open-words.js). @param {NewField | null} now what stands in the boxes */
    mark(now) {
      begun = [...now ? [now] : [], ...[...drafts.values()].filter(({ id }) => id !== chosen)];
      line.toggleAttribute('data-new-field', begun.some(hasWords));
    },
    /** Choosing a block changes which field comes first, even when all the words stay the same. */
    written: () => begun.filter(hasWords).map(({ id, name, title, type }) => [id, name, title, type])
      .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0),
    /** The names and titles, for Copy my edit. */
    typed: () => begun.flatMap(({ label: on, name, title }) => [{ at: 'Field name', on, words: name },
      { at: 'Field title', on, words: title }]).filter(({ words }) => words.trim()),
    /** @param {string | undefined} from the block the boxes were for @param {NewField | null} stood what stands in them
     * @param {string | undefined} to the block they are for now
     * @returns {NewField | null} what belongs in them: `stood` itself when nothing changes */
    turn(from, stood, to) {
      chosen = to;
      if (page !== told.page()) {
        page = told.page();
        drafts.clear();
        aside = [];
        seen.clear();
        stood = null;
      }
      if (stood) drafts.set(stood.id, stood);
      else if (from) drafts.delete(from);
      const back = aside.filter((each) => there(each) && takes(each.field.id));
      aside = aside.filter((each) => !back.includes(each));
      for (const { field: kept } of back) {
        // Newer words stay.
        if (drafts.has(kept.id)) continue;
        drafts.set(kept.id, kept);
        told.back(kept);
      }
      for (const kept of [...drafts.values()]) {
        const block = at(kept.id), stays = takes(kept.id);
        // A block that is filled goes by its field's words: the author knows it by its own.
        kept.label = shortLabel(stays && block ? block.label : kept.label);
        if (stays) {
          seen.set(kept.id, block?.stored);
          continue;
        }
        if (!block && told.step?.() === null) continue;
        drafts.delete(kept.id);
        /** @type {Aside} */ const gone = { field: kept, seen: seen.get(kept.id), there: true, way: null, home: 0 };
        there(gone);
        aside.push(gone);
        told.gone(goneNotice(block ? 'change' : undefined, kept.label, [kept.name, kept.title]), kept);
      }
      if (to) seen.set(to, at(to)?.stored);
      show(to);
      return drafts.get(to ?? '') ?? null;
    },
  };
}
