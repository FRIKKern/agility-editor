/** Whether the editor takes no step now. A page that says `draft-saving` puts what changes during its save into the
 * next one (standalone-shell.js), so there the author's steps are taken at once, in the order they are made. The page
 * stays marked read-only, which is how its panels know that a save is on its way.
 * @param {{ readOnly: boolean, hasAttribute: (name: string) => boolean }} el */
export const locked = (el) => el.readOnly && !el.hasAttribute('draft-saving');
