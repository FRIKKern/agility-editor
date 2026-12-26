// "Edit paragraph" (paragraph-editor.js) and the page's history. The form's words go in as a step while it is open when
// newer ones come from the panel's field (words-gone.js). Cancel drops them too: it takes that step out of Undo and
// Redo, and the bar names what went. When it can't do so for certain the history stays, and the bar says that.
import { formIn } from '../canvas/open-form.js';
import { STANDALONE_HISTORY } from '../history/stack.js';
import { fieldsSaid, sayGone } from './fields-said.js';
import { formGone } from './inspector-notice.js';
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

/** Forms that went with their paragraph. The bar names their words. The Undo or Redo that itself brings the paragraph
 * back as it was opens its form again with them. If it has come back in another way, they are only named from then on.
 * @param {HTMLElement} editor */
export function formsGone(editor) {
  const said = fieldsSaid(editor);
  /** @type {Map<string, { page: unknown, stored: string, back: () => void }>} by paragraph */ const aside = new Map();
  return {
    /** What Undo or Redo chooses isn't the author's choice. */
    stepping: () => !!said.step(),
    /** @param {string} id @param {string | null} stored the paragraph as it was. null: it isn't deleted, but a block of
     * another kind now. Then the words are only named @param {string[]} left the words, and an address that isn't used
     * @param {() => void} open puts the form back */
    keep(id, stored, [words, address], open) {
      if (stored === null) return sayGone(editor, words, false, address);
      const named = [words.trim(), /^data:/i.test(address) ? '' : address].filter(Boolean).join(' … ');
      const back = () => { said.back(back); open(); };
      said.gone(formGone(named, true, address), back);
      aside.set(id, { page: said.page(), stored, back });
    },
    /** @param {(id: string) => string | null | undefined} read a paragraph that is on the page */
    giveBack(read) {
      for (const [id, { page, stored, back }] of aside) {
        if (page !== said.page() || read(id) !== stored) continue;
        // It is there again, so no later step is the one that brings it.
        aside.delete(id);
        if (said.step() && !formIn(editor)) back();
      }
    },
  };
}
