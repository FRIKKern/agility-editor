// "Edit paragraph" (paragraph-editor.js) and the page's history. The form's words go in as a step while it is open when
// newer ones come from the panel's field (words-gone.js). Cancel drops them too: it takes that step out of Undo and
// Redo, and the bar names what went. When it can't do so for certain the history stays, and the bar says that.
import { STANDALONE_HISTORY } from '../history/stack.js';
import { fieldsSaid } from './fields-said.js';
import { dropped } from './paragraph-form.js';
import { withShort } from './said-fit.js';

/** @typedef {import('./paragraph-form.js').Edit} Edit */
export const STAYS = withShort('Cancel didn’t take back what had already gone in from this form. It is still among the '
  + 'steps that Undo and Redo go through.', 'Cancel left a step from this form in Undo and Redo.');

/** @param {any} editor @param {string} id of the paragraph */
export function formSteps(editor, id) {
  const history = () => editor[STANDALONE_HISTORY]?.();
  /** Each step of the form, with what the author did in it. @type {Map<unknown, Edit>} */ const given = new Map();
  const field = Symbol('field');
  /** Whether a step of the form is among those of Undo and Redo. */
  const made = () => [...given.keys()].some((of) => history()?.holds?.(of));
  const as = (/** @type {symbol} */ of, /** @type {() => any} */ run) => {
    const steps = history();
    return steps?.as ? steps.as(of, id, run) : run();
  };
  return {
    made,
    /** The panel's field puts its words in. @template T @param {() => T} run @returns {T} */
    field: (run) => as(field, run),
    /** The form's own go in, and it stays open. @param {Edit} edit @param {() => string} send
     * @returns {string} why it wasn't taken */
    first(edit, send) {
      const of = Symbol('form'), why = as(of, send);
      if (!why) given.set(of, edit);
      return why;
    },
    /** @param {Edit | null} edit what is in the form and not in the page
     * @param {() => import('./paragraph-form.js').Run[]} stored @param {string} address
     * @returns {() => void} says it, once the form is closed */
    cancel(edit, stored, address) {
      const took = given.size ? history()?.joinForm?.(editor.section, new Set(given.keys()), field) : undefined;
      const edits = [...(took ?? []).map((/** @type {unknown} */ of) => given.get(of)), edit].filter(Boolean);
      const say = edits.length || address ? dropped(editor, id, edits, stored, address) : () => {};
      return () => {
        say();
        if (took === null) fieldsSaid(editor).gone(() => made() ? STAYS : '', 'form’s step');
      };
    },
  };
}
