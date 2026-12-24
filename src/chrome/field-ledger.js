// The fields an edit on this page added to the draft's field list ("Add field…") follow that edit through
// Undo and Redo. The Undo of the step that made one takes it out of the list, so no dropdown offers a field nothing
// made any more; an Undo or Redo that binds a block to it again puts it back. A field the author unbinds by hand
// stays, also when a later step is undone, and so does every field the draft was loaded with. The standalone shell
// keeps the list and asks here before each save.
import { leavesWith } from './field-back.js';

/** @typedef {import('../model/doc-fields.js').DocField} DocField */
/** @typedef {import('../model/bound-display.js').FieldTitles} FieldTitles */

/** @param {{ blocks?: unknown } | null | undefined} section */
function boundNames(section) {
  const names = new Set();
  for (const block of Array.isArray(section?.blocks) ? section.blocks : []) {
    const field = block?.binding?.field;
    if (typeof field === 'string') names.add(field);
  }
  return names;
}

export function createFieldLedger() {
  /** @type {Map<string, DocField>} */
  const made = new Map();
  /** @type {string[] | undefined} */ let gone;
  return {
    /** The host replaced its list with `next`: each field `prior` lacked was added by an edit on this page, and one
     * it took out (Undo of "Add field back", binding-mount.js) stays out.
     * @param {FieldTitles | undefined} prior @param {readonly DocField[]} next */
    note(prior, next) {
      const had = new Set((prior ?? []).map(({ name }) => name));
      const has = new Set(next.map(({ name }) => name));
      for (const name of had) if (!has.has(name)) made.delete(name);
      for (const field of next) if (!had.has(field.name)) made.set(field.name, { ...field });
    },
    /** A loaded or reset draft starts a new history: its fields are its own. */
    clear() { made.clear(); gone = undefined; },
    /** The bound fields the list lacks after an Undo or Redo: missing at that step, so its save keeps them out
     * (`missing`, scripts/lib/draft.mjs) rather than the server adding them as new. */
    get gone() { return gone; },
    fields: () => [...made.values()].map((field) => ({ ...field })),
    /**
     * The list after an edit, Undo or Redo (`history`) left `section`: `list` itself unless a field this page added
     * is bound to no block and goes with the step just undone, or a missing one is bound again. Without an `editor`
     * whose history can tell, every Undo takes such a field.
     * @template {FieldTitles | undefined} L @param {L} list @param {{ blocks?: unknown } | null} section
     * @param {unknown} history @param {object} [editor] @returns {L | FieldTitles}
     */
    settle(list, section, history, editor) {
      const bound = boundNames(section);
      const kept = (list ?? []).filter(({ name }) =>
        history !== 'undo' || !made.has(name) || bound.has(name) || !leavesWith(editor, name));
      const listed = new Set(kept.map(({ name }) => name));
      const back = [...made.values()].filter(({ name }) => bound.has(name) && !listed.has(name));
      for (const { name } of back) listed.add(name);
      const lacking = [...bound].filter((name) => !listed.has(name));
      gone = history && list && lacking.length ? lacking : undefined;
      if (!back.length && kept.length === (list?.length ?? 0)) return list;
      return [...kept, ...back.map((field) => ({ ...field }))];
    },
  };
}

/** The fields `section` binds that `list` lacks, or undefined when it lacks none or there is no list.
 * @param {{ blocks?: unknown } | null} section @param {FieldTitles | undefined} list */
export function unlisted(section, list) {
  if (!list) return undefined;
  const listed = new Set(list.map(({ name }) => name));
  const lacking = [...boundNames(section)].filter((name) => !listed.has(name));
  return lacking.length ? lacking : undefined;
}
