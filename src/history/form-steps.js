// The steps that "Edit paragraph" made while it stayed open, when the author then presses Cancel
// (../chrome/form-steps-held.js). Newer words from the panel's field went in right after each, in the same paragraph.
// The two are made one step: from the paragraph as it was before, to the field's words. The page stays as it is, and no
// other step is moved or changed. Undo closes the form first, so none of its steps are undone by then.

/** @typedef {import('./stack.js').Entry} Entry */

/** Joins each step of the form with the one right after it, if from the first of them on there is nothing but the
 * form's steps and the field's. @param {Entry[]} undo the steps that stand, oldest first
 * @param {ReadonlySet<unknown>} forms what the form's are marked with (`of`)
 * @param {unknown} field what the field's are
 * @returns {{ undo: Entry[], forms: unknown[] } | null | undefined} `forms`: those that were joined. null: it can't be
 * done for certain. undefined: there is none of the form's */
export function joined(undo, forms, field) {
  const first = undo.findIndex(({ of }) => forms.has(of)), tail = first < 0 ? [] : undo.slice(first);
  if (!tail.length) return undefined;
  const made = tail.filter(({ of }) => forms.has(of));
  if (tail.some(({ of }, at) => forms.has(of) ? tail[at + 1]?.of !== field : of !== field)) return null;
  return { forms: made.map(({ of }) => of), undo: undo.flatMap((each, at) => {
    if (made.includes(each)) return [];
    const form = undo[at - 1];
    // Its ops are taken last to first (transactions.js).
    return [made.includes(form) ? { ...each, before: form.before, ops: [...form.ops, ...each.ops] } : each];
  }) };
}
