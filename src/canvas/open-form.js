// The "Edit paragraph" form (../chrome/paragraph-editor.js) stands on the canvas, in its block, so every drawing of the
// page takes it off. It holds the author's words until they are in the page: it is put back with its words and the
// caret, and what the author turns to applies it first (docs/TEXT-OWNER.md, rule 3).

export const FORM = '[aria-label="Edit paragraph"][role=group]';
/** The text that is open in `part` (text-edit.js). Its words are nowhere else, so nothing is drawn over it.
 * @param {Element | null | undefined} part */
export const textIn = (part) => /** @type {HTMLTextAreaElement | null | undefined} */ (
  part?.querySelector('[data-slot="agility-text"]'));
/** `end` applies the form as one step, or closes one without changes, and says whether it could. If not, the form
 * stays, and the page has said why. `put` puts it back in its block after a drawing, and `into` puts the caret in it.
 * `first`: newer words for the same block go in from the panel. The form's go in before them, as a step of their own,
 * and it stays open. If they can't, it says why, and keeps them. `id`: its block. `older`: the panel's field was
 * changed after it. Called, it tries both once more, and answers why the form's can't go in. `passed`: why its own
 * words were refused then. They don't go in by themselves after that. `first`, `older` and Apply paragraph set it.
 * `waits`: whether the field's words aren't in the page, set with `older`.
 * Without `older`, Escape tries nothing: it says that the form is empty or the page locked, or else the old reason.
 * `holds`: whether it has words, marks or an address that aren't in the page. One that is typed back has none.
 * `words`: those words, formatted, and that address. `value`: all its words as they stand, formatted.
 * `field`: runs a step of the panel's field for the same words, which is then known as that (../history/form-steps.js).
 * `made`: whether a step of its own is among those of Undo and Redo.
 * @typedef {{ end: () => boolean, put: () => void, into: (node: Element) => boolean, form: Element, id: string,
 *   holds: () => boolean, words: () => [unknown, string], value?: () => unknown, first: () => void,
 *   older?: () => string, waits?: () => boolean, passed?: string, field?: <T>(run: () => T) => T,
 *   made?: () => boolean }} Form */
/** @type {WeakMap<Element, Form>} the form that is open on each canvas */ const forms = new WeakMap();
/** @type {WeakMap<Element, Form>} each form by its own element */ const byElement = new WeakMap();

/** @param {Element} canvas @param {Form | null} form null: it is closed */
export function holdForm(canvas, form) {
  if (form) {
    forms.set(canvas, form);
    byElement.set(form.form, form);
  } else forms.delete(canvas);
}

/** Whether the form that is `element` holds changes, worked out when asked. @param {Element} element */
export const formHolds = (element) => byElement.get(element)?.holds() ?? false;

/** The form for block `id`, if one is open. @param {Element | null} canvas @param {string} id */
export function formOf(canvas, id) {
  const form = canvas && forms.get(canvas);
  return form?.id === id ? form : undefined;
}

/** Whether a form is open on `canvas`, with `node` in it. @param {Element} canvas @param {Element} [node] */
export function hasForm(canvas, node) {
  const form = forms.get(canvas)?.form;
  return !!form && (!node || form.contains(node));
}

/** The form that is open on `editor`'s canvas. @param {Element} editor the editor, or its canvas */
export function formIn(editor) {
  const canvas = forms.has(editor) ? editor : editor.querySelector?.('[data-slot="agility-canvas"]');
  return canvas ? forms.get(canvas) : undefined;
}
/** Whether the way is free: no form is open on `editor`'s canvas, or its words are in the page now.
 * @param {Element} editor the editor, or its canvas */
export const endForm = (editor) => formIn(editor)?.end() ?? true;

/** Takes a step of Undo or Redo, unless words in the fields beside the editor are in its way. Then it says so.
 * @typedef {(side: 'undo' | 'redo', step: () => boolean) => boolean} Past */
/** @type {WeakMap<Element, Past[]>} */ const fields = new WeakMap();
/** The editors where the last Undo or Redo waited. @type {WeakSet<Element>} */ const waiting = new WeakSet();
/** @param {Element} editor @param {Past} past (../chrome/words-gone.js) */
export const holdFields = (editor, past) => { fields.set(editor, [...fields.get(editor) ?? [], past]); };
/** @param {Element | null} editor @param {'undo' | 'redo'} side @param {() => boolean} step */
export function pastFields(editor, side, step) {
  if (!editor) return step();
  waiting.add(editor);
  let take = () => { waiting.delete(editor); return step(); };
  for (const past of fields.get(editor) ?? []) {
    const next = take;
    take = () => past(side, next);
  }
  return take();
}
/** Whether it waited: then its key is used, and nobody else tries. @param {Element | null} editor */
export const fieldsWait = (editor) => !!editor && waiting.has(editor);

/** After the canvas is drawn. @param {Element} canvas */
export const putForm = (canvas) => forms.get(canvas)?.put();

/** Another page comes: the form belongs to the one before, and isn't put back in it. @param {Element} canvas
 * @returns {() => void} takes that back, when the page stays after all */
export function letForm(canvas) {
  const form = forms.get(canvas);
  forms.delete(canvas);
  return () => { if (form) forms.set(canvas, form); };
}

/** The author goes on in the form, if it is open in `node`. @param {Element} canvas @param {Element} node */
export const intoForm = (canvas, node) => forms.get(canvas)?.into(node) ?? false;

/** What waits for the end of a press on the canvas, in the order it goes in: the words of an open text or form,
 * somebody else's step, words in the panel's fields. Each draws the page again, and under a press that takes the
 * pressed block away: then the browser sends no click, and a drag never starts.
 * @typedef {'text' | 'step' | 'words'} Kind */
/** @typedef {(run: () => void, kind?: Kind) => boolean} Wait */
/** @type {WeakMap<Element, Wait>} */ const presses = new WeakMap();
/** @param {Element} canvas @param {Wait} wait takes what must wait for the end of a press on the canvas, and answers
 * false when there is none */
export const holdPress = (canvas, wait) => { presses.set(canvas, wait); };
/** Whether `run` waits until the press on `canvas` is over.
 * @param {Element} canvas @param {() => void} run @param {Kind} [kind] */
export const afterPress = (canvas, run, kind = undefined) => presses.get(canvas)?.(run, kind) ?? false;
