// Publish request on Agility's own page while a number typed under Layout isn't applied (docs/TEXT-OWNER.md, "The step
// before publishing").
/** @typedef {import('./standalone-shell.js').ShellEditor} ShellEditor */

/** Publish request, before standalone-shell.js hears it, and instead: typed numbers go in, or are named and stay.
 * One it would ignore changes nothing.
 * @template Left @param {ShellEditor} editor @param {() => { rev: string } | undefined} getDraft the saved page
 * @param {{ typed: () => boolean, finish: () => Left | null | undefined, name: (left: Left) => void }} numbers
 * `typed`: whether some aren't applied. `finish` puts them in, and answers what couldn't be. `name` says that */
export function numbersFirst(editor, getDraft, { typed, finish, name }) {
  editor.addEventListener('bp-agility:publish-request', (event) => {
    const { rev } = /** @type {CustomEvent} */ (event).detail ?? {};
    if (event.target !== editor || editor.readOnly || rev !== getDraft()?.rev || rev !== editor.rev
      || !editor.isProofClean() || !typed()) return;
    event.stopImmediatePropagation();
    const left = finish();
    if (left) name(left);
  }, true);
}
