// The controls an author must find in the editor's own page, by role and name, and which of them a read lacks. A count
// can't say which one is gone, and a new control hides a lost one from it. m1-chrome-ax.test.mjs reads them.

/** @typedef {readonly [role: string, name: string, group?: string]} Control `group`: the named group it stands in,
 * asked for where the name alone doesn't say which control it is */

/** In the header and the editor's bar at 1280 px, whatever menu is open. @type {readonly Control[]} */
export const ON_THE_PAGE = [
  ['button', '+ Block'], ['radio', 'Web'], ['radio', 'Email'], ['radio', 'Terminal'], ['button', 'More'],
  ['button', 'Check page'], ['button', 'Publish request'],
  ['radio', 'Wide'], ['radio', 'Compact'], ['button', 'View'], ['button', 'Undo'], ['button', 'Redo'],
  ['button', 'Go to Check page'],
];

/** In View once it is open. "Wide layout" joins them at large text only. @type {readonly Control[]} */
export const IN_VIEW = [
  .../** @type {Control[]} */ ([375, 430, 768, 1280, 1440].map((width) => ['radio', `${width} px`, 'Preview width'])),
  ['radio', 'Off', 'Grid guides'], ['radio', 'On', 'Grid guides'],
  ['combobox', 'Test text Your own text'],
];

/** One line for each wanted control that a read lacks, or has in another role.
 * @param {readonly Control[]} controls what was read @param {readonly Control[]} wanted @returns {string[]} */
export function lacks(controls, wanted) {
  return wanted.flatMap(([role, name, group]) => {
    const alike = controls.filter((one) => one[1] === name && (group === undefined || one[2] === group));
    if (alike.some((one) => one[0] === role)) return [];
    const where = group === undefined ? `"${name}"` : `"${name}" in "${group}"`;
    return [alike.length ? `${where} is a ${alike[0][0]}, not a ${role}` : `no ${role} ${where}`];
  });
}
