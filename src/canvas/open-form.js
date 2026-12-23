// The "Edit paragraph" form (../chrome/paragraph-editor.js) stands on the canvas, in its block, so every drawing of the
// page takes it off. It holds the author's words until they are in the page: it is put back with its words and the
// caret, and what the author turns to applies it first (docs/TEXT-OWNER.md, rule 3).

export const FORM = '[aria-label="Edit paragraph"][role=group]';
/** `end` applies the form as one step, or closes one without changes, and says whether it could. If not, the form
 * stays, and the page has said why. `put` puts it back in its block after a drawing, and `into` puts the caret in it.
 * `words`: what the page hasn't got of it.
 * @typedef {{ end: () => boolean, put: () => void, into: (node: Element) => boolean, form: Element,
 *   words: () => { id: string, words: unknown, address: string } }} Form */
/** @type {WeakMap<Element, Form>} the form that is open on each canvas */ const forms = new WeakMap();

/** @param {Element} canvas @param {Form | null} form null: it is closed */
export function holdForm(canvas, form) {
  if (form) forms.set(canvas, form);
  else forms.delete(canvas);
}

/** Whether a form is open on `canvas`, with `node` in it. @param {Element} canvas @param {Element} [node] */
export function hasForm(canvas, node) {
  const form = forms.get(canvas)?.form;
  return !!form && (!node || form.contains(node));
}

/** What stands in the form and isn't in the page, if one is open. @param {Element | null} canvas */
export const formWords = (canvas) => canvas ? forms.get(canvas)?.words() : undefined;

/** Whether the way is free: no form is open on `editor`'s canvas, or its words are in the page now.
 * @param {Element} editor the editor, or its canvas */
export function endForm(editor) {
  const canvas = forms.has(editor) ? editor : editor.querySelector?.('[data-slot="agility-canvas"]');
  return (canvas && forms.get(canvas)?.end()) ?? true;
}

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

/** @type {WeakMap<Element, (run: () => void) => boolean>} */ const presses = new WeakMap();
/** @param {Element} canvas @param {(run: () => void) => boolean} wait takes what must wait for the end of a press on
 * the canvas, and answers false when there is none */
export const holdPress = (canvas, wait) => { presses.set(canvas, wait); };
/** Whether `run` waits until the press on `canvas` is over. Drawing it before that takes the pressed block away, and
 * then the browser sends no click and a drag never starts. @param {Element} canvas @param {() => void} run */
export const afterPress = (canvas, run) => presses.get(canvas)?.(run) ?? false;
