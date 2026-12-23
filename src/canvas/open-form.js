// The "Edit paragraph" form (../chrome/paragraph-editor.js) stands on the canvas, in its block, so every drawing of the
// page takes it off. It holds the author's words until they are in the page: it is put back with its words and the
// caret, and what the author turns to applies it first (docs/TEXT-OWNER.md, rule 3).

export const FORM = '[aria-label="Edit paragraph"][role=group]';
/** `end` applies the form as one step, or closes one without changes, and says whether it could. If not, the form
 * stays, and the page has said why. `put` puts it back in its block after a drawing, and `into` puts the caret in it.
 * @typedef {{ end: () => boolean, put: () => void, into: (node: Element) => boolean, form: Element }} Form */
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

/** Whether the way is free: no form is open on `editor`'s canvas, or its words are in the page now.
 * @param {Element} editor the editor, or its canvas */
export function endForm(editor) {
  const canvas = forms.has(editor) ? editor : editor.querySelector?.('[data-slot="agility-canvas"]');
  return (canvas && forms.get(canvas)?.end()) ?? true;
}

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

// What waits for the end of a press on the canvas. Each step draws the page again, and under a press that takes the
// pressed block away: then the browser sends no click, and a drag never starts.

/** What waits, in the order it goes in: the words of an open text or form, somebody else's step, words in the panel's
 * fields. @typedef {'text' | 'step' | 'words'} Kind */
/** @typedef {(run: () => void, kind?: Kind) => boolean} Wait */
/** @type {WeakMap<Element, Wait>} */ const presses = new WeakMap();
/** @param {Element} canvas @param {Wait} wait takes what must wait for the end of a press on the canvas, and answers
 * false when there is none */
export const holdPress = (canvas, wait) => { presses.set(canvas, wait); };
/** Whether `run` waits until the press on `canvas` is over.
 * @param {Element} canvas @param {() => void} run @param {Kind} [kind] */
export const afterPress = (canvas, run, kind = undefined) => presses.get(canvas)?.(run, kind) ?? false;
